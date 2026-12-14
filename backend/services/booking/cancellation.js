import Booking from '../../models/bookingModel.js';
import { BookingError } from './inventory.js';
import { issueRefund } from './confirmation.js';
import { bookingsReleased } from '../events/inventory.js';
import { enqueueEmail } from '../mail/outbox.js';
import { cancelledByGuestEmail, guestCancelledHostEmail, cancelledByHostEmail } from '../mail/templates.js';
import { logger } from '../../lib/logger.js';

const populated = (id) => Booking.findById(id)
    .populate({ path: 'listing', populate: { path: 'owner', select: 'name email' } })
    .populate('user', 'name email');

/**
 * Cancel one booking, by its guest or by the host of its home.
 *
 * The booking is claimed with a conditional update before any money moves, so
 * a double click, a retry, or a guest and host cancelling at the same moment
 * refund it once. A paid booking is marked refund "due" in the same update;
 * if Razorpay is down the janitor retries it, and the guest is never left with
 * a cancelled booking and no refund on record.
 */
export async function cancelBooking(bookingId, { by, actorId }) {
    const booking = await populated(bookingId);
    if (!booking) throw new BookingError('Booking not found', 404, 'not_found');
    const allowed = by === 'guest' ? booking.user?._id?.equals(actorId) : booking.listing?.owner?._id?.equals(actorId);
    if (!allowed) throw new BookingError('Not authorized', 403, 'forbidden');
    if (booking.status === 'cancelled') {
        return { booking, refund: booking.refund?.status ? { amount: booking.refund.amount, status: booking.refund.status } : null, already: true };
    }

    const wasConfirmed = booking.status === 'confirmed';
    const paid = wasConfirmed && Boolean(booking.paymentId);
    const won = await Booking.findOneAndUpdate(
        { _id: booking._id, status: booking.status },
        {
            $set: {
                status: 'cancelled', cancelledBy: by,
                ...(by === 'host' ? { hostCancelledAfterConfirm: wasConfirmed } : {}),  // scorer: a broken confirmed booking hurts reliability
                ...(paid ? { refund: { status: 'due', amount: booking.price || 0 } } : {}),
            },
            $unset: { holdExpiresAt: 1 },
        },
        { new: true },
    );
    if (!won) throw new BookingError('This booking changed a moment ago. Refresh and try again.', 409, 'conflict');

    await bookingsReleased([won], by === 'host' ? 'rejected' : 'cancelled');  // Stay Radar offers the dates to the next guest
    // A cancelled stay needs no IDs: delete any the guest sent, now rather than in 30 days
    await import('../checkin/service.js').then((m) => m.purgeBooking(won._id)).catch((err) => logger.error('checkin.purge_on_cancel_failed', { bookingId: String(won._id), error: err.message }));
    const refunded = paid ? await issueRefund(booking.paymentId, [won], by === 'host' ? 'host_cancelled' : 'guest_cancelled') : null;
    const refund = paid ? { amount: booking.price || 0, status: refunded ? 'done' : 'due' } : null;

    // An unpaid hold that its guest let go needs no emails; everything else does.
    const guest = booking.user, host = booking.listing?.owner, listing = booking.listing;
    const mails = [];
    if (by === 'guest' && wasConfirmed) {
        if (guest?.email) mails.push({ to: guest.email, ...cancelledByGuestEmail({ guest, listing, booking, refund }), kind: 'booking-cancelled', dedupeKey: `booking-cancelled:${booking._id}:guest` });
        if (host?.email) mails.push({ to: host.email, ...guestCancelledHostEmail({ host, guest, listing, booking }), kind: 'booking-cancelled', dedupeKey: `booking-cancelled:${booking._id}:host` });
    }
    if (by === 'host' && guest?.email) {
        mails.push({ to: guest.email, ...cancelledByHostEmail({ guest, listing, booking, refund, wasConfirmed }), kind: 'booking-cancelled', dedupeKey: `booking-cancelled:${booking._id}:guest` });
    }
    for (const m of mails) {
        await enqueueEmail(m).catch((err) => logger.error('mail.cancel_enqueue_failed', { booking: String(booking._id), error: err.message }));
    }
    logger.info('booking.cancelled', { booking: String(booking._id), by, paid, refund: refund?.status });
    return { booking: won, refund };
}
