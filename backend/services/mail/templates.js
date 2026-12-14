/** Small, branded, inline-styled templates (email clients ignore <style> blocks). */
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const site = () => process.env.FRONTEND_URL || 'https://boulevard-frontend.onrender.com';

function layout(title, body) {
    return `<!doctype html><html><body style="margin:0;background:#FBF9F4;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#1C2321">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px">
<tr><td style="padding:0 4px 16px;font-family:Georgia,serif;font-size:22px;color:#1C2321">Boulevard<span style="color:#C96A3B">.</span></td></tr>
<tr><td style="background:#fff;border:1px solid #EAE2D0;border-radius:16px;padding:30px 28px">
<h1 style="margin:0 0 14px;font-family:Georgia,serif;font-weight:500;font-size:26px;line-height:1.2;color:#1C2321">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:16px 4px;color:#8A8F8C;font-size:12px;line-height:1.5">Boulevard · stays ranked by how reliably they deliver what they promise · <a href="${site()}" style="color:#2F6E4D">${site().replace(/^https?:\/\//, '')}</a></td></tr>
</table></td></tr></table></body></html>`;
}

export function otpEmail({ code, minutes = 10 }) {
    const spaced = code.split('').join(' ');
    return {
        subject: `${code} is your Boulevard sign-in code`,
        text: `Your Boulevard sign-in code is ${code}. It expires in ${minutes} minutes. If you didn't ask for it, ignore this email.`,
        html: layout('Your sign-in code', `
<p style="margin:0 0 20px;color:#4B5563">Enter this code to sign in. It expires in ${minutes} minutes.</p>
<div style="font-size:34px;letter-spacing:6px;font-weight:700;background:#F2F8F4;border:1px solid #C3DFCE;border-radius:14px;padding:18px;text-align:center;color:#1B3B2D">${esc(spaced)}</div>
<p style="margin:20px 0 0;color:#6B7280;font-size:13px">Didn't ask for this? You can ignore it, nobody can sign in without the code.</p>`),
    };
}

export function holdEmail({ name, listing, booking, checkoutUrl, minutes }) {
    const what = booking.type === 'room' ? `${booking.rooms} room${booking.rooms > 1 ? 's' : ''} (co-living)` : 'Entire home';
    return {
        subject: `Held for you: ${listing.title}, ${minutes} minutes to confirm`,
        text: `Hi ${name || 'there'}, Nest held ${listing.title} for ${day(booking.startDate)} to ${day(booking.endDate)} (${what}), total ${inr(booking.price)}. Finish payment within ${minutes} minutes: ${checkoutUrl}`,
        html: layout('Your stay is on hold', `
<p style="margin:0 0 16px;color:#4B5563">Hi ${esc(name || 'there')}, Nest found and held this stay for you. Nothing is charged until you pay.</p>
<table width="100%" style="border:1px solid #EAE2D0;border-radius:14px;padding:16px;font-size:14px">
<tr><td style="font-weight:600;font-size:16px;padding-bottom:6px" colspan="2">${esc(listing.title)}</td></tr>
<tr><td style="color:#6B7280">Where</td><td align="right">${esc(listing.city || listing.location)}</td></tr>
<tr><td style="color:#6B7280">Dates</td><td align="right">${day(booking.startDate)} → ${day(booking.endDate)}</td></tr>
<tr><td style="color:#6B7280">Booking</td><td align="right">${esc(what)}</td></tr>
<tr><td style="color:#6B7280;padding-top:8px">Total</td><td align="right" style="font-weight:700;padding-top:8px">${inr(booking.price)}</td></tr></table>
<p style="margin:22px 0"><a href="${esc(checkoutUrl)}" style="background:#1B3B2D;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">Review &amp; pay</a></p>
<p style="color:#6B7280;font-size:13px;margin:0">The hold is released automatically after ${minutes} minutes.</p>`),
    };
}

