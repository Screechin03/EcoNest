import { enqueueEmail } from '../services/mail/outbox.js';
import { bookingConfirmedEmail, newBookingHostEmail } from '../services/mail/templates.js';

/**
 * Queue an email on the transactional outbox. Delivery (with retries and
 * backoff) happens in the mail worker, so callers never block on SMTP and a
 * mail outage can't fail a booking. Pass { dedupeKey } to make it idempotent.
 */
export const sendEmail = async (to, subject, text, html = null, { dedupeKey, kind } = {}) => {
    return enqueueEmail({ to, subject, text, html: html || undefined, dedupeKey, kind });
};

/** Booking emails, in the same branded layout as every other email (services/mail/templates.js escapes all values). */
export const emailTemplates = {
    bookingConfirmation: (booking, guest, host) => bookingConfirmedEmail({ guest, host, listing: booking.listing, booking }),
    newBookingHost: (booking, guest, host) => newBookingHostEmail({ host, guest, listing: booking.listing, booking }),
};
