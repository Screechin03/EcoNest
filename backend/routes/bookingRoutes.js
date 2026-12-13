import express from 'express';
import bookingSchema from '../models/bookingModel.js';
import listingSchema from '../models/listingModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { body, validationResult } from 'express-validator';
import dayjs from 'dayjs';
const router = express.Router();
import { sendEmail, emailTemplates } from '../utils/email.js';
import { createHold, BookingError, availability, quote, validateDates } from '../services/booking/inventory.js';
import { confirmPayment, createCheckout, razorpay, simulated } from '../services/booking/payments.js';
import { bookingsReleased, bookingsConfirmed } from '../services/events/inventory.js';
import { releaseExpiredHolds } from '../services/booking/janitor.js';

/** Map service errors (BookingError) to HTTP responses. */
const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res, next); } catch (err) {
        if (err instanceof BookingError) return res.status(err.status).json({ error: err.message, code: err.code });
        next(err);
    }
};

/** Queue guest + host emails for newly confirmed bookings (idempotent per booking). */
export async function notifyConfirmed(bookings) {
    for (const booking of bookings) {
        const guest = booking.user, host = booking.listing?.owner;
        if (guest?.email) {
            const m = emailTemplates.bookingConfirmation(booking, guest, host || {});
            await sendEmail(guest.email, m.subject, m.text, m.html, { dedupeKey: `booking-confirmed:${booking._id}:guest`, kind: 'booking-confirmed' });
        }
        if (host?.email) {
            const m = emailTemplates.newBookingHost(booking, guest, host);
            await sendEmail(host.email, m.subject, m.text, m.html, { dedupeKey: `booking-confirmed:${booking._id}:host`, kind: 'booking-host' });
        }
    }
}

/**
 * Availability + price for a date range, including co-living room counts and
 * anonymous housemate "vibes". Public, so the property page can show it before login.
 */
router.get('/availability/:listingId', handle(async (req, res) => {
    const listing = await listingSchema.findById(req.params.listingId).lean();
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const { start, end } = req.query;
    validateDates(start, end);
    const avail = await availability(listing, start, end);
    res.json({
        ...avail,
        houseRules: listing.coLiving?.houseRules || [],
        quotes: {
            entire: quote(listing, { start, end, type: 'entire' }),
            room: avail.coLiving ? quote(listing, { start, end, type: 'room', rooms: 1 }) : null,
        },
    });
}));
// Create a new booking (only for viewers, not owners)
router.post(
    '/',
    authMiddleware,
    [
        body('listing').isMongoId(),
        body('startDate').isISO8601(),
        body('endDate').isISO8601(),
        body('type').optional().isIn(['entire', 'room']),
        body('rooms').optional().isInt({ min: 1, max: 20 }),
        body('guests').optional().isInt({ min: 1, max: 30 }),
        body('vibe').optional().isArray({ max: 6 }),
    ],
    handle(async (req, res) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
        if (req.user.role !== 'viewer') {
            return res.status(403).json({ error: 'Only guest accounts can make bookings.' });
        }
        // Holds inventory (entire home or co-living rooms) with optimistic concurrency.
        const { booking, quote: q, listing } = await createHold({
            listingId: req.body.listing,
            userId: req.user.id,
            start: req.body.startDate,
            end: req.body.endDate,
            type: req.body.type || 'entire',
            rooms: req.body.rooms,
            guests: req.body.guests,
            vibe: req.body.vibe || [],
            checkoutGroup: req.body.checkoutGroup,
            paymentOrderId: req.body.paymentOrderId,
        });
        res.status(201).json({
            booking,
            totalPrice: q.total,
            nights: q.nights,
            holdExpiresAt: booking.holdExpiresAt,
            meetingWith: { id: listing.owner },
            message: 'Booking held. Please complete payment before the hold expires.',
        });
    })
);

