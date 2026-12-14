import crypto from 'node:crypto';
import { getIndex } from '../search/searchIndex.js';
import { parseQuery } from '../search/queryParser.js';
import { retrieve } from './retrieval.js';
import Listing from '../../models/listingModel.js';
import { availability, createHold, quote, validateDates, roomPrice, totalRooms, BookingError, HOLD_MINUTES } from '../booking/inventory.js';
import { enqueueEmail } from '../mail/outbox.js';
import { holdEmail } from '../mail/templates.js';

/**
 * Tools the booking agent can call. Each returns:
 *   result  - compact JSON for the model
 *   summary - one line for the "what Nest did" trace in the UI
 *   card    - optional structured data the UI renders (stays, a hold)
 * Booking is human-in-the-loop by design: the agent can *hold* a stay (no money
 * moves); only the signed-in user can pay, from the hold card or the email link.
 */
export const TOOL_DEFS = [
    {
        name: 'search_stays',
        description: 'Search Boulevard stays. Put the vibe/needs in `query` (e.g. "quiet, near the beach, good wifi"). Put the budget in max_price_per_night, not in the query. With check_in/check_out it also checks availability and prices the stay. booking_type "room" finds co-living homes where a single room can be booked.',
        input_schema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'What the guest wants, in plain words' },
                city: { type: 'string' },
                max_price_per_night: { type: 'number', description: 'INR per night (per room when booking_type is "room")' },
                guests: { type: 'integer', minimum: 1 },
                check_in: { type: 'string', description: 'YYYY-MM-DD' },
                check_out: { type: 'string', description: 'YYYY-MM-DD' },
                booking_type: { type: 'string', enum: ['entire', 'room', 'any'] },
                limit: { type: 'integer', minimum: 1, maximum: 8 },
            },
            required: ['query'],
        },
    },
    {
        name: 'get_stay_details',
        description: 'Details for one stay: description, amenities, rating, guest review excerpts, eco features, co-living house rules.',
        input_schema: { type: 'object', properties: { listing_id: { type: 'string' } }, required: ['listing_id'] },
    },
    {
        name: 'check_availability',
        description: 'Check if a stay is free for dates and get the exact price. booking_type "room" books part of a co-living home.',
        input_schema: {
            type: 'object',
            properties: {
                listing_id: { type: 'string' },
                check_in: { type: 'string', description: 'YYYY-MM-DD' },
                check_out: { type: 'string', description: 'YYYY-MM-DD' },
                booking_type: { type: 'string', enum: ['entire', 'room'] },
                rooms: { type: 'integer', minimum: 1 },
            },
            required: ['listing_id', 'check_in', 'check_out'],
        },
    },
    {
        name: 'hold_booking',
        description: `Reserve a stay for the signed-in guest for ${HOLD_MINUTES} minutes. This does not charge money: the guest reviews and pays from the checkout card. Only call this when the guest has asked you to book/reserve (or confirmed a specific option) and the dates are known.`,
        input_schema: {
            type: 'object',
            properties: {
                listing_id: { type: 'string' },
                check_in: { type: 'string', description: 'YYYY-MM-DD' },
                check_out: { type: 'string', description: 'YYYY-MM-DD' },
                booking_type: { type: 'string', enum: ['entire', 'room'] },
                rooms: { type: 'integer', minimum: 1 },
                guests: { type: 'integer', minimum: 1 },
            },
            required: ['listing_id', 'check_in', 'check_out'],
        },
    },
];

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const isId = (s) => /^[a-f0-9]{24}$/i.test(String(s || ''));
const site = () => process.env.FRONTEND_URL || 'http://localhost:5173';

function stayCard(doc, extra = {}) {
    return {
        id: doc._id, title: doc.title, city: doc.city, state: doc.state, image: doc.images?.[0], beds: doc.beds,
        price: doc.price, rating: doc.rating, reviewCount: doc.reviewCount, ecoScore: doc.ecoScore,
        fidelity: doc.fidelity && !doc.fidelity.provisional ? doc.fidelity.score : null,
        coLiving: Boolean(doc.coLiving?.enabled) && totalRooms(doc) > 1, roomPrice: roomPrice(doc), ...extra,
    };
}

