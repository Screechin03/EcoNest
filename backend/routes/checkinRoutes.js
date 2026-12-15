import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import authMiddleware from '../middleware/authMiddleware.js';
import CheckIn from '../models/checkInModel.js';
import Listing from '../models/listingModel.js';
import { rateLimit } from '../lib/rateLimiter.js';
import { seal, unseal } from '../lib/seal.js';
import { access, view, submit, review, openFile, CheckInError, MAX_BYTES } from '../services/checkin/service.js';
import { storageMode } from '../services/checkin/storage.js';

const router = express.Router();
router.use(authMiddleware);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store, private'); next(); });   // nothing here may sit in a shared cache

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 32, fields: 4, fieldSize: 64 * 1024 } });
const perUser = (name, capacity, refillPerSec) => rateLimit({ name, capacity, refillPerSec, keyFn: (req) => String(req.user._id) });

const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res); } catch (err) {
        if (err instanceof CheckInError) return res.status(err.status).json({ error: err.message });
        next(err);
    }
};

/** Guest: status of pre check-in for each of their bookings. */
router.get('/mine', handle(async (req, res) => {
    const rows = await CheckIn.find({ guest: req.user._id }).select('booking status').lean();
    res.json(Object.fromEntries(rows.map((r) => [String(r.booking), r.status])));
}));

/** Host: status for each booking at their homes, and how many wait for review. */
router.get('/host', handle(async (req, res) => {
    const rows = await CheckIn.find({ host: req.user._id }).select('booking status').lean();
    res.json({ statuses: Object.fromEntries(rows.map((r) => [String(r.booking), r.status])), pending: rows.filter((r) => r.status === 'submitted').length });
}));

/** Host: self check-in instructions for one home (decrypted only for its owner). */
router.get('/listing/:listingId/self-checkin', handle(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.listingId)) throw new CheckInError(404, 'Home not found');
    const l = await Listing.findOne({ _id: req.params.listingId, owner: req.user._id }).select('+selfCheckIn.instructions').lean();
    if (!l) throw new CheckInError(404, 'Home not found');
    const text = unseal(l.selfCheckIn?.instructions);
    res.json({ enabled: Boolean(l.selfCheckIn?.enabled), instructions: text ?? '', unreadable: text === null, updatedAt: l.selfCheckIn?.updatedAt || null });
}));

router.put('/listing/:listingId/self-checkin', express.json({ limit: '16kb' }), handle(async (req, res) => {
    const instructions = String(req.body?.instructions ?? '').trim().slice(0, 2000);
    const enabled = req.body?.enabled === true && instructions.length > 0;
    const r = await Listing.updateOne({ _id: req.params.listingId, owner: req.user._id }, { $set: { 'selfCheckIn.enabled': enabled, 'selfCheckIn.instructions': seal(instructions), 'selfCheckIn.updatedAt': new Date() } }).catch(() => ({ matchedCount: 0 }));
    if (!r.matchedCount) throw new CheckInError(404, 'Home not found');
    res.json({ enabled, instructions, updatedAt: new Date() });
}));

router.get('/:bookingId', handle(async (req, res) => {
    res.json({ ...(await view(await access(req.params.bookingId, req.user))), uploads: storageMode() !== 'off' });
}));

router.post('/:bookingId', perUser('checkin-upload', 10, 10 / 3600), (req, res, next) => {
    upload.any()(req, res, (err) => {
        if (!err) return next();
        const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 8 MB.' : err.code === 'LIMIT_FILE_COUNT' ? 'Too many files.' : 'Upload failed. Please try again.';
        res.status(400).json({ error: msg });
    });
}, handle(async (req, res) => {
    let data;
    try { data = JSON.parse(req.body?.data || '{}'); } catch { throw new CheckInError(400, 'Something was wrong with the form. Reload and try again.'); }
    const ctx = await access(req.params.bookingId, req.user);
    const saved = await submit(ctx, req.user, data, req.files);
    res.status(201).json(await view({ ...ctx, checkIn: saved }));
}));

router.post('/:bookingId/review', express.json({ limit: '8kb' }), handle(async (req, res) => {
    const ctx = await access(req.params.bookingId, req.user);
    const saved = await review(ctx, req.user, req.body || {});
    res.json(await view({ ...ctx, checkIn: saved }));
}));

router.get('/:bookingId/files/:fileId', perUser('checkin-view', 60, 1), handle(async (req, res) => {
    const ctx = await access(req.params.bookingId, req.user);
    const { buffer, contentType } = await openFile(ctx, req.user, req.params.fileId);
    res.set({ 'Content-Type': contentType, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
    res.send(buffer);
}));

export default router;
