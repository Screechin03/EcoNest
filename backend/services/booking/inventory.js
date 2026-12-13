import Booking from '../../models/bookingModel.js';
import Listing from '../../models/listingModel.js';

/**
 * Room-level inventory for a listing, used for both entire-home and co-living
 * bookings. A home has `beds` rooms. An entire-home booking takes all of them, and
 * a co-living booking takes N. Pending bookings hold their rooms until
 * `holdExpiresAt`, so two people paying at the same time can't both get the last room.
 *
 * Concurrency: holds are written with optimistic concurrency control on
 * listing.bookingVersion (read version, check capacity, insert, then
 * compare-and-swap the version; on conflict, undo and retry). That works on a
 * standalone MongoDB, with no multi-document transactions.
 */

export const HOLD_MINUTES = Number(process.env.BOOKING_HOLD_MINUTES || 15);
export const MAX_NIGHTS = 60;
const LEGACY_PENDING_MS = 30 * 60_000; // pending bookings created before holds existed
const DAY = 86_400_000;

export class BookingError extends Error {
    constructor(message, status = 400, code = 'invalid') { super(message); this.status = status; this.code = code; }
}

export const totalRooms = (listing) => Math.max(1, Number(listing?.beds) || 1);
export const roomPrice = (listing) =>
    listing?.coLiving?.roomPrice > 0 ? listing.coLiving.roomPrice : Math.ceil((listing.price / totalRooms(listing)) / 50) * 50;

/** Normalise to UTC midnight so "nights" are calendar nights. */
export const toDay = (d) => { const x = new Date(d); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); };
export const nightsBetween = (start, end) => Math.round((toDay(end) - toDay(start)) / DAY);

/** Mongo filter for bookings that currently occupy rooms. */
export function activeFilter(now = new Date()) {
    return {
        $or: [
            { status: 'confirmed' },
            { status: 'pending', holdExpiresAt: { $gt: now } },
            { status: 'pending', holdExpiresAt: { $exists: false }, createdAt: { $gt: new Date(now - LEGACY_PENDING_MS) } },
        ],
    };
}

// Listings created before this field existed have no bookingVersion: treat missing as 0.
const versionIs = (v) => (v ? v : { $in: [null, 0] });

const roomsTaken = (b, total) => (b.type === 'room' ? Math.min(b.rooms || 1, total) : total);

/**
 * Pure: the fewest free rooms on any night of [start, end).
 * bookings: [{ startDate, endDate, type, rooms }]
 */
export function minFreeRooms(bookings, total, start, end) {
    const s = toDay(start), e = toDay(end);
    let minFree = total;
    for (let night = s; night < e; night += DAY) {
        let used = 0;
        for (const b of bookings) if (toDay(b.startDate) <= night && toDay(b.endDate) > night) used += roomsTaken(b, total);
        minFree = Math.min(minFree, Math.max(0, total - used));
        if (minFree === 0) break;
    }
    return minFree;
}

export function quote(listing, { start, end, type = 'entire', rooms = 1 }) {
    const nights = nightsBetween(start, end);
    const unit = type === 'room' ? roomPrice(listing) * rooms : listing.price;
    return { nights, unitPrice: unit, total: unit * nights, type, rooms: type === 'room' ? rooms : totalRooms(listing) };
}

export function validateDates(start, end, now = new Date()) {
    const s = new Date(start), e = new Date(end);
    if (Number.isNaN(+s) || Number.isNaN(+e)) throw new BookingError('Pick valid check-in and check-out dates.');
    const nights = nightsBetween(s, e);
    if (nights <= 0) throw new BookingError('Check-out must be after check-in.');
    if (nights > MAX_NIGHTS) throw new BookingError(`Stays can be at most ${MAX_NIGHTS} nights.`);
    if (toDay(s) < toDay(now)) throw new BookingError('Check-in date is in the past.');
    return nights;
}

async function overlapping(listingId, start, end, { excludeIds = [], excludeGroup, userId } = {}) {
    const q = {
        listing: listingId,
        startDate: { $lt: new Date(end) },
        endDate: { $gt: new Date(start) },
        ...activeFilter(),
    };
    if (excludeIds.length) q._id = { $nin: excludeIds };
    const rows = await Booking.find(q).select('startDate endDate type rooms vibe user checkoutGroup paymentOrderId').lean();
    // A user's own bookings in the same checkout are one purchase, not competition
    return excludeGroup && userId
        ? rows.filter((b) => !(String(b.user) === String(userId) && (b.checkoutGroup || b.paymentOrderId) === excludeGroup))
        : rows;
}