// Get all bookings for current user
router.get('/', authMiddleware, async (req, res, next) => {
    try {
        console.log(`Fetching bookings for user: ${req.user.id}`);

        const bookings = await bookingSchema.find({ user: req.user.id })
            .populate('listing')
            .sort({ startDate: -1 });

        console.log(`Found ${bookings.length} bookings for user: ${req.user.id}`);

        res.json(bookings);
    } catch (err) {
        console.error('Error fetching bookings:', err);
        next(err);
    }
});

// Get bookings for a specific listing (for property owners)
router.get('/listing/:listingId', authMiddleware, async (req, res, next) => {
    try {
        const listing = await listingSchema.findById(req.params.listingId);
        if (!listing) return res.status(404).json({ error: 'listingSchema not found' });
        if (!listing.owner.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }
        const bookings = await bookingSchema.find({ listing: listing._id }).populate('user', 'name email');
        res.json(bookings);
    } catch (err) {
        next(err);
    }
});

// Get bookings for a specific property (for property owners)
router.get('/property/:propertyId', authMiddleware, async (req, res, next) => {
    try {
        const { propertyId } = req.params;

        // Verify that the user owns this property
        const listing = await listingSchema.findById(propertyId);
        if (!listing) {
            return res.status(404).json({ error: 'Property not found' });
        }

        if (!listing.owner.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized to view bookings for this property' });
        }

        // Fetch all bookings for this property
        const bookings = await bookingSchema
            .find({ listing: propertyId })
            .populate('user', 'name email')
            .populate('listing', 'title')
            .sort({ startDate: 1 });

        res.json(bookings);
    } catch (err) {
        next(err);
    }
});

