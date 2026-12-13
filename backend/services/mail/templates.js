/** Small, branded, inline-styled templates (email clients ignore <style> blocks). */
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const site = () => process.env.FRONTEND_URL || 'https://boulevard-frontend.onrender.com';

function layout(title, body) {
    return `<!doctype html><html><body style="margin:0;background:#FBF9F4;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1C2321">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:20px;overflow:hidden;border:1px solid #EAE2D0">
<tr><td style="background:#1B3B2D;padding:22px 28px;color:#fff;font-family:Georgia,serif;font-size:20px">Boulevard</td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 12px;font-family:Georgia,serif;font-weight:600;font-size:24px">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:18px 28px;background:#F5F1E7;color:#6B7280;font-size:12px">Stays that are kind to the places you visit · <a href="${site()}" style="color:#2F6E4D">boulevard</a></td></tr>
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
