import crypto from 'node:crypto';
import OtpCode from '../../models/otpModel.js';

export const OTP_TTL_MIN = 10;
export const RESEND_COOLDOWN_SEC = 60;
export const MAX_ATTEMPTS = 5;
export const MAX_SENDS_PER_WINDOW = 5;

const secret = () => process.env.OTP_SECRET || process.env.JWT_SECRET || 'dev-otp-secret';

export const normalizeEmail = (e = '') => String(e).trim().toLowerCase();
export const generateCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
export const hashCode = (email, code) => crypto.createHmac('sha256', secret()).update(`${normalizeEmail(email)}:${code}`).digest('hex');

export function codesMatch(email, code, storedHash) {
    if (!/^\d{6}$/.test(String(code || ''))) return false;
    const a = Buffer.from(hashCode(email, code), 'hex');
    const b = Buffer.from(String(storedHash), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Issue (or re-issue) a code. Returns { code } to email, or { retryAfterSec }
 * when the per-email cooldown or the send cap applies.
 */
export async function issueCode(rawEmail, now = new Date()) {
    const email = normalizeEmail(rawEmail);
    const existing = await OtpCode.findOne({ email });
    if (existing && existing.expiresAt > now) {
        const since = (now - existing.lastSentAt) / 1000;
        if (since < RESEND_COOLDOWN_SEC) return { retryAfterSec: Math.ceil(RESEND_COOLDOWN_SEC - since) };
        if (existing.sendCount >= MAX_SENDS_PER_WINDOW) return { retryAfterSec: Math.ceil((existing.expiresAt - now) / 1000) };
    }
    const code = generateCode();
    const fresh = !existing || existing.expiresAt <= now;
    await OtpCode.updateOne(
        { email },
        {
            $set: { codeHash: hashCode(email, code), attempts: 0, lastSentAt: now, expiresAt: new Date(now.getTime() + OTP_TTL_MIN * 60_000) },
            ...(fresh ? { $setOnInsert: {}, sendCount: 1 } : { $inc: { sendCount: 1 } }),
        },
        { upsert: true },
    );
    return { code, email };
}

/** Check a code. Consumes it on success; counts failures and locks after MAX_ATTEMPTS. */
export async function verifyCode(rawEmail, code, now = new Date()) {
    const email = normalizeEmail(rawEmail);
    const otp = await OtpCode.findOne({ email });
    if (!otp || otp.expiresAt <= now) return { ok: false, reason: 'expired' };
    if (otp.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'locked' };
    if (!codesMatch(email, code, otp.codeHash)) {
        const updated = await OtpCode.findOneAndUpdate({ _id: otp._id }, { $inc: { attempts: 1 } }, { new: true });
        return { ok: false, reason: updated.attempts >= MAX_ATTEMPTS ? 'locked' : 'invalid', attemptsLeft: Math.max(0, MAX_ATTEMPTS - updated.attempts) };
    }
    // Single use: delete only if it is still the code we checked (guards a concurrent resend)
    const consumed = await OtpCode.deleteOne({ _id: otp._id, codeHash: otp.codeHash });
    return consumed.deletedCount ? { ok: true, email } : { ok: false, reason: 'expired' };
}
