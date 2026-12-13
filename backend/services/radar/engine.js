import crypto from 'node:crypto';
import Watch from '../../models/watchModel.js';
import Listing from '../../models/listingModel.js';
import User from '../../models/userMode.js';
import Booking from '../../models/bookingModel.js';
import { availability, createHold, BookingError } from '../booking/inventory.js';
import { enqueueEmail } from '../mail/outbox.js';
import { radarHoldEmail, radarNoticeEmail } from '../mail/templates.js';
import { windowsFor, eventTouches, fitsBudget, fitsSpace, isStale, normCity, nightlyPrice, searchRange, overlaps } from './matcher.js';
import { logger } from '../../lib/logger.js';

/**
 * Stay Radar engine: turns freed inventory into offers for waiting guests.
 *
 * Fairness: watches are served first-come, first-served (queuedAt). A guest who
 * lets an offer lapse goes to the back of the line; two lapses pause the watch.
 * Safety: every offer is a normal hold made through createHold (optimistic
 * concurrency), and a watch moves active -> offered with a conditional update,
 * so two Radar workers can never double-book a room or double-offer a guest.
 */
export const OFFER_MINUTES = Number(process.env.RADAR_OFFER_MINUTES || 30);
export const MAX_STRIKES = 2;
const NOTICE_COOLDOWN_MS = 6 * 3600_000;
const site = () => process.env.FRONTEND_URL || 'http://localhost:5173';

export const metrics = { events: 0, offers: 0, notices: 0, lapsed: 0, booked: 0, sweeps: 0, lastSweepAt: null };

const activeFilter = (now = new Date()) => ({
    status: 'active',
    $or: [{ cooldownUntil: null }, { cooldownUntil: { $lte: now } }],
});

async function notifyUser(watch, listing, offer) {
    const user = await User.findById(watch.user).select('name email').lean();
    if (!user?.email) return;
    const tpl = offer.kind === 'hold'
        ? radarHoldEmail({ name: user.name, listing, offer, minutes: OFFER_MINUTES, checkoutUrl: `${site()}/checkout/${offer.booking}` })
        : radarNoticeEmail({ name: user.name, listing, offer, url: `${site()}/listing/${listing._id}` });
    await enqueueEmail({ to: user.email, ...tpl, kind: `radar-${offer.kind}`, dedupeKey: `radar:${watch._id}:${offer.booking || `${listing._id}:${offer.start.toISOString()}`}` });
}

/**
 * Try to serve one watch from one listing. Returns the offer, or null.
 * Also returns null (without trying) when the listing doesn't suit the watch.
 */
export async function tryOffer(watch, listing, now = new Date()) {
    if (String(listing.owner) === String(watch.user)) return null;
    if (!fitsBudget(listing, watch)) return null;
    if (watch.type === 'room' && !(listing.coLiving?.enabled && listing.beds > 1)) return null;

    for (const win of windowsFor(watch, now)) {
        const avail = await availability(listing, win.start, win.end);
        if (!fitsSpace(avail, watch)) continue;

        // Claim the watch so no other worker offers it something at the same time
        const claimed = await Watch.findOneAndUpdate({ _id: watch._id, ...activeFilter(now) }, { $set: { status: 'offered' } }, { new: true });
        if (!claimed) return null;

        if (!watch.autoHold) {
            const offer = { kind: 'notice', listing: listing._id, start: win.start, end: win.end, price: nightlyPrice(listing, watch), at: now, outcome: 'notified' };
            await Watch.updateOne({ _id: watch._id }, { $set: { status: 'active', cooldownUntil: new Date(now.getTime() + NOTICE_COOLDOWN_MS) }, $push: { offers: offer } });
            await notifyUser(watch, listing, offer);
            metrics.notices++;
            return offer;
        }

        try {
            const { booking, quote } = await createHold({
                listingId: listing._id, userId: watch.user, start: win.start, end: win.end,
                type: watch.type, rooms: watch.rooms, source: 'radar', holdMinutes: OFFER_MINUTES,
                checkoutGroup: `radar_${crypto.randomUUID()}`,
            });
            const offer = { kind: 'hold', listing: listing._id, booking: booking._id, start: win.start, end: win.end, price: quote.total, at: now, expiresAt: booking.holdExpiresAt, outcome: 'pending' };
            await Watch.updateOne({ _id: watch._id }, { $push: { offers: offer } });
            await notifyUser(watch, listing, offer);
            metrics.offers++;
            logger.info('radar.offer', { watch: String(watch._id), listing: String(listing._id), booking: String(booking._id), shift: win.shift });
            return offer;
        } catch (err) {
            // Lost a race for the space (or the host changed something): release the claim
            await Watch.updateOne({ _id: watch._id, status: 'offered' }, { $set: { status: 'active' } });
            if (!(err instanceof BookingError)) throw err;
            if (err.code === 'unavailable' || err.code === 'contention') continue;
            return null;
        }
    }
    return null;
}

/** Freed or new inventory on one listing: serve waiting watches in FIFO order. */
export async function matchListing(listingId, evt = {}, now = new Date()) {
    const listing = await Listing.findById(listingId).lean();
    if (!listing) return { watches: 0, offers: 0 };
    const watches = await Watch.find({
        ...activeFilter(now),
        $and: [{ $or: [{ listing: listing._id }, { mode: 'city', city: normCity(listing.city) }] }],
    }).sort({ queuedAt: 1 }).limit(100).lean();

    let offers = 0;
    for (const w of watches) {
        if (!eventTouches(evt, w)) continue;
        if (await tryOffer(w, listing, now)) offers++;
    }
    return { watches: watches.length, offers };
}

