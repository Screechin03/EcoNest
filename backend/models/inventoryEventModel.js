import mongoose from 'mongoose';

/**
 * Inventory event log: the only channel between the API (producer) and the
 * Stay Radar service (consumer). Each event is claimed with a lease, so several
 * consumers can run at once, and retried with backoff until it is processed.
 */
const inventoryEventSchema = new mongoose.Schema({
    type: { type: String, enum: ['released', 'listed', 'confirmed', 'watch_created'], required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing' },
    city: String,
    start: Date,
    end: Date,
    reason: String,                       // cancelled | hold_expired | released | rejected | created | updated
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    bookingSource: String,                // web | agent | radar
    bookings: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Booking' }],
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    watch: { type: mongoose.Schema.Types.ObjectId, ref: 'Watch' },

    status: { type: String, enum: ['queued', 'processing', 'done', 'dead'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedUntil: Date,
    lastError: String,
    result: mongoose.Schema.Types.Mixed,
    processedAt: Date,
    dedupeKey: String,
}, { timestamps: true, minimize: false });

inventoryEventSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });
inventoryEventSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
inventoryEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });

export default mongoose.models.InventoryEvent || mongoose.model('InventoryEvent', inventoryEventSchema);
