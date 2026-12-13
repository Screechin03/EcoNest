import express from 'express';
import mongoose from 'mongoose';
import { body, param, validationResult } from 'express-validator';
import authMiddleware from '../middleware/authMiddleware.js';
import Watch from '../models/watchModel.js';
import Listing from '../models/listingModel.js';
import { validateDates, BookingError, nightsBetween } from '../services/booking/inventory.js';
import { normCity } from '../services/radar/matcher.js';
import { queuePosition, OFFER_MINUTES } from '../services/radar/engine.js';
import { watchCreated } from '../services/events/inventory.js';

/**
 * Stay Radar API. This side only records what a guest wants (commands);
 * the Radar service does the matching when inventory frees up.
 */
const router = express.Router();
const MAX_OPEN_WATCHES = 5;
const OPEN = ['active', 'offered'];

const invalid = (req, res) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) return false;
    res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    return true;
};

const present = async (w) => ({
    ...w,
    position: w.status === 'active' ? await queuePosition(w) : null,
    offerMinutes: OFFER_MINUTES,
});

router.post(
    '/watches',
    authMiddleware,
    [
        body('listingId').optional({ values: 'falsy' }).isMongoId().withMessage('Unknown stay'),
        body('city').optional({ values: 'falsy' }).isString().trim().isLength({ min: 2, max: 60 }).withMessage('City looks wrong'),
        body('checkIn').isISO8601().withMessage('Pick a check-in date'),
        body('checkOut').isISO8601().withMessage('Pick a check-out date'),
        body('flexDays').optional().isInt({ min: 0, max: 3 }).toInt(),
        body('type').optional().isIn(['entire', 'room']),
        body('rooms').optional().isInt({ min: 1, max: 10 }).toInt(),
        body('maxPrice').optional({ values: 'falsy' }).isInt({ min: 100, max: 10_000_000 }).toInt(),
        body('autoHold').optional().isBoolean().toBoolean(),
    ],
    async (req, res, next) => {
        if (invalid(req, res)) return;
        try {
            if (req.user.role !== 'viewer') return res.status(403).json({ error: 'Sign in with a guest account to use Stay Radar.' });
            const { listingId, city, checkIn, checkOut, flexDays = 0, type = 'entire', rooms = 1, maxPrice, autoHold = true } = req.body;
            if (!listingId && !city) return res.status(400).json({ error: 'Choose a stay or a city to watch.' });
            try { validateDates(checkIn, checkOut); } catch (e) {
                if (e instanceof BookingError) return res.status(400).json({ error: e.message });
                throw e;
            }

            let listing = null;
            if (listingId) {
                listing = await Listing.findById(listingId).select('city owner beds coLiving title').lean();
                if (!listing) return res.status(404).json({ error: 'Stay not found' });
                if (String(listing.owner) === String(req.user.id)) return res.status(400).json({ error: 'You can’t watch your own listing.' });
                if (type === 'room' && !(listing.coLiving?.enabled && listing.beds > 1)) return res.status(400).json({ error: 'This home is only bookable as a whole.' });
            }
            const cityLabel = (listing?.city || city).trim();
            const doc = {
                user: req.user.id, mode: listing ? 'listing' : 'city', listing: listing?._id, city: normCity(cityLabel), cityLabel,
                checkIn: new Date(checkIn), checkOut: new Date(checkOut), nights: nightsBetween(checkIn, checkOut),
                flexDays, type, rooms: type === 'room' ? rooms : 1, maxPrice, autoHold,
            };

            // Same request twice (double click, retry) returns the existing watch
            const dup = await Watch.findOne({
                user: req.user.id, status: { $in: OPEN }, mode: doc.mode, ...(listing ? { listing: listing._id } : { city: doc.city }),
                checkIn: doc.checkIn, checkOut: doc.checkOut, type: doc.type,
            }).lean();
            if (dup) return res.json({ watch: await present(dup), existing: true });

            if (await Watch.countDocuments({ user: req.user.id, status: { $in: OPEN } }) >= MAX_OPEN_WATCHES) {
                return res.status(429).json({ error: `You can have up to ${MAX_OPEN_WATCHES} open watches. Cancel one to add another.` });
            }
            const watch = await Watch.create(doc);
            await watchCreated(watch);
            res.status(201).json({ watch: await present(watch.toObject()) });
        } catch (err) { next(err); }
    },
);

router.get('/watches', authMiddleware, async (req, res, next) => {
    try {
        const watches = await Watch.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(30)
            .populate('listing', 'title city images price beds coLiving')
            .populate('offers.listing', 'title city images')
            .populate('offers.booking', 'status holdExpiresAt')
            .lean();
        res.json({ watches: await Promise.all(watches.map(present)) });
    } catch (err) { next(err); }
});

router.delete('/watches/:id', authMiddleware, [param('id').isMongoId()], async (req, res, next) => {
    if (invalid(req, res)) return;
    try {
        const r = await Watch.updateOne(
            { _id: req.params.id, user: req.user.id, status: { $in: ['active', 'offered', 'paused'] } },
            { $set: { status: 'cancelled', closedReason: 'You stopped watching' } },
        );
        if (!r.matchedCount) return res.status(404).json({ error: 'Watch not found or already closed' });
        res.json({ ok: true });
    } catch (err) { next(err); }
});

/** Resume a paused watch (after two missed offers): back of the line, strikes reset. */
router.post('/watches/:id/resume', authMiddleware, [param('id').isMongoId()], async (req, res, next) => {
    if (invalid(req, res)) return;
    try {
        const w = await Watch.findOneAndUpdate(
            { _id: req.params.id, user: req.user.id, status: 'paused' },
            { $set: { status: 'active', strikes: 0, queuedAt: new Date(), closedReason: null } },
            { new: true },
        );
        if (!w) return res.status(404).json({ error: 'Watch not found or not paused' });
        await watchCreated(w);
        res.json({ watch: await present(w.toObject()) });
    } catch (err) { next(err); }
});

/** Public, aggregate demand: how many guests are waiting for this stay. */
router.get('/demand/:listingId', [param('listingId').isMongoId()], async (req, res, next) => {
    if (invalid(req, res)) return;
    try {
        const now = new Date();
        const waiting = await Watch.countDocuments({ listing: new mongoose.Types.ObjectId(req.params.listingId), status: 'active', checkOut: { $gt: now } });
        res.set('Cache-Control', 'public, max-age=30').json({ waiting });
    } catch (err) { next(err); }
});

export default router;