export function holdLostEmail({ name, listing, booking, amount }) {
    return {
        subject: `Refund started: ${listing.title} was no longer available`,
        text: `Hi ${name || 'there'}, your payment for ${listing.title} (${day(booking.startDate)} to ${day(booking.endDate)}) went through after the hold had expired, and the dates had been booked by someone else in the meantime. We have started a full refund of ${inr(amount)} to your original payment method; banks usually take 5-7 working days. Sorry about this. Find another stay: ${site()}/bookings`,
        html: layout('Your payment is being refunded', `
<p style="margin:0 0 16px;color:#4B5563">Hi ${esc(name || 'there')}, your payment for <strong>${esc(listing.title)}</strong> (${day(booking.startDate)} → ${day(booking.endDate)}) came through after the hold had expired, and someone else had booked those dates in the meantime.</p>
<p style="margin:0 0 16px;color:#4B5563">We have started a full refund of <strong>${inr(amount)}</strong> to your original payment method. Banks usually take 5–7 working days.</p>
<p style="margin:22px 0"><a href="${site()}/bookings" style="background:#1B3B2D;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">Find another stay</a></p>`),
    };
}

const range = (o) => `${day(o.start)} → ${day(o.end)}`;

export function radarHoldEmail({ name, listing, offer, minutes, checkoutUrl }) {
    return {
        subject: `Stay Radar: ${listing.title} opened up, held for you`,
        text: `Hi ${name || 'there'}, a stay you were waiting for opened up: ${listing.title}, ${range(offer)}, ${inr(offer.price)}. We've held it for you for ${minutes} minutes. Pay here: ${checkoutUrl}. If you don't, it goes to the next guest in line.`,
        html: layout('It opened up. It’s yours if you want it.', `
<p style="margin:0 0 16px;color:#4B5563">Hi ${esc(name || 'there')}, Stay Radar caught a cancellation on a stay you were waiting for and held it for you. Nothing is charged until you pay.</p>
<table width="100%" style="border:1px solid #EAE2D0;border-radius:14px;padding:16px;font-size:14px">
<tr><td style="font-weight:600;font-size:16px;padding-bottom:6px" colspan="2">${esc(listing.title)}</td></tr>
<tr><td style="color:#6B7280">Where</td><td align="right">${esc(listing.city || listing.location)}</td></tr>
<tr><td style="color:#6B7280">Dates</td><td align="right">${range(offer)}</td></tr>
<tr><td style="color:#6B7280;padding-top:8px">Total</td><td align="right" style="font-weight:700;padding-top:8px">${inr(offer.price)}</td></tr></table>
<p style="margin:22px 0"><a href="${esc(checkoutUrl)}" style="background:#1B3B2D;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">Review &amp; pay</a></p>
<p style="color:#6B7280;font-size:13px;margin:0">Held for ${minutes} minutes. After that it goes to the next guest in line.</p>`),
    };
}

export function radarNoticeEmail({ name, listing, offer, url }) {
    return {
        subject: `Stay Radar: ${listing.title} is available for your dates`,
        text: `Hi ${name || 'there'}, ${listing.title} is now available for ${range(offer)} at ${inr(offer.price)} a night. Book it before someone else does: ${url}`,
        html: layout('A stay you were watching is available', `
<p style="margin:0 0 16px;color:#4B5563">Hi ${esc(name || 'there')}, <b>${esc(listing.title)}</b> in ${esc(listing.city || '')} is now free for ${range(offer)}, at ${inr(offer.price)} a night. It isn’t held, so it’s first come, first served.</p>
<p style="margin:22px 0"><a href="${esc(url)}" style="background:#1B3B2D;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">See the stay</a></p>`),
    };
}

/* ---------- Booking lifecycle ---------- */

const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'there';
const nightsOf = (b) => Math.max(1, Math.round((new Date(b.endDate) - new Date(b.startDate)) / 86_400_000));
const whatOf = (b) => (b.type === 'room' ? `${b.rooms || 1} room${(b.rooms || 1) > 1 ? 's' : ''} in a shared home` : 'Entire home');
const placeOf = (l = {}) => [l.area, l.city].filter(Boolean).join(', ') || l.location || '';
const ref = (b) => String(b._id).slice(-8).toUpperCase();
const p = (html) => `<p style="margin:0 0 16px;color:#4B5563;line-height:1.55">${html}</p>`;
const button = (href, label) => `<p style="margin:24px 0 4px"><a href="${esc(href)}" style="background:#1B3B2D;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;display:inline-block">${esc(label)}</a></p>`;
const note = (html) => `<p style="margin:18px 0 0;color:#6B7280;font-size:13px;line-height:1.5">${html}</p>`;

