import Booking from '../../models/bookingModel.js';
import { bookingsReleased } from '../events/inventory.js';
import { logger } from '../../lib/logger.js';

/**
 * Deletes holds that expired (plus a grace period, in case a payment is in
 * flight) and publishes a "released" event for each, so Stay Radar can offer the
 * freed dates to the next guest in line. Each delete is conditional on the hold
 * being unchanged, so a payment that extended it at the same moment wins.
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

    const released = [];
    for (const b of expired) {
        const del = await Booking.deleteOne({ _id: b._id, status: 'pending', holdExpiresAt: b.holdExpiresAt ?? null });
        if (del.deletedCount) released.push(b);
    }
    if (released.length) {
        await bookingsReleased(released, 'hold_expired');
        logger.info('holds.released', { count: released.length });
    }
    return released.length;
}
