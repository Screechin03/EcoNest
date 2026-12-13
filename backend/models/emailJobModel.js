import mongoose from 'mongoose';

/**
 * Transactional outbox for email. The API only *records* that an email must go
 * out; a worker (inline or the separate mailer service) delivers it with
 * retries. A request never fails, or waits on SMTP, because mail is slow or down.
 */
const emailJobSchema = new mongoose.Schema({
    to: { type: String, required: true },
    subject: { type: String, required: true },
    text: String,
    html: String,
    kind: { type: String, default: 'generic' },          // otp, booking-confirmed, agent-hold, ...
    dedupeKey: { type: String },                          // idempotency: same key => one email
    status: { type: String, enum: ['queued', 'sending', 'sent', 'dead'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedUntil: Date,                                    // lease: a crashed worker's job is re-claimed
    lastError: String,
    messageId: String,
    previewUrl: String,                                   // Ethereal preview in development
    sentAt: Date,
}, { timestamps: true });

emailJobSchema.index({ status: 1, nextAttemptAt: 1 });
emailJobSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
emailJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export default mongoose.models.EmailJob || mongoose.model('EmailJob', emailJobSchema);