/** Check one watch against everything it could match (new watches, reconciliation). */
export async function checkWatch(watchId, now = new Date()) {
    const w = await Watch.findById(watchId).lean();
    if (!w || w.status !== 'active') return null;
    if (isStale(w, now)) {
        await Watch.updateOne({ _id: w._id, status: 'active' }, { $set: { status: 'expired', closedReason: 'The dates passed' } });
        return null;
    }
    await Watch.updateOne({ _id: w._id }, { $set: { lastCheckedAt: now } });
    const listings = w.mode === 'listing'
        ? await Listing.find({ _id: w.listing }).lean()
        : await Listing.find({ city: new RegExp(`^\\s*${w.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).sort({ price: 1 }).limit(25).lean();
    for (const l of listings) {
        const offer = await tryOffer(w, l, now);
        if (offer) return offer;
    }
    return null;
}

/** An offer's hold ran out unpaid: back of the line, or pause after repeated no-shows. */
export async function offerLapsed(bookingId, { declined = false } = {}) {
    const w = await Watch.findOne({ 'offers.booking': bookingId, status: 'offered' }).lean();
    if (!w) return false;
    if (declined) {
        await Watch.updateOne({ _id: w._id, status: 'offered', 'offers.booking': bookingId },
            { $set: { status: 'cancelled', closedReason: 'You released the offer', 'offers.$.outcome': 'declined' } });
        return true;
    }
    const strikes = (w.strikes || 0) + 1;
    const paused = strikes >= MAX_STRIKES;
    await Watch.updateOne({ _id: w._id, status: 'offered', 'offers.booking': bookingId }, {
        $set: {
            status: paused ? 'paused' : 'active', strikes, queuedAt: new Date(), 'offers.$.outcome': 'lapsed',
            ...(paused ? { closedReason: `${MAX_STRIKES} offers went unclaimed` } : {}),
        },
    });
    metrics.lapsed++;
    return true;
}

/** Payment went through: close the watch that produced it, and the guest's duplicates. */
export async function bookingsConfirmed(evt) {
    let closed = 0;
    for (const id of evt.bookings || []) {
        const r = await Watch.updateOne({ 'offers.booking': id }, { $set: { status: 'booked', closedReason: 'Booked', 'offers.$.outcome': 'booked' } });
        closed += r.modifiedCount;
        if (r.modifiedCount) metrics.booked++;
    }
    // A guest who booked the same stay another way no longer needs to wait for it
    const b = evt.bookings?.length ? await Booking.findById(evt.bookings[0]).lean() : null;
    if (b) {
        const r = await Watch.updateMany(
            { user: b.user, listing: b.listing, status: 'active', checkIn: { $lt: b.endDate }, checkOut: { $gt: b.startDate } },
            { $set: { status: 'booked', closedReason: 'You booked this stay' } },
        );
        closed += r.modifiedCount;
    }
    return closed;
}

/** Entry point for every event the Radar service consumes. Idempotent. */
export async function handleEvent(evt) {
    metrics.events++;
    switch (evt.type) {
        case 'released': {
            let lapsed = false;
            if (evt.bookingSource === 'radar') lapsed = await offerLapsed(evt.booking, { declined: ['released', 'cancelled'].includes(evt.reason) });
            return { lapsed, ...(await matchListing(evt.listing, evt)) };
        }
        case 'listed':
            return matchListing(evt.listing, {});
        case 'watch_created':
            return { offer: Boolean(await checkWatch(evt.watch)) };
        case 'confirmed':
            return { closed: await bookingsConfirmed(evt) };
        default:
            return { ignored: true };
    }
}

/**
 * Reconciliation: expire stale watches and re-check the longest-waiting ones,
 * covering anything events missed (a lost publish, data changed by hand).
 */
export async function sweep({ now = new Date(), limit = 25 } = {}) {
    metrics.sweeps++;
    metrics.lastSweepAt = now.toISOString();
    const stale = await Watch.find({ status: { $in: ['active', 'paused'] }, checkIn: { $lt: new Date(now.getTime() + 4 * 86_400_000) } }).lean();
    let expired = 0;
    for (const w of stale) {
        if (isStale(w, now)) {
            await Watch.updateOne({ _id: w._id, status: w.status }, { $set: { status: 'expired', closedReason: 'The dates passed' } });
            expired++;
        }
    }
    const due = await Watch.find({ ...activeFilter(now), $and: [{ $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $lt: new Date(now.getTime() - 10 * 60_000) } }] }] })
        .sort({ queuedAt: 1 }).limit(limit).select('_id').lean();
    let offers = 0;
    for (const w of due) if (await checkWatch(w._id, now)) offers++;
    return { expired, checked: due.length, offers };
}

/** 1-based place in line among watches waiting for the same thing. */
export async function queuePosition(watch) {
    if (watch.status !== 'active') return null;
    const same = watch.mode === 'listing' ? { listing: watch.listing?._id || watch.listing } : { mode: 'city', city: watch.city };
    const { start, end } = searchRange(watch);
    // Only guests whose dates could compete for the same nights are "ahead"
    const ahead = await Watch.find({ ...same, status: 'active', queuedAt: { $lt: watch.queuedAt } }).select('checkIn checkOut flexDays').lean();
    return 1 + ahead.filter((w) => overlaps(searchRange(w), { start, end })).length;
}

export async function radarStats() {
    const rows = await Watch.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}