async function searchStays(input) {
    const index = await getIndex();
    const parsed = parseQuery(String(input.query || ''), { knownCities: index.cities });
    const maxPrice = input.max_price_per_night ?? parsed.filters.maxPrice;
    const city = input.city || parsed.filters.city;
    const guests = input.guests ?? parsed.filters.guests;
    const type = input.booking_type || 'any';
    const limit = Math.min(input.limit || 5, 8);
    const dated = input.check_in && input.check_out;
    if (dated) validateDates(input.check_in, input.check_out);

    const { results } = await retrieve(`${parsed.text} ${city ?? ''}`.trim() || 'stay', { limit: 40 });
    const out = [];
    let unavailable = 0;
    for (const r of results) {
        const doc = index.byId.get(String(r.listing._id));
        if (!doc) continue;
        if (city && doc.city?.toLowerCase() !== city.toLowerCase()) continue;
        const co = Boolean(doc.coLiving?.enabled) && totalRooms(doc) > 1;
        const wantsRoom = type === 'room' || (type === 'any' && maxPrice && doc.price > maxPrice && co && roomPrice(doc) <= maxPrice);
        if (type === 'room' && !co) continue;
        if (!wantsRoom && guests && totalRooms(doc) * 2 < guests) continue;
        const nightly = wantsRoom ? roomPrice(doc) : doc.price;
        if (maxPrice && nightly > maxPrice) continue;

        const extra = { bookingType: wantsRoom ? 'room' : 'entire', nightly, why: r.reasons?.slice(0, 2) };
        if (dated) {
            const a = await availability(doc, input.check_in, input.check_out);
            const ok = wantsRoom ? a.roomsFree >= 1 : a.entireAvailable;
            if (!ok) { unavailable++; continue; }
            const q = quote(doc, { start: input.check_in, end: input.check_out, type: wantsRoom ? 'room' : 'entire', rooms: 1 });
            Object.assign(extra, { total: q.total, nights: q.nights, roomsFree: a.roomsFree, totalRooms: a.totalRooms });
        }
        out.push(stayCard(doc, extra));
        if (out.length >= limit) break;
    }
    const result = {
        filters: { city: city || null, max_price_per_night: maxPrice || null, guests: guests || null, booking_type: type, dates: dated ? `${input.check_in} to ${input.check_out}` : null },
        unavailable_for_dates: unavailable,
        stays: out.map((s) => ({
            listing_id: s.id, title: s.title, city: s.city, bedrooms: s.beds, booking_type: s.bookingType,
            price_per_night: s.nightly, entire_home_price: s.price, co_living: s.coLiving, room_price: s.coLiving ? s.roomPrice : undefined,
            rating: s.rating, reviews: s.reviewCount, fidelity_score: s.fidelity, eco_score: s.ecoScore, total_for_stay: s.total, nights: s.nights,
            rooms_free: s.roomsFree, why: s.why,
        })),
    };
    return {
        result,
        summary: `Searched ${index.listings.length} stays${city ? ` in ${city}` : ''}${maxPrice ? ` under ${inr(maxPrice)}` : ''}${dated ? ', checked dates' : ''}: ${out.length} match${out.length === 1 ? '' : 'es'}`,
        card: { type: 'stays', stays: out, dates: dated ? { checkIn: input.check_in, checkOut: input.check_out } : null },
    };
}

async function stayDetails({ listing_id }) {
    if (!isId(listing_id)) return { result: { error: 'Unknown listing_id' }, summary: 'Looked up an unknown stay' };
    const index = await getIndex();
    const doc = index.byId.get(String(listing_id));
    if (!doc) return { result: { error: 'Stay not found' }, summary: 'Stay not found' };
    return {
        result: {
            listing_id: doc._id, title: doc.title, city: doc.city, address: doc.location, bedrooms: doc.beds, bathrooms: doc.baths,
            price_per_night: doc.price, description: String(doc.description || '').slice(0, 600), tags: doc.tags,
            rating: doc.rating, reviews: doc.reviewCount, eco_score: doc.ecoScore, eco_features: doc.ecoFeatures,
            fidelity: doc.fidelity && !doc.fidelity.provisional
                ? { score: doc.fidelity.score, range: [doc.fidelity.lower, doc.fidelity.upper], pillars: Object.fromEntries(Object.entries(doc.fidelity.pillars || {}).map(([k, v]) => [k, v.score])) }
                : null,
            co_living: doc.coLiving?.enabled ? { room_price: roomPrice(doc), rooms: totalRooms(doc), house_rules: doc.coLiving.houseRules || [] } : null,
            review_excerpts: (doc.reviewSnippets || []).slice(0, 4).map((t) => String(t).slice(0, 200)),
        },
        summary: `Read details and reviews for ${doc.title}`,
    };
}

