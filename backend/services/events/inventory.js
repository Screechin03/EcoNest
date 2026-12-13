import { publish } from './bus.js';

/**
 * Producer helpers: the API calls these after it changes inventory. They only
 * record facts ("these dates freed up"); what to do about them is the Radar
 * service's business.
 */
const id = (x) => x?._id || x;

export async function bookingsReleased(bookings, reason) {
    for (const b of bookings) {
        if (!b) continue;
        await publish('released', {
            listing: id(b.listing), city: b.listing?.city, start: b.startDate, end: b.endDate,
            reason, booking: b._id, bookingSource: b.source,
        }, { dedupeKey: `released:${b._id}` });
    }
}

export async function listingChanged(listing, reason) {
    await publish('listed', { listing: listing._id, city: listing.city, reason });
}

export async function bookingsConfirmed(bookings, userId) {
    if (!bookings.length) return;
    await publish('confirmed', { bookings: bookings.map(id), user: userId, listing: id(bookings[0].listing) },
        { dedupeKey: `confirmed:${bookings.map(id).sort().join(',')}` });
}

export async function watchCreated(watch) {
    await publish('watch_created', { watch: watch._id, listing: watch.listing, city: watch.city });
}
