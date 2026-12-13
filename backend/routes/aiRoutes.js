import express from 'express';
import { body, validationResult } from 'express-validator';
import { askConcierge } from '../services/ai/concierge.js';
import { askReviews, NotFoundError } from '../services/ai/reviewQA.js';
import { getIndex } from '../services/search/searchIndex.js';
import { rateLimit } from '../lib/rateLimiter.js';
import { llmStatus } from '../services/ai/llm.js';
import { chat as agentChat } from '../services/ai/agent.js';
import optionalAuth from '../middleware/optionalAuth.js';

const router = express.Router();

// LLM calls cost money: a burst of 8, then one request every 5 seconds per IP.
const aiLimiter = rateLimit({ name: 'ai', capacity: 8, refillPerSec: 0.2 });

const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    next();
};

router.post(
    '/concierge',
    aiLimiter,
    body('query').isString().trim().isLength({ min: 2, max: 300 }).withMessage('Ask something between 2 and 300 characters'),
    body('limit').optional().isInt({ min: 1, max: 12 }),
    validate,
    async (req, res, next) => {
        try {
            res.json(await askConcierge(req.body.query, { limit: Number(req.body.limit) || 6 }));
        } catch (err) {
            next(err);
        }
    },
);

router.post(
    '/listings/:id/ask',
    aiLimiter,
    body('question').isString().trim().isLength({ min: 3, max: 300 }).withMessage('Ask something between 3 and 300 characters'),
    validate,
    async (req, res, next) => {
        try {
            res.json(await askReviews(req.params.id, req.body.question));
        } catch (err) {
            if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
            next(err);
        }
    },
);

// Prompt ideas for the UI, built from the live catalogue so they always return results.
router.get('/suggestions', async (req, res, next) => {
    try {
        const index = await getIndex();
        const cities = [...index.cities].slice(0, 4);
        const prices = index.listings.map((l) => l.price).sort((a, b) => a - b);
        const median = prices[Math.floor(prices.length / 2)] ?? 3000;
        const budget = Math.max(1000, Math.round(median / 500) * 500);
        const suggestions = [
            cities[0] && `Quiet stay in ${cities[0]} under ₹${budget.toLocaleString('en-IN')}`,
            `Eco-friendly place with great reviews`,
            cities[1] && `2 bedroom home in ${cities[1]} for a family of 4`,
            `Somewhere with fast wifi for remote work`,
            cities[2] && `Best rated stay in ${cities[2]}`,
        ].filter(Boolean);
        res.json({ suggestions, ai: llmStatus().configured });
    } catch (err) {
        next(err);
    }
});

/**
 * Booking agent: multi-step, tool-using chat. Works signed out (search, compare);
 * holding a stay needs a signed-in guest. Rate-limited per user (or IP).
 */
const agentLimiter = rateLimit({ name: 'agent', capacity: 10, refillPerSec: 0.2, keyFn: (req) => (req.user ? `u:${req.user._id}` : `ip:${req.ip}`) });
router.post(
    '/agent',
    optionalAuth,
    agentLimiter,
    body('message').isString().trim().isLength({ min: 1, max: 600 }),
    body('sessionId').optional({ values: 'null' }).isUUID(),
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) return res.status(400).json({ error: 'Send a message of up to 600 characters.' });
        try {
            res.json(await agentChat({ sessionId: req.body.sessionId, message: req.body.message, user: req.user }));
        } catch (err) {
            next(err);
        }
    },
);

export default router;