async function checkAvailability(input) {
    if (!isId(input.listing_id)) return { result: { error: 'Unknown listing_id' }, summary: 'Unknown stay' };
    validateDates(input.check_in, input.check_out);
    const listing = await Listing.findById(input.listing_id).lean();
    if (!listing) return { result: { error: 'Stay not found' }, summary: 'Stay not found' };
    const type = input.booking_type || 'entire';
    const rooms = input.rooms || 1;
    const a = await availability(listing, input.check_in, input.check_out);
    const ok = type === 'room' ? a.coLiving && a.roomsFree >= rooms : a.entireAvailable;
    const q = quote(listing, { start: input.check_in, end: input.check_out, type, rooms });
    return {
        result: {
            available: ok, booking_type: type, rooms_free: a.roomsFree, total_rooms: a.totalRooms, co_living: a.coLiving,
            nights: q.nights, price_per_night: q.unitPrice, total: q.total,
            note: !ok && type === 'entire' && a.roomsFree > 0 && a.coLiving ? `${a.roomsFree} room(s) are still free for co-living` : undefined,
        },
        summary: `${listing.title}: ${ok ? `available, ${inr(q.total)} for ${q.nights} night${q.nights > 1 ? 's' : ''}` : 'not available for those dates'}`,
    };
}

async function holdBooking(input, ctx) {
    if (!ctx.user) {
        ctx.needsLogin = true;
        return { result: { error: 'login_required', message: 'The guest must sign in before a stay can be held. Ask them to sign in (a sign-in button is shown).' }, summary: 'Needs sign-in to hold a stay' };
    }
    if (ctx.user.role !== 'viewer') return { result: { error: 'Host accounts cannot book stays.' }, summary: 'Host accounts cannot book' };
    if (!isId(input.listing_id)) return { result: { error: 'Unknown listing_id' }, summary: 'Unknown stay' };
    try {
        const { booking, quote: q, listing } = await createHold({
            listingId: input.listing_id, userId: ctx.user._id, start: input.check_in, end: input.check_out,
            type: input.booking_type || 'entire', rooms: input.rooms || 1, guests: input.guests || 1,
            source: 'agent', checkoutGroup: `agent_${crypto.randomUUID()}`,
        });
        const checkoutUrl = `${site()}/checkout/${booking._id}`;
        const mail = holdEmail({ name: ctx.user.name, listing, booking, checkoutUrl, minutes: HOLD_MINUTES });
        await enqueueEmail({ to: ctx.user.email, ...mail, kind: 'agent-hold', dedupeKey: `agent-hold:${booking._id}` }).catch(() => {});
        const hold = {
            bookingId: String(booking._id), listingId: String(listing._id), title: listing.title, city: listing.city, image: listing.images?.[0],
            checkIn: input.check_in, checkOut: input.check_out, type: booking.type, rooms: booking.rooms, nights: q.nights,
            total: booking.price, holdExpiresAt: booking.holdExpiresAt, checkoutUrl: `/checkout/${booking._id}`,
        };
        ctx.holds.push(hold);
        return {
            result: { held: true, booking_id: hold.bookingId, total: hold.total, nights: q.nights, booking_type: booking.type, hold_minutes: HOLD_MINUTES, emailed_to_guest: true, next_step: 'Guest pays from the checkout card shown under your reply.' },
            summary: `Held ${listing.title} (${booking.type === 'room' ? `${booking.rooms} room` : 'entire home'}) for ${HOLD_MINUTES} min, ${inr(booking.price)}`,
            card: { type: 'hold', hold },
        };
    } catch (err) {
        if (err instanceof BookingError) return { result: { error: err.message, code: err.code }, summary: `Couldn't hold: ${err.message}` };
        throw err;
    }
}

const RUNNERS = { search_stays: searchStays, get_stay_details: stayDetails, check_availability: checkAvailability, hold_booking: holdBooking };

export async function runTool(name, input = {}, ctx) {
    const fn = RUNNERS[name];
    if (!fn) return { result: { error: `Unknown tool ${name}` }, summary: `Unknown tool ${name}`, ok: false };
    try {
        const out = await fn(input || {}, ctx);
        return { ...out, ok: !out.result?.error };
    } catch (err) {
        const message = err instanceof BookingError ? err.message : 'Tool failed';
        return { result: { error: message }, summary: `${name} failed: ${message}`, ok: false };
    }
}
