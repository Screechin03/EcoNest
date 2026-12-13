/**
 * Pure matching rules for Stay Radar (no I/O, unit-tested).
 */
import { roomPrice, toDay } from '../booking/inventory.js';

const DAY = 86_400_000;
export const normCity = (c = '') => String(c).trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Date windows a watch accepts, closest to what was asked first:
 * exact dates, then 1 day earlier, 1 day later, 2 earlier... up to flexDays.
 * Same number of nights each time; windows starting in the past are skipped.
 */
export function windowsFor(watch, today = new Date()) {
    const start0 = toDay(watch.checkIn);
    const nights = Math.max(1, Math.round((toDay(watch.checkOut) - start0) / DAY));
    const shifts = [0];
    for (let d = 1; d <= (watch.flexDays || 0); d++) shifts.push(-d, d);
    const t = toDay(today);
    return shifts
        .map((s) => ({ shift: s, start: new Date(start0 + s * DAY), end: new Date(start0 + (s + nights) * DAY) }))
        .filter((w) => w.start.getTime() >= t);
}

/** The whole span of dates a watch could use, for overlap tests against events. */
export function searchRange(watch) {
    const f = (watch.flexDays || 0) * DAY;
    return { start: new Date(toDay(watch.checkIn) - f), end: new Date(toDay(watch.checkOut) + f) };
}

export const overlaps = (a, b) => toDay(a.start) < toDay(b.end) && toDay(b.start) < toDay(a.end);

/** An event touches a watch if it has no date range (new listing) or overlaps the watch's span. */
export const eventTouches = (evt, watch) => !evt?.start || !evt?.end || overlaps(evt, searchRange(watch));

/** Price per night of what the watch would book. */
export const nightlyPrice = (listing, watch) => (watch.type === 'room' ? roomPrice(listing) * (watch.rooms || 1) : Number(listing.price) || 0);

export const fitsBudget = (listing, watch) => !watch.maxPrice || nightlyPrice(listing, watch) <= watch.maxPrice;

/** Does this availability snapshot satisfy the watch? */
export function fitsSpace(avail, watch) {
    if (!avail) return false;
    if (watch.type === 'room') return avail.coLiving && avail.roomsFree >= (watch.rooms || 1);
    return avail.entireAvailable;
}

/** True once even the latest acceptable check-in date has passed. */
export const isStale = (watch, today = new Date()) => windowsFor(watch, today).length === 0;
