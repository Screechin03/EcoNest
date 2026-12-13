import os from 'os';
import mongoose from 'mongoose';
import Heartbeat from '../models/heartbeatModel.js';
import Listing from '../models/listingModel.js';

/**
 * Performs one write and two reads against the database so the cluster
 * registers real activity, and returns a small report.
 */
export async function beat({ source, note } = {}) {
    const start = Date.now();
    await mongoose.connection.db.admin().ping();
    const dbLatencyMs = Date.now() - start;

    const listingCount = await Listing.estimatedDocumentCount();
    const doc = await Heartbeat.create({
        source,
        note,
        host: os.hostname(),
        dbLatencyMs,
        listingCount,
    });
    const previous = await Heartbeat.findOne({ _id: { $ne: doc._id } })
        .sort({ createdAt: -1 })
        .lean();

    return {
        ok: true,
        id: doc._id,
        at: doc.createdAt,
        source,
        dbLatencyMs,
        listingCount,
        previousBeatAt: previous?.createdAt ?? null,
    };
}

export async function lastBeats(limit = 5) {
    return Heartbeat.find().sort({ createdAt: -1 }).limit(limit).lean();
}