/** Availability, price and (for co-living) anonymous housemate info for a date range. */
export async function availability(listing, start, end, opts = {}) {
    const total = totalRooms(listing);
    const rows = await overlapping(listing._id, start, end, opts);
    const free = minFreeRooms(rows, total, start, end);
    const housemates = rows.filter((b) => b.type === 'room').map((b) => ({ rooms: b.rooms || 1, vibe: b.vibe || [], from: b.startDate, to: b.endDate }));
    return {
        totalRooms: total,
        roomsFree: free,
        entireAvailable: free === total,
        coLiving: Boolean(listing.coLiving?.enabled) && total > 1,
        roomPrice: roomPrice(listing),
        entirePrice: listing.price,
        housemates,
    };
}

/**
 * Place a hold (a pending booking) if there is room, with optimistic concurrency.
 * Returns the saved booking document.
 */
export async function createHold({
    listingId, userId, start, end, type = 'entire', rooms = 1, guests = 1, vibe = [],
    source = 'web', checkoutGroup, paymentOrderId, holdMinutes = HOLD_MINUTES,
}) {
    validateDates(start, end);
    rooms = Math.max(1, Math.floor(Number(rooms) || 1));
    for (let attempt = 0; attempt < 5; attempt++) {
        const listing = await Listing.findById(listingId).lean();
        if (!listing) throw new BookingError('Listing not found', 404, 'not_found');
        if (String(listing.owner) === String(userId)) throw new BookingError('You cannot book your own listing.', 403, 'own_listing');

        const total = totalRooms(listing);
        if (type === 'room') {
            if (!listing.coLiving?.enabled || total < 2) throw new BookingError('This home is only bookable as a whole.', 400, 'no_coliving');
            if (rooms >= total) type = 'entire';            // booking every room == the whole home
        }
        const group = checkoutGroup || paymentOrderId;
        const rows = await overlapping(listing._id, start, end, { excludeGroup: group, userId });
        const free = minFreeRooms(rows, total, start, end);
        const need = type === 'room' ? rooms : total;
        if (free < need) {
            throw new BookingError(
                free === 0 ? 'Those dates are already taken.' : type === 'entire'
                    ? `Only ${free} of ${total} rooms are free on those dates (other guests are co-living). Book ${free === 1 ? 'a room' : `${free} rooms`} instead?`
                    : `Only ${free} room${free === 1 ? '' : 's'} left for those dates.`,
                409, 'unavailable',
            );
        }

        const q = quote(listing, { start, end, type, rooms });
        const booking = await Booking.create({
            user: userId, listing: listing._id, startDate: new Date(start), endDate: new Date(end),
            status: 'pending', price: q.total, type, rooms: q.rooms, guests: Math.max(1, Number(guests) || 1),
            vibe: type === 'room' ? vibe.slice(0, 6).map((v) => String(v).slice(0, 40)) : [],
            holdExpiresAt: new Date(Date.now() + holdMinutes * 60_000),
            checkoutGroup: group, paymentOrderId, source,
        });

        // Compare-and-swap: if anyone placed a hold since we read, re-check from scratch
        const cas = await Listing.updateOne({ _id: listing._id, bookingVersion: versionIs(listing.bookingVersion) }, { $inc: { bookingVersion: 1 } });
        if (cas.modifiedCount === 1) return { booking, quote: q, listing };
        await Booking.deleteOne({ _id: booking._id });
        await new Promise((r) => setTimeout(r, 5 + Math.random() * 25 * (attempt + 1)));
    }
    throw new BookingError('The listing is busy, please try again.', 409, 'contention');
}

/**
 * Before confirming a payment: if a hold already lapsed, its rooms may have
 * gone to someone else. Re-check capacity (excluding the group itself) and re-take the hold.
 */
export async function ensureHoldsValid(bookings) {
    const now = new Date();
    const lapsed = bookings.filter((b) => b.status === 'pending' && b.holdExpiresAt && b.holdExpiresAt <= now);
    if (!lapsed.length) return true;
    const ids = bookings.map((b) => b._id);
    for (const b of lapsed) {
        const listing = await Listing.findById(b.listing._id || b.listing).lean();
        const rows = await overlapping(listing._id, b.startDate, b.endDate, { excludeIds: ids });
        const free = minFreeRooms(rows, totalRooms(listing), b.startDate, b.endDate);
        const need = b.type === 'room' ? b.rooms : totalRooms(listing);
        if (free < need) return false;
        const cas = await Listing.updateOne({ _id: listing._id, bookingVersion: versionIs(listing.bookingVersion) }, { $inc: { bookingVersion: 1 } });
        if (!cas.modifiedCount) return false;
    }
    await Booking.updateMany({ _id: { $in: lapsed.map((b) => b._id) } }, { $set: { holdExpiresAt: new Date(Date.now() + 10 * 60_000) } });
    return true;
}
