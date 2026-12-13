import InventoryEvent from '../../models/inventoryEventModel.js';
import { backoffMs } from '../mail/outbox.js';
import { logger } from '../../lib/logger.js';

/**
 * A small durable event log on MongoDB.
 *
 * Producers (API routes, the hold janitor) call publish() after they change
 * state. Consumers lease events one at a time, so any number of consumer
 * processes can run safely; a consumer that dies mid-event loses its lease and
 * the event is retried. Delivery is at-least-once, so handlers are idempotent,
 * and the Radar service also runs a periodic reconciliation sweep that catches
 * anything an event missed.
 */
const LEASE_MS = 60_000;
const listeners = new Set();
export const onPublish = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Never throws: publishing must not fail the request that changed state. */
export async function publish(type, data = {}, { dedupeKey } = {}) {
    try {
        const evt = await InventoryEvent.create({ type, ...data, dedupeKey });
        listeners.forEach((fn) => fn(evt));
        return evt;
    } catch (err) {
        if (err?.code === 11000) return null;           // duplicate: already published
        logger.error('events.publish_failed', { type, error: err.message });
        return null;
    }
}

export async function claimNext(now = new Date()) {
    return InventoryEvent.findOneAndUpdate(
        {
            $or: [
                { status: 'queued', nextAttemptAt: { $lte: now } },
                { status: 'processing', lockedUntil: { $lt: now } },
            ],
        },
        { $set: { status: 'processing', lockedUntil: new Date(now.getTime() + LEASE_MS) }, $inc: { attempts: 1 } },
        { sort: { createdAt: 1 }, new: true },
    ).lean();
}

export async function complete(evt, result) {
    await InventoryEvent.updateOne({ _id: evt._id }, { $set: { status: 'done', processedAt: new Date(), result, lastError: null }, $unset: { lockedUntil: 1 } });
}

export async function fail(evt, err) {
    const dead = evt.attempts >= (evt.maxAttempts || 5);
    await InventoryEvent.updateOne({ _id: evt._id }, {
        $set: { status: dead ? 'dead' : 'queued', nextAttemptAt: new Date(Date.now() + backoffMs(evt.attempts)), lastError: String(err?.message || err).slice(0, 500) },
        $unset: { lockedUntil: 1 },
    });
    return dead;
}

export async function eventStats() {
    const [byStatus, oldest] = await Promise.all([
        InventoryEvent.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
        InventoryEvent.findOne({ status: 'queued' }).sort({ createdAt: 1 }).select('createdAt').lean(),
    ]);
    const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
    return { ...counts, lagSec: oldest ? Math.round((Date.now() - oldest.createdAt) / 1000) : 0 };
}
