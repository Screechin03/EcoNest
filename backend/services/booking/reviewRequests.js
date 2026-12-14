import Booking from '../../models/bookingModel.js';
import Feedback from '../../models/feedbackModel.js';
import Review from '../../models/reviewModel.js';
import { enqueueEmail } from '../mail/outbox.js';
import { reviewRequestEmail } from '../mail/templates.js';
import { logger } from '../../lib/logger.js';

const HOUR = 3_600_000;

/**
 * Ask each guest, once, how their stay went: a few hours after checkout day
 * begins (checkout is by 11 am IST; endDate is that day's midnight UTC).
 * Stays that ended more than `lookbackDays` ago are skipped, so switching this
 * on, or a server that slept for a day, never mails people about old trips.
 * Each booking is claimed with a conditional update before its email is queued,
 * and the email has a dedupe key, so two instances can't both send it.
 */
export async function requestStayReviews({ now = new Date(), delayHours = 6, lookbackDays = 7, limit = 50 } = {}) {
    const due = await Booking.find({
        status: 'confirmed',
        endDate: { $lte: new Date(now.getTime() - delayHours * HOUR), $gte: new Date(now.getTime() - lookbackDays * 24 * HOUR) },
        reviewRequestedAt: null,
    }).select('_id user listing').limit(limit).lean();
    if (!due.length) return 0;

    const ids = due.map((b) => b._id);
    const [fb, rv] = await Promise.all([
        Feedback.find({ booking: { $in: ids } }, 'booking').lean(),
        Review.find({ bookingId: { $in: ids } }, 'bookingId').lean(),
    ]);
    const answered = new Set([...fb.map((f) => String(f.booking)), ...rv.map((r) => String(r.bookingId))]);

    let sent = 0;
    for (const { _id } of due) {
        const b = await Booking.findOneAndUpdate({ _id, reviewRequestedAt: null }, { $set: { reviewRequestedAt: now } }, { new: true })
            .populate('listing', 'title city area location').populate('user', 'name email');
        if (!b || answered.has(String(_id)) || !b.user?.email || !b.listing) continue;
        try {
            const mail = reviewRequestEmail({ guest: b.user, listing: b.listing, booking: b });
            await enqueueEmail({ to: b.user.email, ...mail, kind: 'review-request', dedupeKey: `review-request:${_id}` });
            sent++;
        } catch (err) {
            // Let the next run try again
            await Booking.updateOne({ _id }, { $unset: { reviewRequestedAt: 1 } });
            logger.error('reviews.request_failed', { bookingId: String(_id), error: err.message });
        }
    }
    if (sent) logger.info('reviews.requested', { count: sent });
    return sent;
}
