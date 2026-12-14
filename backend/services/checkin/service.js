import Booking from '../../models/bookingModel.js';
import Listing from '../../models/listingModel.js';
import CheckIn, { ID_TYPES } from '../../models/checkInModel.js';
import { enqueueEmail } from '../mail/outbox.js';
import {
    checkinSubmittedHostEmail, checkinApprovedEmail, checkinChangesEmail, checkinReminderGuestEmail, checkinReminderHostEmail,
} from '../mail/templates.js';
import { putFile, readFile, removeFile, sniff } from './storage.js';
import { unseal } from '../../lib/seal.js';
import { logger } from '../../lib/logger.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const KEEP_DAYS = 30;
export const MAX_BYTES = 8 * 1024 * 1024;

export class CheckInError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

const ref = (b) => String(b._id).slice(-8).toUpperCase();
const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);

/**
 * The booking, who is asking (guest or host), and its check-in. Anyone else
 * gets "not found", so the API never confirms that a booking exists.
 */
export async function access(bookingId, user) {
    if (!/^[a-f\d]{24}$/i.test(String(bookingId))) throw new CheckInError(404, 'Booking not found');
    const booking = await Booking.findById(bookingId)
        .populate({ path: 'listing', select: 'title images city area location owner selfCheckIn.enabled', populate: { path: 'owner', select: 'name email' } })
        .populate('user', 'name email');
    if (!booking?.listing) throw new CheckInError(404, 'Booking not found');
    const role = sameId(booking.user, user._id) ? 'guest' : sameId(booking.listing.owner, user._id) ? 'host' : null;
    if (!role) throw new CheckInError(404, 'Booking not found');
    const checkIn = await CheckIn.findOne({ booking: booking._id });
    return { booking, role, checkIn };
}

/** Arrival instructions go out only after approval, from the morning of check-in day until the stay ends. */
async function releasedInstructions(booking, checkIn, now) {
    if (checkIn?.status !== 'approved' || !booking.listing.selfCheckIn?.enabled) return { state: 'none' };
    const opens = new Date(booking.startDate);   // midnight UTC = 05:30 IST on check-in day
    if (now < opens) return { state: 'later', opensAt: opens };
    if (now > new Date(booking.endDate).getTime() + 12 * HOUR) return { state: 'none' };
    const l = await Listing.findById(booking.listing._id).select('+selfCheckIn.instructions').lean();
    const text = unseal(l?.selfCheckIn?.instructions);
    return text ? { state: 'open', text } : { state: 'none' };
}

/** What the guest or host may see. Storage keys never leave the server. */
export async function view({ booking, role, checkIn }, now = new Date()) {
    const l = booking.listing;
    const out = {
        role,
        booking: {
            _id: booking._id, ref: ref(booking), status: booking.status, startDate: booking.startDate, endDate: booking.endDate, guests: booking.guests || 1,
            guestName: booking.user?.name, listing: { _id: l._id, title: l.title, images: (l.images || []).slice(0, 1), city: l.city, area: l.area, location: l.location, hostName: l.owner?.name, selfCheckIn: Boolean(l.selfCheckIn?.enabled) },
        },
        checkIn: checkIn ? {
            status: checkIn.status, adults: checkIn.adults, arrival: checkIn.arrival, submittedAt: checkIn.submittedAt, reviewedAt: checkIn.reviewedAt,
            reviewNote: checkIn.reviewNote, purgedAt: checkIn.purgedAt, purgeAt: checkIn.purgeAt, submissions: checkIn.submissions,
            guests: checkIn.guests.map((g) => ({
                name: g.name, idType: g.idType, idLast4: g.idLast4, foreign: g.foreign, nationality: g.nationality,
                files: (g.files || []).map((f) => ({ id: String(f._id), side: f.side, mime: f.mime })),
            })),
        } : { status: 'not_started', guests: [] },
        open: booking.status === 'confirmed' && new Date(booking.endDate) > now,
    };
    if (role === 'guest') out.instructions = await releasedInstructions(booking, checkIn, now);
    return out;
}

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Guest submits (or updates) who is staying and their IDs.
 * @param {object} data   parsed form: { adults, arrival, consent, guests: [{ name, idType, idLast4, foreign, nationality, keep: { front, back } }] }
 * @param {object[]} files multer files named g{index}_{front|back}
 */
