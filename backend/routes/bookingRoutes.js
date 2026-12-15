import express from 'express';
import bookingSchema from '../models/bookingModel.js';
import listingSchema from '../models/listingModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { body, validationResult } from 'express-validator';
import dayjs from 'dayjs';
const router = express.Router();
import { createHold, BookingError, availability, quote, validateDates } from '../services/booking/inventory.js';
import { createCheckout } from '../services/booking/payments.js';
import { confirmPayment } from '../services/booking/confirmation.js';
import { cancelBooking } from '../services/booking/cancellation.js';
import { bookingsReleased } from '../services/events/inventory.js';
import { releaseExpiredHolds } from '../services/booking/janitor.js';

/** Map service errors (BookingError) to HTTP responses. */
const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res, next); } catch (err) {
        if (err instanceof BookingError) return res.status(err.status).json({ error: err.message, code: err.code });
        next(err);
    }
};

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
            .populate({ path: 'listing', populate: { path: 'owner', select: 'name email' } })
            .populate('user', 'name email');

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // Check if user owns this booking or is the property owner
        if (!booking.user?._id.equals(req.user.id) && !booking.listing?.owner?._id.equals(req.user.id)) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // The host's email is for guests with a confirmed stay, not for holds.
        const out = booking.toObject();
        if (out.status !== 'confirmed' && out.listing?.owner) delete out.listing.owner.email;
        res.json(out);
    } catch (err) {
        next(err);
    }
});

/** Guest cancels: a paid stay is refunded in full (see services/booking/cancellation.js). */
router.delete('/:id', authMiddleware, handle(async (req, res) => {
    const { booking, refund } = await cancelBooking(req.params.id, { by: 'guest', actorId: req.user.id });
    res.json({ message: 'Booking cancelled', booking, refund: refund ? 'Refund initiated' : 'No refund (booking not paid or not confirmed)', refundDetail: refund });
}));
/** Server-priced payment order for this booking's checkout group. */
router.post('/:id/checkout', authMiddleware, handle(async (req, res) => {
    res.json(await createCheckout(req.params.id, req.user.id));
}));

// Confirm after payment. Requires the Razorpay signature; confirms the whole group.
router.post('/:id/confirm', authMiddleware, handle(async (req, res) => {
    const { bookings } = await confirmPayment(req.params.id, req.user.id, {
        paymentId: req.body.paymentId, orderId: req.body.orderId, signature: req.body.signature,
    });
    // confirmPayment queues the emails and the inventory event (idempotently) for the whole order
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
    const { bookings } = await confirmPayment(req.params.id, req.user.id, {
        paymentId: req.body.paymentId, orderId: req.body.orderId, signature: req.body.signature,
    });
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

/**
 * Host cancels a hold or a confirmed stay. There is deliberately no "approve":
 * a booking is confirmed only by its payment, so a host can't mark unpaid
 * dates as taken. A paid stay is refunded in full and the guest is emailed.
 */
router.patch('/:id/reject', authMiddleware, handle(async (req, res) => {
    const { booking, refund } = await cancelBooking(req.params.id, { by: 'host', actorId: req.user.id });
    res.json({ message: 'Booking cancelled', booking, refund });
}));

export default router;