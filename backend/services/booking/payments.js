import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import Booking from '../../models/bookingModel.js';
import { BookingError, ensureHoldsValid } from './inventory.js';

/**
 * Payments for a checkout group (one or more held bookings paid together).
 * The amount always comes from the server's own prices, never from the client,
 * and a payment is accepted only with a valid Razorpay signature.
 *
 * PAYMENTS_MODE=simulate (refused in production) skips Razorpay so the full
 * flow, agent included, can be exercised locally without keys.
 */
let client = null;
export const simulated = () => process.env.PAYMENTS_MODE === 'simulate' && process.env.NODE_ENV !== 'production';
export function razorpay() {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new BookingError('Payments are not configured.', 503, 'payments_unconfigured');
    client ??= new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    return client;
}

export function signatureValid(orderId, paymentId, signature, secret = process.env.RAZORPAY_KEY_SECRET) {
    if (!orderId || !paymentId || !signature || !secret) return false;
    const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    const a = Buffer.from(expected), b = Buffer.from(String(signature));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** All pending bookings bought together with `bookingId`, for this user. */
export async function loadGroup(bookingId, userId) {
    const main = await Booking.findById(bookingId);
    if (!main) throw new BookingError('Booking not found', 404, 'not_found');
    if (String(main.user) !== String(userId)) throw new BookingError('Not authorized', 403, 'forbidden');
    const key = main.checkoutGroup || main.paymentOrderId;
    const group = key
        ? await Booking.find({ user: userId, status: 'pending', $or: [{ checkoutGroup: key }, { paymentOrderId: key }] })
        : main.status === 'pending' ? [main] : [];
    return { main, group };
}

/** Create the payment order for a group, priced by the server. */
export async function createCheckout(bookingId, userId) {
    const { main, group } = await loadGroup(bookingId, userId);
    if (!group.length) throw new BookingError(main.status === 'confirmed' ? 'This booking is already paid.' : 'This booking is no longer pending.', 409, 'not_pending');
    if (!(await ensureHoldsValid(group))) throw new BookingError('Sorry, those dates were taken while the hold had expired.', 409, 'hold_lost');

    const amount = group.reduce((s, b) => s + (b.price || 0), 0);
    let order;
    if (simulated()) {
        order = { id: `sim_order_${crypto.randomBytes(8).toString('hex')}`, amount: amount * 100, currency: 'INR' };
    } else {
        order = await razorpay().orders.create({ amount: Math.round(amount * 100), currency: 'INR', receipt: String(main._id).slice(-20), notes: { bookings: group.map((b) => String(b._id)).join(',') } });
    }
    await Booking.updateMany({ _id: { $in: group.map((b) => b._id) } }, { $set: { razorpayOrderId: order.id } });
    return {
        orderId: order.id, amount: order.amount, currency: order.currency, keyId: simulated() ? null : process.env.RAZORPAY_KEY_ID,
        simulated: simulated(), bookings: group.map((b) => String(b._id)), total: amount,
        holdExpiresAt: group.reduce((m, b) => (b.holdExpiresAt && (!m || b.holdExpiresAt < m) ? b.holdExpiresAt : m), null),
    };
}

// Confirming a paid order lives in confirmation.js (browser, janitor and retries share it).