/** A quiet summary card: title row, then label/value rows; values are escaped here. */
function card(title, rows, total) {
    const r = rows.filter(Boolean).map(([k, v]) => `<tr><td style="color:#6B7280;padding:5px 0">${esc(k)}</td><td align="right" style="padding:5px 0">${esc(v)}</td></tr>`).join('');
    const t = total ? `<tr><td style="padding-top:12px;border-top:1px solid #EAE2D0;color:#1C2321;font-weight:600">${esc(total[0])}</td><td align="right" style="padding-top:12px;border-top:1px solid #EAE2D0;font-weight:700">${esc(total[1])}</td></tr>` : '';
    return `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #EAE2D0;border-radius:14px;padding:16px 18px;font-size:14px;margin:4px 0 8px">
<tr><td colspan="2" style="font-family:Georgia,serif;font-size:17px;padding-bottom:8px">${esc(title)}</td></tr>${r}${t}</table>`;
}

const stayRows = (b, l) => [
    ['Where', placeOf(l)],
    ['Check-in', `${day(b.startDate)}, after 2 pm`],
    ['Checkout', `${day(b.endDate)}, by 11 am`],
    ['Stay', `${nightsOf(b)} night${nightsOf(b) > 1 ? 's' : ''} · ${whatOf(b)}`],
    ['Booking ref', ref(b)],
];

export function bookingConfirmedEmail({ guest = {}, host = {}, listing, booking }) {
    return {
        subject: `Booked: ${listing.title}, ${day(booking.startDate)}`,
        text: [
            `Hi ${first(guest.name)}, you're booked.`,
            '', `${listing.title}`, `${placeOf(listing)}`,
            `Check-in: ${day(booking.startDate)}, after 2 pm`, `Checkout: ${day(booking.endDate)}, by 11 am`,
            `Stay: ${nightsOf(booking)} nights, ${whatOf(booking)}`, `Paid: ${inr(booking.price)}`, `Booking ref: ${ref(booking)}`,
            host.name ? `Your host: ${host.name}${host.email ? ` (${host.email})` : ''}` : '',
            '', `Skip the front desk: add each adult's government ID before you arrive: ${site()}/booking/${booking._id}/check-in`, `Trip details: ${site()}/booking/${booking._id}`,
            `Plans changed? Cancel from Trips for a full refund: ${site()}/my-bookings`,
        ].filter((x) => x !== '').join('\n'),
        html: layout("You're booked", `
${p(`Hi ${esc(first(guest.name))}, your stay is confirmed and paid. Here is everything you need for the day you arrive.`)}
${card(listing.title, stayRows(booking, listing), ['Paid', inr(booking.price)])}
${host.name ? p(`Your host is <strong>${esc(host.name)}</strong>${host.email ? `, at <a href="mailto:${esc(host.email)}" style="color:#2F6E4D">${esc(host.email)}</a>` : ''}. Bring a government ID for check-in.`) : ''}
${p(`<strong>Skip the front desk:</strong> add each adult’s government ID now and your host can clear you before you arrive. It takes two minutes.`)}
${button(`${site()}/booking/${booking._id}/check-in`, 'Start pre check-in')}
<p style="margin:10px 0 0"><a href="${site()}/booking/${booking._id}" style="color:#2F6E4D;font-size:14px">Trip details</a></p>
${note(`Plans changed? Cancel from <a href="${site()}/my-bookings" style="color:#2F6E4D">Trips</a> and the full amount goes back to your original payment method.`)}`),
    };
}