export async function submit({ booking, role, checkIn }, user, data, files, now = new Date()) {
    if (role !== 'guest') throw new CheckInError(403, 'Only the guest can send IDs for this stay.');
    if (booking.status !== 'confirmed') throw new CheckInError(409, 'Pre check-in opens once the booking is paid.');
    if (new Date(booking.endDate) <= now) throw new CheckInError(409, 'This stay has ended.');
    if (checkIn?.status === 'approved') throw new CheckInError(409, 'Your host already approved these IDs. Write to them if something changed.');
    if (checkIn?.purgedAt) throw new CheckInError(409, 'These IDs were deleted. Write to us if you need to send them again.');
    if (data?.consent !== true) throw new CheckInError(400, 'Please agree to share these IDs with your host.');

    const max = Math.max(1, Math.min(16, booking.guests || 1));
    const adults = Number(data.adults);
    if (!Number.isInteger(adults) || adults < 1 || adults > max) throw new CheckInError(400, `Add IDs for 1 to ${max} adult${max > 1 ? 's' : ''}.`);
    if (!Array.isArray(data.guests) || data.guests.length !== adults) throw new CheckInError(400, 'Add details for each adult.');

    const byField = new Map((files || []).map((f) => [f.fieldname, f]));
    for (const f of files || []) {
        if (!/^g\d{1,2}_(front|back)$/.test(f.fieldname) || Number(f.fieldname.slice(1).split('_')[0]) >= adults) throw new CheckInError(400, 'Unexpected file.');
        f.mime = sniff(f.buffer);
        if (!f.mime) throw new CheckInError(400, 'IDs must be a photo (JPG, PNG, HEIC, WebP) or a PDF.');
    }
    const previous = new Map((checkIn?.guests || []).flatMap((g) => (g.files || []).map((f) => [String(f._id), f])));

    const guests = data.guests.map((g, i) => {
        const name = clean(g.name, 80);
        const idType = String(g.idType || '');
        const foreign = g.foreign === true;
        const idLast4 = clean(g.idLast4, 4).toUpperCase();
        const who = adults > 1 ? `Adult ${i + 1}: ` : '';
        if (name.length < 2) throw new CheckInError(400, `${who}add the full name as it appears on the ID.`);
        if (!ID_TYPES.includes(idType)) throw new CheckInError(400, `${who}choose the type of ID.`);
        if (foreign && idType !== 'passport') throw new CheckInError(400, `${who}guests from outside India need a passport.`);
        if (!/^[A-Z0-9]{4}$/.test(idLast4)) throw new CheckInError(400, `${who}add the last 4 characters of the ID number.`);
        const sides = {};
        for (const side of ['front', 'back']) {
            if (byField.get(`g${i}_${side}`)) sides[side] = { upload: byField.get(`g${i}_${side}`) };
            else if (g.keep?.[side] && previous.get(String(g.keep[side]))) sides[side] = { kept: previous.get(String(g.keep[side])) };
        }
        if (!sides.front) throw new CheckInError(400, `${who}add a photo of the ID.`);
        return { name, idType, idLast4, foreign, nationality: foreign ? clean(g.nationality, 40) : 'Indian', sides };
    });

    // Upload everything new first; if any upload fails, remove what did go up.
    const uploaded = [];
    try {
        for (const g of guests) {
            for (const side of ['front', 'back']) {
                const s = g.sides[side];
                if (s?.upload) { s.key = await putFile(s.upload.buffer); uploaded.push(s.key); }
            }
        }
    } catch (err) {
        await Promise.allSettled(uploaded.map(removeFile));
        if (err.status) throw new CheckInError(err.status, err.message);
        logger.error('checkin.upload_failed', { booking: String(booking._id), error: err.message });
        throw new CheckInError(502, 'Upload failed. Please try again.');
    }

    const doc = {
        listing: booking.listing._id, guest: booking.user._id, host: booking.listing.owner._id,
        status: 'submitted', adults, arrival: clean(data.arrival, 20), consentAt: now, submittedAt: now,
        reviewNote: '', reviewedAt: null, purgeAt: new Date(new Date(booking.endDate).getTime() + KEEP_DAYS * DAY),
        guests: guests.map((g) => ({
            name: g.name, idType: g.idType, idLast4: g.idLast4, foreign: g.foreign, nationality: g.nationality,
            files: ['front', 'back'].filter((side) => g.sides[side]).map((side) => {
                const s = g.sides[side];
                return s.kept ? s.kept.toObject() : { key: s.key, side, mime: s.upload.mime, bytes: s.upload.size };
            }),
        })),
    };
    // Only a not-yet-approved check-in can change, so a guest can't overwrite IDs the host just approved.
    const saved = await CheckIn.findOneAndUpdate(
        { booking: booking._id, status: { $ne: 'approved' } },
        { $set: doc, $inc: { submissions: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
    ).catch(async (err) => {
        await Promise.allSettled(uploaded.map(removeFile));
        if (err?.code === 11000) throw new CheckInError(409, 'Your host already approved these IDs.');
        throw err;
    });

    // Files replaced by this submission are deleted now, not in 30 days.
    const kept = new Set(saved.guests.flatMap((g) => g.files.map((f) => f.key)));
    await Promise.allSettled([...previous.values()].filter((f) => !kept.has(f.key)).map((f) => removeFile(f.key)));

    await enqueueEmail({
        to: booking.listing.owner.email,
        ...checkinSubmittedHostEmail({ host: booking.listing.owner, guest: booking.user, listing: booking.listing, booking, adults, resubmitted: saved.submissions > 1 }),
        kind: 'checkin-submitted', dedupeKey: `checkin-submitted:${booking._id}:${saved.submissions}`,
    }).catch((err) => logger.error('checkin.notify_host_failed', { booking: String(booking._id), error: err.message }));
    logger.info('checkin.submitted', { booking: String(booking._id), adults, files: uploaded.length });
    return saved;
}

/** Host approves, or asks for a new photo with a reason the guest will read. */
export async function review({ booking, role, checkIn }, user, { decision, note }, now = new Date()) {
    if (role !== 'host') throw new CheckInError(403, 'Only the host can review IDs.');
    if (!checkIn || checkIn.status !== 'submitted') throw new CheckInError(409, 'There is nothing waiting for review.');
    if (!['approve', 'changes'].includes(decision)) throw new CheckInError(400, 'Choose approve or ask for changes.');
    const why = clean(note, 500);
    if (decision === 'changes' && why.length < 3) throw new CheckInError(400, 'Tell the guest what to fix.');
    const status = decision === 'approve' ? 'approved' : 'changes_requested';
    const saved = await CheckIn.findOneAndUpdate(
        { _id: checkIn._id, status: 'submitted', submissions: checkIn.submissions },   // the version the host looked at
        { $set: { status, reviewedAt: now, reviewNote: decision === 'changes' ? why : '' } },
        { new: true },
    );
    if (!saved) throw new CheckInError(409, 'The guest just sent new photos. Reload to see them.');

    const mail = decision === 'approve'
        ? checkinApprovedEmail({ guest: booking.user, listing: booking.listing, booking, selfCheckIn: Boolean(booking.listing.selfCheckIn?.enabled) })
        : checkinChangesEmail({ guest: booking.user, listing: booking.listing, booking, note: why });
    await enqueueEmail({ to: booking.user.email, ...mail, kind: `checkin-${status}`, dedupeKey: `checkin-${status}:${booking._id}:${saved.submissions}` })
        .catch((err) => logger.error('checkin.notify_guest_failed', { booking: String(booking._id), error: err.message }));
    return saved;
}

/** Stream one ID image to its guest or host, with the booking reference written across it. Every view is logged. */
export async function openFile({ booking, role, checkIn }, user, fileId, now = new Date()) {
    const file = checkIn?.guests.flatMap((g) => g.files || []).find((f) => String(f._id) === String(fileId));
    if (!file || checkIn.purgedAt) throw new CheckInError(404, 'This file is no longer available.');
    const out = await readFile(file.key, { watermark: `Boulevard check-in only - ${ref(booking)} - ${now.toISOString().slice(0, 10)}` });
    await CheckIn.updateOne({ _id: checkIn._id }, { $push: { views: { $each: [{ by: user._id, role, file: String(fileId), at: now }], $slice: -200 } } });
    return out;
}

/** Delete one booking's ID files now (stay cancelled). The register line stays. */
export async function purgeBooking(bookingId, now = new Date()) {
    const c = await CheckIn.findOneAndUpdate({ booking: bookingId, purgedAt: null }, { $set: { purgedAt: now } });
    if (!c) return 0;
    const keys = c.guests.flatMap((g) => (g.files || []).map((f) => f.key));
    await Promise.allSettled(keys.map(removeFile));
    await CheckIn.updateOne({ _id: c._id }, { $set: { 'guests.$[].files': [] } });
    return keys.length;
}

/** Hourly: delete ID files 30 days after checkout. */
export async function purgeExpired({ now = new Date(), limit = 100 } = {}) {
    const due = await CheckIn.find({ purgeAt: { $lte: now }, purgedAt: null }).select('booking').limit(limit).lean();
    let n = 0;
    for (const c of due) n += await purgeBooking(c.booking, now);
    if (due.length) logger.info('checkin.purged', { checkIns: due.length, files: n });
    return due.length;
}

/**
 * Hourly reminders, each sent once:
 *  - guests who haven't sent IDs, from 48 hours before check-in (not for stays booked in the last 6 hours: their confirmation email just asked);
 *  - hosts who haven't reviewed, from 24 hours before check-in.
 */
export async function remind({ now = new Date() } = {}) {
    let sent = 0;
    const soon = await Booking.find({
        status: 'confirmed',
        startDate: { $lte: new Date(now.getTime() + 48 * HOUR), $gte: new Date(now.getTime() - 12 * HOUR) },
        createdAt: { $lte: new Date(now.getTime() - 6 * HOUR) },
    }).select('_id listing user').limit(200).lean();
    for (const b of soon) {
        const existing = await CheckIn.findOne({ booking: b._id }).select('status guestRemindedAt').lean();
        if (existing && (existing.guestRemindedAt || ['submitted', 'approved'].includes(existing.status))) continue;
        const listing = await Listing.findById(b.listing).select('owner').lean();
        if (!listing) continue;
        const claimed = await CheckIn.findOneAndUpdate(
            { booking: b._id, guestRemindedAt: null, status: { $in: ['not_started', 'changes_requested'] } },
            { $set: { guestRemindedAt: now }, $setOnInsert: { listing: b.listing, guest: b.user, host: listing.owner, status: 'not_started' } },
            { upsert: true, new: true },
        ).catch((err) => (err?.code === 11000 ? null : Promise.reject(err)));
        if (!claimed) continue;
        const full = await Booking.findById(b._id).populate('listing', 'title city area location').populate('user', 'name email');
        if (!full?.user?.email) continue;
        await enqueueEmail({ to: full.user.email, ...checkinReminderGuestEmail({ guest: full.user, listing: full.listing, booking: full }), kind: 'checkin-reminder', dedupeKey: `checkin-reminder:${b._id}` });
        sent++;
    }

    const waiting = await CheckIn.find({ status: 'submitted', hostRemindedAt: null }).select('booking').limit(200).lean();
    for (const c of waiting) {
        const b = await Booking.findById(c.booking).populate({ path: 'listing', select: 'title owner', populate: { path: 'owner', select: 'name email' } }).populate('user', 'name');
        if (!b || b.status !== 'confirmed' || new Date(b.startDate).getTime() - 24 * HOUR > now.getTime() || new Date(b.endDate) < now) continue;
        const claimed = await CheckIn.findOneAndUpdate({ _id: c._id, hostRemindedAt: null, status: 'submitted' }, { $set: { hostRemindedAt: now } });
        if (!claimed || !b.listing?.owner?.email) continue;
        await enqueueEmail({ to: b.listing.owner.email, ...checkinReminderHostEmail({ host: b.listing.owner, guest: b.user, listing: b.listing, booking: b }), kind: 'checkin-host-reminder', dedupeKey: `checkin-host-reminder:${b._id}` });
        sent++;
    }
    if (sent) logger.info('checkin.reminders', { sent });
    return sent;
}
