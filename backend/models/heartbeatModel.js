import mongoose from 'mongoose';

/**
 * One document per heartbeat. MongoDB Atlas pauses free (M0) clusters after
 * a stretch with no activity; a periodic write + read here counts as
 * activity. A TTL index expires rows after 400 days so the collection stays tiny.
 */
const heartbeatSchema = new mongoose.Schema({
    source: { type: String, enum: ['github-action', 'api', 'cron', 'script'], required: true },
    note: { type: String, maxLength: 200 },
    host: { type: String },
    dbLatencyMs: { type: Number },
    listingCount: { type: Number },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 400 },
});

export default mongoose.models.Heartbeat || mongoose.model('Heartbeat', heartbeatSchema);