export function newBookingHostEmail({ host = {}, guest = {}, listing, booking }) {
    return {
        subject: `New booking: ${listing.title}, ${day(booking.startDate)}`,
        text: [
            `Hi ${first(host.name)}, ${guest.name || 'A guest'} booked ${listing.title}.`,
            `Check-in: ${day(booking.startDate)}`, `Checkout: ${day(booking.endDate)}`,
            `Stay: ${nightsOf(booking)} nights, ${whatOf(booking)}`, `Paid: ${inr(booking.price)}`,
            guest.email ? `Guest email: ${guest.email}` : '', `Booking ref: ${ref(booking)}`,
            '', `Your bookings: ${site()}/owner-bookings`,
        ].filter(Boolean).join('\n'),
        html: layout('New booking', `
${p(`Hi ${esc(first(host.name))}, <strong>${esc(guest.name || 'a guest')}</strong> booked your home and has paid in full.`)}
${card(listing.title, [['Guest', guest.name || ''], guest.email && ['Guest email', guest.email], ...stayRows(booking, listing).slice(1)], ['Paid', inr(booking.price)])}
${button(`${site()}/owner-bookings`, 'See your bookings')}
${note('Cancelling a confirmed stay refunds the guest in full and lowers your home’s reliability score, so please only do it if you must.')}`),
    };
}

const refundLine = (refund) => (refund
    ? `A full refund of <strong>${inr(refund.amount)}</strong> ${refund.status === 'done' ? 'has been sent' : 'is being sent'} to your original payment method. Banks usually take 3–5 working days.`
    : '');

export function cancelledByGuestEmail({ guest = {}, listing, booking, refund }) {
    return {
        subject: `Cancelled: ${listing.title}, ${day(booking.startDate)}`,
        text: `Hi ${first(guest.name)}, your stay at ${listing.title} (${day(booking.startDate)} to ${day(booking.endDate)}, ref ${ref(booking)}) is cancelled.${refund ? ` A full refund of ${inr(refund.amount)} is on its way to your original payment method; banks usually take 3-5 working days.` : ''} Find another stay: ${site()}/bookings`,
        html: layout('Your stay is cancelled', `
${p(`Hi ${esc(first(guest.name))}, as you asked, this stay is cancelled and the dates are free for other guests.`)}
${card(listing.title, [['Dates', `${day(booking.startDate)} → ${day(booking.endDate)}`], ['Booking ref', ref(booking)]], refund && ['Refund', inr(refund.amount)])}
${refund ? p(refundLine(refund)) : ''}
${button(`${site()}/bookings`, 'Find another stay')}`),
    };
}

export function guestCancelledHostEmail({ host = {}, guest = {}, listing, booking }) {
    return {
        subject: `Guest cancelled: ${listing.title}, ${day(booking.startDate)}`,
        text: `Hi ${first(host.name)}, ${guest.name || 'your guest'} cancelled their stay at ${listing.title} (${day(booking.startDate)} to ${day(booking.endDate)}, ref ${ref(booking)}). The dates are open for booking again.`,
        html: layout('A guest cancelled', `
${p(`Hi ${esc(first(host.name))}, <strong>${esc(guest.name || 'your guest')}</strong> cancelled this stay. The dates are open again, and guests on the waitlist are offered them first.`)}
${card(listing.title, [['Dates', `${day(booking.startDate)} → ${day(booking.endDate)}`], ['Booking ref', ref(booking)]])}
${button(`${site()}/owner-bookings`, 'See your bookings')}`),
    };
}

