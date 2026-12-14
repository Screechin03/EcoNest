import express from 'express';
import mongoose from 'mongoose';
import Listing from '../models/listingModel.js';
import PropertyScore from '../models/propertyScoreModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { getIndex } from '../services/search/searchIndex.js';
import { hostScores, provisionalScore, scoreForListing } from '../services/scores/scores.js';
import { apiCache } from '../lib/cache.js';

const router = express.Router();

/** The full public Fidelity Score breakdown for one home. */
router.get('/listing/:id', async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid listing id' });
        const cached = apiCache.get(`score:${req.params.id}`);
        if (cached) return res.json(cached);
        let body = await scoreForListing(req.params.id);
        if (!body) {
            const doc = (await getIndex().catch(() => null))?.byId.get(req.params.id);
            if (!doc) return res.status(404).json({ error: 'Listing not found' });
            body = { ...provisionalScore(doc.rating, doc.reviewCount), evidence: { review: doc.reviewCount } };
        }
        apiCache.set(`score:${req.params.id}`, body, 60_000);
        res.json(body);
    } catch (err) { next(err); }
});

/** What hosts can act on: their homes' scores, including the levers guests never see. */
router.get('/host/mine', authMiddleware, async (req, res, next) => {
    try {
        const mine = await Listing.find({ owner: req.user.id }, '_id title').lean();
        const scores = await hostScores(mine.map((l) => l._id));
        const byId = new Map(scores.map((s) => [String(s.listing), s]));
        res.json(mine.map((l) => ({ listing: l._id, title: l.title, score: byId.get(String(l._id)) || null })));
    } catch (err) { next(err); }
});

/** When the model last ran, and with what. */
router.get('/status', async (req, res, next) => {
    try {
        const [latest, count, run] = await Promise.all([
            PropertyScore.findOne({}, 'computedAt model').sort({ computedAt: -1 }).lean(),
            PropertyScore.estimatedDocumentCount(),
            mongoose.connection.db.collection('scorerruns').find({}).sort({ startedAt: -1 }).limit(1).next(),
        ]);
        res.json({ scored: count, computedAt: latest?.computedAt ?? null, model: latest?.model ?? null, lastRun: run ? { ...run, _id: undefined } : null });
    } catch (err) { next(err); }
});

export default router;
