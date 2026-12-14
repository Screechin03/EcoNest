import express from 'express';
import { body, validationResult } from 'express-validator';
import Feedback, { FEEDBACK_ASPECTS, FEEDBACK_ISSUES } from '../models/feedbackModel.js';
import Booking from '../models/bookingModel.js';
import Review from '../models/reviewModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { nudgeScorer } from '../services/scores/scores.js';

const router = express.Router();

const checkValidation = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    next();
};

/** Stays the user has finished but not yet given private feedback on. */
router.get('/pending', authMiddleware, async (req, res, next) => {
    try {
        const ended = await Booking.find({ user: req.user.id, status: 'confirmed', endDate: { $lte: new Date() } })
            .sort({ endDate: -1 }).limit(20).populate('listing', 'title images city').lean();
        const done = new Set((await Feedback.find({ user: req.user.id, booking: { $in: ended.map((b) => b._id) } }, 'booking').lean()).map((f) => String(f.booking)));
        res.json(ended.filter((b) => b.listing && !done.has(String(b._id))));
    } catch (err) { next(err); }
});

/** Everything the post-stay page needs: the stay, and what the guest has already told us about it. */
router.get('/stay/:bookingId', authMiddleware, async (req, res, next) => {
    try {
        if (!/^[a-f\d]{24}$/i.test(req.params.bookingId)) return res.status(404).json({ error: 'Stay not found' });
        const booking = await Booking.findOne({ _id: req.params.bookingId, user: req.user.id })
            .populate({ path: 'listing', select: 'title images city area location owner', populate: { path: 'owner', select: 'name' } }).lean();
        if (!booking || !booking.listing) return res.status(404).json({ error: 'Stay not found' });
        const [feedback, review] = await Promise.all([
            Feedback.findOne({ booking: booking._id, user: req.user.id }).lean(),
            Review.findOne({ bookingId: booking._id, userId: req.user.id }).select('rating comment createdAt').lean(),
        ]);
        res.json({ booking, feedback, review });
    } catch (err) { next(err); }
});

router.get('/mine', authMiddleware, async (req, res, next) => {
    try {
        res.json(await Feedback.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(50).lean());
    } catch (err) { next(err); }
});

router.post(
    '/',
    authMiddleware,
    body('booking').isMongoId().withMessage('booking is required'),
    ...FEEDBACK_ASPECTS.map((a) => body(`ratings.${a}`).optional({ values: 'null' }).isInt({ min: 1, max: 5 }).withMessage(`${a} must be 1 to 5`).toInt()),
    body('wouldReturn').optional({ values: 'null' }).isBoolean().toBoolean(),
    body('issues').optional().isArray({ max: FEEDBACK_ISSUES.length }),
    body('issues.*').isIn(FEEDBACK_ISSUES).withMessage('Unknown issue'),
    body('note').optional().isString().isLength({ max: 1000 }).trim(),
    checkValidation,
    async (req, res, next) => {
        try {
            const booking = await Booking.findOne({ _id: req.body.booking, user: req.user.id, status: 'confirmed' });
            if (!booking) return res.status(403).json({ error: 'You can only give feedback on your own confirmed stays' });
            if (booking.endDate > new Date()) return res.status(400).json({ error: 'You can give feedback once your stay has ended' });

            const ratings = Object.fromEntries(FEEDBACK_ASPECTS.filter((a) => req.body.ratings?.[a]).map((a) => [a, req.body.ratings[a]]));
            if (!Object.keys(ratings).length && req.body.wouldReturn === undefined && !req.body.note) {
                return res.status(400).json({ error: 'Rate at least one thing, or leave a note' });
            }

            const doc = await Feedback.findOneAndUpdate(
                { booking: booking._id, user: req.user.id },
                { $set: { listing: booking.listing, ratings, wouldReturn: req.body.wouldReturn, issues: [...new Set(req.body.issues || [])], note: req.body.note || '' } },
                { upsert: true, new: true, setDefaultsOnInsert: true },
            );
            nudgeScorer(booking.listing);
            res.status(201).json(doc);
        } catch (err) { next(err); }
    },
);

export default router;