export function cancelledByHostEmail({ guest = {}, listing, booking, refund, wasConfirmed }) {
    return {
        subject: `Your host cancelled: ${listing.title}, ${day(booking.startDate)}`,
        text: `Hi ${first(guest.name)}, the host of ${listing.title} cancelled your ${wasConfirmed ? 'stay' : 'hold'} for ${day(booking.startDate)} to ${day(booking.endDate)} (ref ${ref(booking)}). Sorry about this.${refund ? ` A full refund of ${inr(refund.amount)} is on its way to your original payment method; banks usually take 3-5 working days.` : ' Nothing was charged.'} Find another stay: ${site()}/bookings?city=${encodeURIComponent(listing.city || '')}`,
        html: layout('Your host cancelled', `
${p(`Hi ${esc(first(guest.name))}, the host of <strong>${esc(listing.title)}</strong> cancelled your ${wasConfirmed ? 'stay' : 'hold'}. We're sorry, this is not how a booking should go.`)}
${card(listing.title, [['Dates', `${day(booking.startDate)} → ${day(booking.endDate)}`], ['Booking ref', ref(booking)]], refund && ['Refund', inr(refund.amount)])}
${p(refund ? refundLine(refund) : 'Nothing was charged.')}
${button(`${site()}/bookings?city=${encodeURIComponent(listing.city || '')}`, `Other stays in ${listing.city || 'the city'}`)}
${note('Host cancellations count against a home’s Fidelity score, so other guests see it too.')}`),
    };
}

/** Sent once, the day a guest checks out: one tap on a star opens the review page with it filled in. */
export function reviewRequestEmail({ guest = {}, listing, booking }) {
    const url = (stars) => `${site()}/review/${booking._id}${stars ? `?stars=${stars}` : ''}`;
    const star = (n) => `<td style="padding:0 3px"><a href="${esc(url(n))}" title="${n} of 5" style="display:block;width:46px;height:46px;line-height:46px;text-align:center;border:1px solid #EAE2D0;border-radius:12px;color:#1B3B2D;font-size:15px;font-weight:600;text-decoration:none">${n}<span style="color:#C96A3B">★</span></a></td>`;
    return {
        subject: `How was ${listing.title}?`,
        text: [
            `Hi ${first(guest.name)}, we hope the stay at ${listing.title} was a good one.`,
            '', 'Two minutes from you tells the next guest what the listing can\'t: was it as described, did the wifi and water work, would you go back?',
            'Your public review shows on the listing. The private part goes only to Boulevard and shapes the home\'s Fidelity score.',
            '', `Rate your stay: ${url()}`, '', `Stay: ${day(booking.startDate)} to ${day(booking.endDate)} · ref ${ref(booking)}`,
        ].join('\n'),
        html: layout(`How was ${listing.title}?`, `
${p(`Hi ${esc(first(guest.name))}, we hope ${esc(placeOf(listing) || 'the trip')} treated you well. Two minutes from you tells the next guest what photos can’t: was it as described, did the wifi and water work, would you go back?`)}
<p style="margin:22px 0 10px;color:#1C2321;font-weight:600">Tap a rating to start</p>
<table cellpadding="0" cellspacing="0" style="margin:0 0 6px"><tr>${[1, 2, 3, 4, 5].map(star).join('')}</tr></table>
<p style="margin:0 0 18px;color:#8A8F8C;font-size:12px">1 = poor · 5 = wonderful</p>
${card(listing.title, [['Stayed', `${day(booking.startDate)} → ${day(booking.endDate)}`], ['Booking ref', ref(booking)]])}
${button(url(), 'Write your review')}
${note('Your public review appears on the listing with your first name. Anything you mark private is seen only by Boulevard: it never reaches the host, and it counts toward the home’s Fidelity score.')}`),
    };
}

/* Pre check-in */
const checkinUrl = (b) => `${site()}/booking/${b._id}/check-in`;
const reviewIdsUrl = (b) => `${site()}/hosting/check-in/${b._id}`;
const stayLine = (b) => `${day(b.startDate)} → ${day(b.endDate)}`;

export function checkinReminderGuestEmail({ guest = {}, listing, booking }) {
    return {
        subject: `Pre check-in for ${listing.title}: 2 minutes`,
        text: `Hi ${first(guest.name)}, your stay at ${listing.title} starts ${day(booking.startDate)}. Add a photo of each adult's government ID now so your host can clear you before you arrive and you can walk straight in: ${checkinUrl(booking)}`,
        html: layout('Skip the front desk', `
${p(`Hi ${esc(first(guest.name))}, your stay at <strong>${esc(listing.title)}</strong> starts ${esc(day(booking.startDate))}. Add a photo of each adult’s government ID now, and your host can clear you before you arrive.`)}
${card(listing.title, [['Stay', stayLine(booking)], ['Booking ref', ref(booking)]])}
${button(checkinUrl(booking), 'Start pre check-in')}
${note('IDs are seen only by your host, with your booking reference written across them, and are deleted 30 days after checkout. For Aadhaar, upload the masked version from the UIDAI website.')}`),
    };
}

export function checkinSubmittedHostEmail({ host = {}, guest = {}, listing, booking, adults, resubmitted }) {
    const who = `${first(guest.name)}${adults > 1 ? ` and ${adults - 1} other${adults > 2 ? 's' : ''}` : ''}`;
    return {
        subject: `${resubmitted ? 'New IDs' : 'IDs'} to review: ${first(guest.name)}, ${day(booking.startDate)}`,
        text: `Hi ${first(host.name)}, ${who} sent ${resubmitted ? 'updated ' : ''}government IDs for ${listing.title} (${stayLine(booking)}). Review them before they arrive: ${reviewIdsUrl(booking)}`,
        html: layout(resubmitted ? 'Updated IDs to review' : 'IDs ready to review', `
${p(`Hi ${esc(first(host.name))}, ${esc(who)} sent ${resubmitted ? 'updated ' : ''}government IDs for their stay. Check that the names match and the photos are clear, then approve so they can check in without waiting for you.`)}
${card(listing.title, [['Guest', guest.name || 'Guest'], ['Adults', String(adults || 1)], ['Stay', stayLine(booking)], ['Booking ref', ref(booking)]])}
${button(reviewIdsUrl(booking), 'Review IDs')}
${note('For guests from outside India, remember to submit Form C to the FRRO within 24 hours of arrival.')}`),
    };
}

export function checkinReminderHostEmail({ host = {}, guest = {}, listing, booking }) {
    return {
        subject: `${first(guest.name)} arrives ${day(booking.startDate)}: IDs waiting`,
        text: `Hi ${first(host.name)}, ${first(guest.name)}'s IDs for ${listing.title} are still waiting for your review, and they arrive ${day(booking.startDate)}: ${reviewIdsUrl(booking)}`,
        html: layout('IDs still waiting', `
${p(`Hi ${esc(first(host.name))}, ${esc(first(guest.name))} arrives at <strong>${esc(listing.title)}</strong> on ${esc(day(booking.startDate))} and their IDs are still waiting for you. If they aren’t approved, ${esc(first(guest.name))} checks in the usual way, in person.`)}
${button(reviewIdsUrl(booking), 'Review IDs')}`),
    };
}

export function checkinApprovedEmail({ guest = {}, listing, booking, selfCheckIn }) {
    return {
        subject: `You're cleared for check-in: ${listing.title}`,
        text: `Hi ${first(guest.name)}, your host approved your IDs for ${listing.title}. ${selfCheckIn ? `Arrival instructions appear on your trip page from the morning of ${day(booking.startDate)}.` : 'Your host will meet you or share arrival details.'} ${site()}/booking/${booking._id}`,
        html: layout('You’re cleared for check-in', `
${p(`Hi ${esc(first(guest.name))}, your host approved your IDs for <strong>${esc(listing.title)}</strong>. ${selfCheckIn ? `Your arrival instructions (how to get in, wifi and the rest) appear on your trip page from the morning of ${esc(day(booking.startDate))}.` : 'Your host will meet you or share arrival details.'}`)}
${card(listing.title, [['Check-in', `${day(booking.startDate)}, after 2 pm`], ['Booking ref', ref(booking)]])}
${button(`${site()}/booking/${booking._id}`, 'Trip details')}`),
    };
}

export function checkinChangesEmail({ guest = {}, listing, booking, note: why }) {
    return {
        subject: `Your host needs a new ID photo: ${listing.title}`,
        text: `Hi ${first(guest.name)}, your host for ${listing.title} asked for a new ID photo${why ? `: "${why}"` : '.'} Update it here: ${checkinUrl(booking)}`,
        html: layout('One more photo, please', `
${p(`Hi ${esc(first(guest.name))}, your host for <strong>${esc(listing.title)}</strong> asked for a new ID photo before you arrive.`)}
${why ? `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid #C96A3B;background:#FBF9F4;color:#1C2321">${esc(why)}</blockquote>` : ''}
${button(checkinUrl(booking), 'Update your IDs')}
${note('Photos you don’t replace are kept, so you only need to send the one that was unclear.')}`),
    };
}
