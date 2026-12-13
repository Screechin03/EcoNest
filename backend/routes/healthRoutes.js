import { outboxStats } from '../services/mail/outbox.js';
import { eventStats } from '../services/events/bus.js';
import { radarStats, metrics as radarMetrics } from '../services/radar/engine.js';
import { transportInfo } from '../services/mail/transport.js';
import express from 'express';
import crypto from 'crypto';
import { isDbReady } from '../config/db.js';
import { beat, lastBeats } from '../services/heartbeat.js';
import { metricsSnapshot } from '../lib/metrics.js';
import { apiCache, aiCache } from '../lib/cache.js';
import { searchIndexStats } from '../services/search/searchIndex.js';
import { llmStatus } from '../services/ai/llm.js';

const router = express.Router();

// Liveness: the process is up. Never touches the DB, so Render's health check
// doesn't fail a deploy just because the database is slow to wake.
router.get('/', (req, res) => {
    res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
});

// Readiness: dependencies are reachable.
router.get('/ready', (req, res) => {
    const db = isDbReady();
    res.status(db ? 200 : 503).json({ status: db ? 'ready' : 'degraded', db: db ? 'up' : 'down' });
});

function tokenMatches(provided) {
    const expected = process.env.HEARTBEAT_TOKEN;
    if (!expected || typeof provided !== 'string') return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/health/heartbeat
 * Called monthly by the GitHub Action (.github/workflows/heartbeat.yml).
 * Wakes the Render service and writes to MongoDB so neither goes idle.
 * Protected by HEARTBEAT_TOKEN so it can't be used to spam writes.
 */
router.post('/heartbeat', async (req, res) => {
    const token = req.get('x-heartbeat-token') || '';
    if (!tokenMatches(token)) return res.status(401).json({ error: 'Invalid heartbeat token' });
    if (!isDbReady()) return res.status(503).json({ ok: false, error: 'Database not connected yet' });
    try {
        const source = req.body?.source === 'github-action' ? 'github-action' : 'api';
        const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 200) : undefined;
        res.json(await beat({ source, note }));
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.get('/heartbeat', async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database not connected' });
    const beats = await lastBeats(5);
    res.json(beats.map(({ source, createdAt, dbLatencyMs }) => ({ source, createdAt, dbLatencyMs })));
});

// Operational snapshot: latency percentiles, cache hit rates, search index, LLM breaker.
router.get('/metrics', (req, res) => {
    res.json({
        ...metricsSnapshot(),
        db: isDbReady() ? 'up' : 'down',
        caches: [apiCache.snapshot(), aiCache.snapshot()],
        searchIndex: searchIndexStats(),
        llm: llmStatus(),
    });
});

/** Mail pipeline status: transport in use and outbox queue depth (counts only, no addresses). */
router.get('/mail', async (req, res) => {
    try {
        const [transport, outbox] = await Promise.all([transportInfo(), outboxStats()]);
        res.json({ transport: { mode: transport.mode }, worker: process.env.MAIL_WORKER === 'external' ? 'external' : 'inline', outbox });
    } catch (err) {
        res.status(503).json({ error: 'Mail status unavailable', detail: err.message });
    }
});

// Stay Radar: event backlog, watches by status, and this process's counters (inline mode)
router.get('/radar', async (req, res) => {
    try {
        const [events, watches] = await Promise.all([eventStats(), radarStats()]);
        const external = process.env.RADAR_WORKER === 'external';
        res.json({ worker: external ? 'external' : 'inline', events, watches, ...(external ? {} : { counters: radarMetrics }) });
    } catch (err) {
        res.status(503).json({ error: 'Radar status unavailable', detail: err.message });
    }
});

export default router;
