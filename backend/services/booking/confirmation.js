import Booking from '../../models/bookingModel.js';
import { BookingError, ensureHoldsValid } from './inventory.js';
import { razorpay, signatureValid, simulated } from './payments.js';
import { sendEmail, emailTemplates } from '../../utils/email.js';
import { enqueueEmail } from '../mail/outbox.js';
import { holdLostEmail } from '../mail/templates.js';
import { bookingsConfirmed } from '../events/inventory.js';
import { logger } from '../../lib/logger.js';

/**
 * Turning a paid order into confirmed bookings, from any of three doors:
 *   - the guest's browser after checkout (signature-verified),
 *   - the janitor, which asks Razorpay about orders whose browser never came back,
 *   - a retry of either.
 * Every door ends in finalize(), which is idempotent: emails and events carry
 * dedupe keys, so they go out exactly once however many times it runs, and a
 * retry after a crash mid-way still sends what the first attempt didn't.
 */

const populated = (filter) => Booking.find(filter)
    .populate({ path: 'listing', populate: { path: 'owner', select: 'name email' } })
    .populate('user', 'name email');

/** Queue guest + host emails for confirmed bookings (idempotent per booking). */
export async function notifyConfirmed(bookings) {
    const errors = [];
    for (const booking of bookings) {
        const guest = booking.user, host = booking.listing?.owner;
        const jobs = [];
        if (guest?.email) {
            const m = emailTemplates.bookingConfirmation(booking, guest, host || {});
            jobs.push(sendEmail(guest.email, m.subject, m.text, m.html, { dedupeKey: `booking-confirmed:${booking._id}:guest`, kind: 'booking-confirmed' }));
        } else logger.warn('mail.confirm_no_guest_email', { booking: String(booking._id) });
        if (host?.email) {
            const m = emailTemplates.newBookingHost(booking, guest || {}, host);
            jobs.push(sendEmail(host.email, m.subject, m.text, m.html, { dedupeKey: `booking-confirmed:${booking._id}:host`, kind: 'booking-host' }));
        } else logger.warn('mail.confirm_no_host_email', { booking: String(booking._id) });
        for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') errors.push(r.reason);
    }
    // Surface the failure so the caller's retry (or the next janitor pass) sends what is missing.
    if (errors.length) throw errors[0];
}

async function finalize(bookings, userId) {
    if (!bookings.length) return;
    await notifyConfirmed(bookings);
    await bookingsConfirmed(bookings, userId);
}

/**
 * The order was paid but a lapsed hold's dates went to someone else. Claim each
 * booking (pending -> cancelled) before refunding, so a concurrent confirm of
 * the same order can never be refunded; refund only what was claimed.
 */
async function refundLostHold(pending, orderId, paymentId) {
    const claimed = [];
    for (const b of pending) {
        const won = await Booking.findOneAndUpdate(
            { _id: b._id, status: 'pending' },
            { $set: { status: 'cancelled', cancelledBy: 'system', paymentId, refund: { status: 'due', amount: b.price || 0 } }, $unset: { holdExpiresAt: 1 } },
            { new: true },
        );
        if (won) claimed.push(won);
    }
    if (!claimed.length) return false;
    await issueRefund(paymentId, claimed);
    const first = (await populated({ _id: claimed[0]._id }))[0];
    if (first?.user?.email) {
        const amount = claimed.reduce((s, b) => s + (b.price || 0), 0);
        await enqueueEmail({ to: first.user.email, ...holdLostEmail({ name: first.user.name, listing: first.listing, booking: first, amount }), kind: 'hold-lost', dedupeKey: `hold-lost:${orderId}` })
            .catch((err) => logger.error('mail.hold_lost_enqueue_failed', { orderId, error: err.message }));
    }
    logger.warn('booking.hold_lost_refund', { orderId, bookings: claimed.map((b) => String(b._id)) });
    return true;
}

