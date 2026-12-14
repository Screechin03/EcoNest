import Booking from '../../models/bookingModel.js';
import { bookingsReleased } from '../events/inventory.js';
import { simulated } from './payments.js';
import { capturedPayment, confirmOrder, issueRefund } from './confirmation.js';
import { logger } from '../../lib/logger.js';

/** Razorpay can be asked about an order (real keys, not the local simulator). */
const canAskRazorpay = () => !simulated() && Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

/**
 * Confirm one order if Razorpay says it is paid.
 * @returns {'paid'|'unpaid'|'unknown'} unknown: Razorpay could not be asked; keep the hold
 */
async function settle(orderId) {
    let paymentId;
    try {
        paymentId = await capturedPayment(orderId);
    } catch (err) {
        logger.warn('payments.order_check_failed', { orderId, error: err.error?.description || err.message });
        return 'unknown';
    }
    await Booking.updateMany({ razorpayOrderId: orderId, status: 'pending' }, { $set: { paymentCheckedAt: new Date() } });
    if (!paymentId) return 'unpaid';
    try {
        await confirmOrder({ orderId, paymentId });
        logger.info('payments.confirmed_by_janitor', { orderId });
    } catch (err) {
        if (err.code !== 'hold_lost') {
            logger.error('payments.janitor_confirm_failed', { orderId, error: err.message });
            return 'unknown';
        }
    }
    return 'paid';
}

/**
 * Orders paid at Razorpay whose browser never reported back (tab closed,
 * network dropped, the confirm call failed): confirm them and send the emails.
 * Waits `minAgeMs` so the browser's own confirm normally gets there first.
 */
export async function reconcileOpenOrders({ now = new Date(), minAgeMs = 2 * 60_000, recheckMs = 2 * 60_000, limit = 20 } = {}) {
    if (!canAskRazorpay()) return 0;
    const orders = await Booking.distinct('razorpayOrderId', {
        status: 'pending',
        razorpayOrderId: { $type: 'string' },
        updatedAt: { $lt: new Date(now.getTime() - minAgeMs) },
        $or: [{ paymentCheckedAt: null }, { paymentCheckedAt: { $lt: new Date(now.getTime() - recheckMs) } }],
    });
    let paid = 0;
    for (const orderId of orders.slice(0, limit)) if ((await settle(orderId)) === 'paid') paid++;
    return paid;
}

/** Retry refunds that failed when a paid hold lost its dates. */
export async function retryDueRefunds({ now = new Date(), limit = 20 } = {}) {
    const due = await Booking.find({ 'refund.status': 'due', updatedAt: { $lt: new Date(now.getTime() - 60_000) } }).limit(limit).lean();
    const byPayment = Map.groupBy ? Map.groupBy(due, (b) => b.paymentId) : due.reduce((m, b) => m.set(b.paymentId, [...(m.get(b.paymentId) || []), b]), new Map());
    for (const [paymentId, bookings] of byPayment) if (paymentId) await issueRefund(paymentId, bookings);
    return due.length;
}

/**
 * Deletes holds that expired (plus a grace period, in case a payment is in
 * flight) and publishes a "released" event for each, so Stay Radar can offer the
 * freed dates to the next guest in line. A hold with a payment order is only
 * released once Razorpay confirms it was not paid; a paid one is confirmed.
 * Each delete is conditional on the hold being unchanged, so a payment that
 * extended it at the same moment wins.
 */
export async function releaseExpiredHolds({ now = new Date(), graceMs = 5 * 60_000, limit = 200 } = {}) {
    const cutoff = new Date(now.getTime() - graceMs);
    const legacyCutoff = new Date(now.getTime() - 30 * 60_000);
    const expired = await Booking.find({
        status: 'pending',
        $or: [
            { holdExpiresAt: { $lt: cutoff } },
            { holdExpiresAt: null, createdAt: { $lt: legacyCutoff } },  // bookings from before holds existed
        ],
    }).populate('listing', 'city').limit(limit).lean();

    const keep = new Set();
    if (canAskRazorpay()) {
        for (const orderId of new Set(expired.map((b) => b.razorpayOrderId).filter(Boolean))) {
            if ((await settle(orderId)) !== 'unpaid') keep.add(orderId);
        }
    }

    const released = [];
    for (const b of expired) {
        if (b.razorpayOrderId && keep.has(b.razorpayOrderId)) continue;
        const del = await Booking.deleteOne({ _id: b._id, status: 'pending', holdExpiresAt: b.holdExpiresAt ?? null });
        if (del.deletedCount) released.push(b);
    }
    if (released.length) {
        await bookingsReleased(released, 'hold_expired');
        logger.info('holds.released', { count: released.length });
    }
    return released.length;
}