// Get single booking details - this should come AFTER the more specific routes
router.get('/:id', authMiddleware, async (req, res, next) => {
    try {
        const booking = await bookingSchema.findById(req.params.id)
            .populate('listing')
            .populate('user', 'name email');

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // Check if user owns this booking or is the property owner
        if (!booking.user._id.equals(req.user.id) && !booking.listing.owner.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        res.json(booking);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id', authMiddleware, async (req, res, next) => {
    try {
        const booking = await bookingSchema.findById(req.params.id).populate({
            path: 'listing',
            populate: { path: 'owner', select: 'name email' }
        }).populate('user', 'name email');

        if (!booking) return res.status(404).json({ error: 'bookingSchema not found' });
        if (!booking.user.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // Refund if payment was made and booking was confirmed
        let refund = null;
        let refundInfo = null;
        if (booking.status === 'confirmed' && booking.paymentId) {
            const simulatedPayment = simulated() && booking.razorpayOrderId?.startsWith('sim_order_');
            refund = simulatedPayment
                ? { id: `sim_refund_${booking._id}`, simulated: true }   // local test mode: no real money moved
                : await razorpay().payments.refund(booking.paymentId, { amount: booking.price * 100 }); // in paise
            refundInfo = `Refund of ₹${booking.price?.toLocaleString()} has been initiated. It will be processed within 3-5 business days and credited to your original payment method.`;
        }

        const wasHolding = ['confirmed', 'pending'].includes(booking.status);
        booking.status = 'cancelled';
        await booking.save();
        if (wasHolding) await bookingsReleased([booking], 'cancelled');   // Stay Radar offers it to the next guest

        // Send comprehensive cancellation email to guest
        const guestEmailData = emailTemplates.bookingCancellation(
            booking,
            booking.user,
            refundInfo
        );
        await sendEmail(
            req.user.email,
            guestEmailData.subject,
            guestEmailData.text,
            guestEmailData.html,
            { dedupeKey: `booking-cancelled:${booking._id}:guest`, kind: 'booking-cancelled' }
        );

        // Send cancellation notification email to host
        const hostEmailData = emailTemplates.bookingCancellationHost(
            booking,
            booking.user,
            booking.listing.owner,
            refundInfo
        );
        await sendEmail(
            booking.listing.owner.email,
            hostEmailData.subject,
            hostEmailData.text,
            hostEmailData.html,
            { dedupeKey: `booking-cancelled:${booking._id}:host`, kind: 'booking-cancelled' }
        );

        res.json({
            message: 'Booking cancelled',
            refund: refund ? 'Refund initiated' : 'No refund (booking not paid or not confirmed)'
        });
    } catch (err) {
        next(err);
    }
});
router.patch('/:id/approve', authMiddleware, async (req, res, next) => {
    try {
        const booking = await bookingSchema.findById(req.params.id).populate('listing');
        if (!booking) return res.status(404).json({ error: 'bookingSchema not found' });
        if (!booking.listing.owner.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }
        booking.status = 'confirmed';
        await booking.save();
        res.json({ message: 'bookingSchema approved' });
    } catch (err) {
        next(err);
    }
});
/** Server-priced payment order for this booking's checkout group. */
router.post('/:id/checkout', authMiddleware, handle(async (req, res) => {
    res.json(await createCheckout(req.params.id, req.user.id));
}));

// Confirm after payment. Requires the Razorpay signature; confirms the whole group.
router.post('/:id/confirm', authMiddleware, handle(async (req, res) => {
    const { bookings, newlyConfirmed } = await confirmPayment(req.params.id, req.user.id, {
        paymentId: req.body.paymentId, orderId: req.body.orderId, signature: req.body.signature,
    });
    const fresh = bookings.filter((b) => newlyConfirmed.includes(String(b._id)));
    await notifyConfirmed(fresh);
    await bookingsConfirmed(fresh, req.user.id);
    res.json({ message: 'Booking confirmed', booking: bookings[0], bookings });
}));

// Handle payment failure - cleanup pending booking
router.post('/:id/payment-failed', authMiddleware, async (req, res, next) => {
    try {
        const booking = await bookingSchema.findById(req.params.id);

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        if (!booking.user.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // Find and cleanup all pending bookings with the same payment order ID
        if (booking.status === 'pending') {
            // Release the hold for the whole checkout group (or just this booking)
            const key = booking.checkoutGroup || booking.paymentOrderId;
            const filter = key
                ? { user: req.user.id, status: 'pending', $or: [{ checkoutGroup: key }, { paymentOrderId: key }] }
                : { _id: booking._id, status: 'pending' };
            const released = await bookingSchema.find(filter).populate('listing', 'city').lean();
            const deletedBookings = await bookingSchema.deleteMany({ ...filter, _id: { $in: released.map((b) => b._id) } });
            await bookingsReleased(released, 'released');

            res.json({
                message: 'Pending bookings cleaned up due to payment failure',
                deletedCount: deletedBookings.deletedCount
            });
        } else {
            res.status(400).json({ error: 'Cannot cleanup non-pending booking' });
        }
    } catch (err) {
        next(err);
    }
});

// Confirm all bookings paid in one order (multi-room / co-living). Signature required.
router.post('/:id/confirm-payment-order', authMiddleware, handle(async (req, res) => {
    const { bookings, newlyConfirmed } = await confirmPayment(req.params.id, req.user.id, {
        paymentId: req.body.paymentId, orderId: req.body.orderId, signature: req.body.signature,
    });
    const fresh = bookings.filter((b) => newlyConfirmed.includes(String(b._id)));
    await notifyConfirmed(fresh);
    await bookingsConfirmed(fresh, req.user.id);
    res.json({
        message: 'All bookings confirmed successfully',
        bookings,
        totalBookings: bookings.length,
        totalAmount: bookings.reduce((sum, b) => sum + (b.price || 0), 0),
    });
}));

// Release expired holds (also runs on a schedule). Only touches holds that already expired.
router.post('/cleanup-expired', async (req, res, next) => {
    try {
        const deletedCount = await releaseExpiredHolds();
        res.json({ message: 'Expired holds released', deletedCount });
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/reject', authMiddleware, async (req, res, next) => {
    try {
        const booking = await bookingSchema.findById(req.params.id).populate('listing');
        if (!booking) return res.status(404).json({ error: 'bookingSchema not found' });
        if (!booking.listing.owner.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }
        booking.status = 'cancelled';
        await booking.save();
        await bookingsReleased([booking], 'rejected');
        res.json({ message: 'bookingSchema rejected' });
    } catch (err) {
        next(err);
    }
});

export default router;