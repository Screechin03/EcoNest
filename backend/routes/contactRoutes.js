import express from 'express';
import { sendEmail } from '../utils/email.js';
import Contact from '../models/contactModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { rateLimit } from '../lib/rateLimiter.js';

const router = express.Router();

/**
 * @route   POST /api/contact/submit
 * @desc    Submit contact form
 * @access  Public
 */
const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LIMITS = { name: 100, email: 200, subject: 150, message: 4000 };
// A contact form mails whatever address is typed in, so it is easy to abuse as a relay: keep it slow.
const submitLimit = rateLimit({ name: 'contact', capacity: 3, refillPerSec: 1 / 300 });

router.post('/submit', submitLimit, async (req, res, next) => {
    try {
        const fields = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, String(req.body?.[k] ?? '').trim()]));
        const { name, email, subject, message } = fields;
        if (!name || !email || !subject || !message) return res.status(400).json({ error: 'All fields are required' });
        const tooLong = Object.keys(LIMITS).find((k) => fields[k].length > LIMITS[k]);
        if (tooLong) return res.status(400).json({ error: `${tooLong[0].toUpperCase() + tooLong.slice(1)} is too long (max ${LIMITS[tooLong]} characters)` });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Please provide a valid email address' });

        const newContact = await Contact.create({ name, email, subject, message });

        // To the team: everything, escaped. Reply-to is the visitor.
        const adminHtml = `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#1C2321">
  <h2 style="font-family:Georgia,serif;font-weight:600">${esc(subject)}</h2>
  <p style="color:#4B5563">From ${esc(name)} &lt;${esc(email)}&gt;</p>
  <div style="white-space:pre-wrap;border-left:3px solid #1B3B2D;padding:4px 0 4px 14px">${esc(message)}</div>
  <p style="color:#6B7280;font-size:12px;margin-top:24px">Contact form submission ${esc(newContact._id)}</p>
</div>`;
        await sendEmail(process.env.ADMIN_EMAIL || process.env.EMAIL_USER || 'admin@boulevard.com', `Contact: ${subject.slice(0, 120)}`, `From ${name} <${email}>\n\n${message}`, adminHtml, { kind: 'contact-admin', dedupeKey: `contact:${newContact._id}:admin` });

        // To the visitor: a short acknowledgement that never repeats what was typed,
        // so the form can't be used to send our branded mail with someone else's words.
        await sendEmail(
            email,
            'We got your message',
            `Thanks for writing to Boulevard. We read every message and reply within two working days. Your reference is ${newContact._id}.`,
            `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#1C2321"><p>Thanks for writing to Boulevard. We read every message and reply within two working days.</p><p style="color:#6B7280">Reference: ${esc(newContact._id)}</p></div>`,
            { kind: 'contact-ack', dedupeKey: `contact:${newContact._id}:ack` },
        );

        res.status(200).json({ message: 'Your message has been sent successfully!', id: newContact._id });
    } catch (err) {
        next(err);
    }
});

/** Contact submissions hold visitors' names, emails and messages: only the ADMIN_EMAIL account may read them. */
const adminOnly = [authMiddleware, (req, res, next) => {
    const admin = (process.env.ADMIN_EMAIL || '').toLowerCase();
    if (!admin || req.user.email?.toLowerCase() !== admin) return res.status(403).json({ error: 'Not authorized' });
    next();
}];

/**
 * @route   GET /api/contact/admin
 * @desc    Get all contact form submissions (admin only)
 * @access  Private/Admin
 */
router.get('/admin', adminOnly, async (req, res, next) => {
    try {
        const contacts = await Contact.find({}).sort({ createdAt: -1 });
        res.status(200).json(contacts);
    } catch (err) {
        next(err);
    }
});

/**
 * @route   PUT /api/contact/admin/:id
 * @desc    Update contact submission status (admin only)
 * @access  Private/Admin
 */
router.put('/admin/:id', adminOnly, async (req, res, next) => {
    try {
        const { status, notes, isRead } = req.body;

        const contact = await Contact.findById(req.params.id);
        if (!contact) {
            return res.status(404).json({ error: 'Contact submission not found' });
        }

        if (status) contact.status = status;
        if (notes !== undefined) contact.notes = notes;
        if (isRead !== undefined) contact.isRead = isRead;

        await contact.save();

        res.status(200).json(contact);
    } catch (err) {
        next(err);
    }
});

export default router;