/** Refund bookings marked refund.status "due". Failures stay "due" for the janitor to retry. */
export async function issueRefund(paymentId, bookings, reason = 'hold_lost') {
    const amount = bookings.reduce((s, b) => s + (b.refund?.amount ?? b.price ?? 0), 0);
    try {
        const refund = simulated() || String(paymentId).startsWith('sim_')
            ? { id: `sim_refund_${paymentId}` }
            : await razorpay().payments.refund(paymentId, { amount: Math.round(amount * 100), notes: { reason } });
        await Booking.updateMany({ _id: { $in: bookings.map((b) => b._id) }, 'refund.status': 'due' }, { $set: { 'refund.status': 'done', 'refund.id': refund.id }, $unset: { 'refund.error': 1 } });
        return true;
    } catch (err) {
        await Booking.updateMany({ _id: { $in: bookings.map((b) => b._id) } }, { $set: { 'refund.error': String(err.error?.description || err.message).slice(0, 300) } });
        logger.error('payments.refund_failed', { paymentId, error: err.error?.description || err.message });
        return false;
    }
}

/**
 * Confirm every booking of a paid order. `userId` is set on the browser path
 * (it must be the payer); the janitor path trusts Razorpay's own record.
 */
export async function confirmOrder({ orderId, paymentId, userId }) {
    const scope = { razorpayOrderId: orderId, ...(userId ? { user: userId } : {}) };
    const pending = await Booking.find({ ...scope, status: 'pending' });
    if (pending.length && !(await ensureHoldsValid(pending))) {
        if (await refundLostHold(pending, orderId, paymentId)) {
            throw new BookingError('Those dates were taken after the hold expired. A full refund has been started and we have emailed you.', 409, 'hold_lost');
        }
        // Someone else resolved these bookings meanwhile (a concurrent confirm); fall through to their state.
    }
    const updated = pending.length
        ? await Booking.updateMany({ _id: { $in: pending.map((b) => b._id) }, status: 'pending' }, { $set: { status: 'confirmed', paymentId }, $unset: { holdExpiresAt: 1 } })
        : { modifiedCount: 0 };
    const bookings = await populated({ ...scope, status: 'confirmed' });
    if (!bookings.length) {
        // Nothing to confirm: tell a retry what actually happened instead of "confirmed" with no bookings.
        const refunded = await Booking.exists({ ...scope, status: 'cancelled', 'refund.status': { $in: ['due', 'done'] } });
        if (refunded) throw new BookingError('Those dates were taken after the hold expired. A full refund has been started and we have emailed you.', 409, 'hold_lost');
        throw new BookingError('This booking is no longer pending. If you were charged, contact support with your payment id.', 409, 'not_pending');
    }
    // Notify for the whole order, not only what this call flipped: if an earlier
    // attempt confirmed but died before queueing mail, this is where it goes out.
    await finalize(bookings, userId || bookings[0]?.user?._id);
    return { bookings, newlyConfirmed: updated.modifiedCount ? pending.map((b) => String(b._id)) : [] };
}

/** Browser path: verify Razorpay's signature, then confirm. */
export async function confirmPayment(bookingId, userId, { paymentId, orderId, signature }) {
    const main = await Booking.findById(bookingId);
    if (!main) throw new BookingError('Booking not found', 404, 'not_found');
    if (String(main.user) !== String(userId)) throw new BookingError('Not authorized', 403, 'forbidden');
    if (!orderId || main.razorpayOrderId !== orderId) throw new BookingError('Payment does not match this booking.', 400, 'order_mismatch');
    const ok = simulated() && orderId.startsWith('sim_order_')
        ? signature === 'simulated'
        : signatureValid(orderId, paymentId, signature);
    if (!ok) throw new BookingError('Payment could not be verified.', 400, 'bad_signature');
    return confirmOrder({ orderId, paymentId, userId });
}

/**
 * The captured payment for an order, asking Razorpay directly.
 * @returns {Promise<string|null>} payment id, or null when unpaid
 */
export async function capturedPayment(orderId) {
    const { items = [] } = await razorpay().orders.fetchPayments(orderId);
    return items.find((p) => p.status === 'captured')?.id || null;
}
