import EmailJob from '../../models/emailJobModel.js';
import { getTransport, mailFrom, nodemailer } from './transport.js';
import { logger } from '../../lib/logger.js';

const LEASE_MS = 60_000;
const BASE_BACKOFF_MS = 30_000;

/** Exponential backoff with jitter: 30s, 60s, 2m, 4m, ... capped at 1h. */
export function backoffMs(attempts, rand = Math.random) {
    const base = Math.min(BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1), 60 * 60_000);
    return Math.round(base * (0.8 + rand() * 0.4));
}

const listeners = new Set();
export const onEnqueue = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/**
 * Record an email to send. With a dedupeKey the call is idempotent: a retried
 * request (double click, client retry, webhook replay) never sends twice.
 */
export async function enqueueEmail({ to, subject, text, html, kind = 'generic', dedupeKey } = {}) {
    if (!to || !subject) throw new Error('enqueueEmail needs "to" and "subject"');
    try {
        const job = await EmailJob.create({ to, subject, text, html, kind, dedupeKey });
        listeners.forEach((fn) => fn(job));
        return { id: String(job._id), deduped: false };
    } catch (err) {
        if (err?.code === 11000 && dedupeKey) {
            const existing = await EmailJob.findOne({ dedupeKey }).select('_id').lean();
            return { id: String(existing?._id), deduped: true };
        }
        throw err;
    }
}

/** Atomically lease the next due job (safe with several workers running). */
async function claim(now = new Date()) {
    return EmailJob.findOneAndUpdate(
        {
            $or: [
                { status: 'queued', nextAttemptAt: { $lte: now } },
                { status: 'sending', lockedUntil: { $lt: now } },   // worker died mid-send
            ],
        },
        { $set: { status: 'sending', lockedUntil: new Date(now.getTime() + LEASE_MS) }, $inc: { attempts: 1 } },
        { sort: { nextAttemptAt: 1 }, new: true },
    );
}

async function deliver(job) {
    const { transporter, mode } = await getTransport();
    if (!transporter) {
        // Not configured: keep the job queued, so nothing is lost once SMTP is set up.
        await EmailJob.updateOne({ _id: job._id }, {
            $set: { status: 'queued', nextAttemptAt: new Date(Date.now() + 10 * 60_000), lastError: 'No mail transport configured' },
            $inc: { attempts: -1 },
        });
        return 'deferred';
    }
    try {
        const info = await transporter.sendMail({ from: mailFrom(), to: job.to, subject: job.subject, text: job.text, html: job.html });
        const previewUrl = mode === 'ethereal' ? nodemailer.getTestMessageUrl(info) || undefined : undefined;
        // Sign-in codes are secrets: don't keep them in the outbox once delivered
        const scrub = job.kind === 'otp' ? { text: 1, html: 1 } : {};
        await EmailJob.updateOne({ _id: job._id }, { $set: { status: 'sent', sentAt: new Date(), messageId: info.messageId, previewUrl, lastError: null }, $unset: { lockedUntil: 1, ...scrub } });
        logger.info('mail.sent', { id: String(job._id), kind: job.kind, mode, previewUrl });
        return 'sent';
    } catch (err) {
        const dead = job.attempts >= job.maxAttempts;
        await EmailJob.updateOne({ _id: job._id }, {
            $set: {
                status: dead ? 'dead' : 'queued',
                nextAttemptAt: new Date(Date.now() + backoffMs(job.attempts)),
                lastError: String(err.message || err).slice(0, 500),
            },
            $unset: { lockedUntil: 1 },
        });
        logger.warn('mail.failed', { id: String(job._id), kind: job.kind, attempt: job.attempts, dead, error: err.message });
        return dead ? 'dead' : 'retry';
    }
}

/** Drain up to `max` due jobs. Returns a tally of outcomes. */
export async function processDue({ max = 20 } = {}) {
    const tally = { sent: 0, retry: 0, dead: 0, deferred: 0 };
    for (let i = 0; i < max; i++) {
        const job = await claim();
        if (!job) break;
        tally[await deliver(job)]++;
        if (tally.deferred) break;
    }
    return tally;
}

export async function outboxStats() {
    const rows = await EmailJob.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
    const counts = Object.fromEntries(rows.map((r) => [r._id, r.n]));
    const lastError = await EmailJob.findOne({ lastError: { $ne: null } }).sort({ updatedAt: -1 }).select('lastError updatedAt').lean();
    return { counts, lastError: lastError ? { message: lastError.lastError, at: lastError.updatedAt } : null };
}
