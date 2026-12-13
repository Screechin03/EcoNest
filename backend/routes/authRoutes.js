import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import userSchema from '../models/userMode.js';
import { issueCode, verifyCode, normalizeEmail, OTP_TTL_MIN, RESEND_COOLDOWN_SEC } from '../services/auth/otp.js';
import { otpEmail } from '../services/mail/templates.js';
import { enqueueEmail } from '../services/mail/outbox.js';
import { logger } from '../lib/logger.js';

const router = express.Router();


router.post('/register', async (req, res) => {
    const { name, email, password, role, phone, currentAddress } = req.body;
    try {
        // Check if user already exists
        const existingUser = await userSchema.findOne({ email });
        if (existingUser) {
            return res.status(400).json({
                error: 'User with this email already exists. Please log in instead.'
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new userSchema({ name, email, password: hashedPassword, role: role || 'viewer', phone, currentAddress });
        await user.save();

        // Create JWT
        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.status(201).json({
            token,
            user: { id: user._id, name: user.name, email: user.email, role: user.role }
        });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});
// Login
router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const user = await userSchema.findOne({ email });
        if (!user) return res.status(400).json({ error: 'Invalid credentials' });

        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(400).json({ error: 'Invalid credentials' });

        // Create JWT
        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            token,
            user: { id: user._id, name: user.name, email: user.email, role: user.role }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const findByEmail = (email) => userSchema.findOne({ email: new RegExp(`^${escapeRe(email)}$`, 'i') });
const issueJwt = (user) => jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });

/**
 * Passwordless sign-in, step 1: email a 6-digit code.
 * The response is the same whether or not an account exists (no user enumeration).
 */
router.post('/otp/request', async (req, res, next) => {
    try {
        const email = normalizeEmail(req.body?.email);
        if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });

        const result = await issueCode(email);
        if (result.retryAfterSec) {
            res.set('Retry-After', String(result.retryAfterSec));
            return res.status(429).json({ error: `Please wait ${result.retryAfterSec}s before asking for another code.`, retryAfterSec: result.retryAfterSec });
        }
        const mail = otpEmail({ code: result.code, minutes: OTP_TTL_MIN });
        await enqueueEmail({ to: email, ...mail, kind: 'otp' });
        logger.info('auth.otp_sent', { requestId: req.id });
        res.json({ ok: true, expiresInSec: OTP_TTL_MIN * 60, resendInSec: RESEND_COOLDOWN_SEC });
    } catch (err) {
        next(err);
    }
});

/**
 * Step 2: check the code and sign in. New emails get an account on the spot
 * (passwordless sign-up), with the email marked verified.
 */
router.post('/otp/verify', async (req, res, next) => {
    try {
        const email = normalizeEmail(req.body?.email);
        const code = String(req.body?.code || '').trim();
        if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code from your email.' });

        const check = await verifyCode(email, code);
        if (!check.ok) {
            const messages = {
                expired: 'That code has expired. Ask for a new one.',
                locked: 'Too many wrong attempts. Ask for a new code.',
                invalid: `That code isn't right. ${check.attemptsLeft} attempt${check.attemptsLeft === 1 ? '' : 's'} left.`,
            };
            return res.status(check.reason === 'locked' ? 429 : 400).json({ error: messages[check.reason], reason: check.reason });
        }

        let user = await findByEmail(email);
        let isNew = false;
        if (!user) {
            const role = req.body?.role === 'seller' ? 'seller' : 'viewer';
            const name = String(req.body?.name || '').trim().slice(0, 80) || email.split('@')[0];
            // No password chosen: store an unusable random hash; the user signs in by code.
            const password = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
            user = await userSchema.create({ name, email, password, role, emailVerified: true });
            isNew = true;
        } else if (!user.emailVerified) {
            user.emailVerified = true;
            await user.save();
        }
        res.json({ token: issueJwt(user), isNew, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
    } catch (err) {
        next(err);
    }
});

export default router;