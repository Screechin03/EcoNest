import nodemailer from 'nodemailer';
import { logger } from '../../lib/logger.js';

/**
 * Picks a transport from the environment, in priority order:
 *   1. BREVO_API_KEY                  Brevo's HTTPS API (free plan; sender must be verified in Brevo)
 *   2. RESEND_API_KEY                 Resend's HTTPS API (sender must be on a domain verified in Resend)
 *   3. SMTP_URL                       e.g. smtps://user:pass@smtp.example.com:465
 *   4. SMTP_HOST (+ SMTP_PORT/USER/PASS/SECURE)
 *   5. EMAIL_USER + EMAIL_PASS        Gmail with an app password (the original setup)
 *   6. development only: an Ethereal test inbox (emails are captured, never delivered)
 *      or, offline, a JSON transport that just logs.
 * In production with nothing configured, mail stays queued and /api/health/mail says why.
 *
 * Render's free web services block outbound SMTP (ports 25, 465 and 587), so
 * options 3-5 only work locally or on a paid instance; use an HTTPS API there.
 */
let cached = null;

export function mailFrom() {
    return process.env.MAIL_FROM || (process.env.EMAIL_USER ? `Boulevard <${process.env.EMAIL_USER}>` : 'Boulevard <no-reply@boulevard.local>');
}

function parseAddress(addr) {
    const m = String(addr).match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
    return m ? { name: m[1]?.trim() || undefined, email: m[2].trim() } : { email: String(addr).trim() };
}

/** A minimal nodemailer-shaped transporter over an HTTPS email API. */
function httpTransport(send) {
    return {
        async sendMail(msg) {
            const res = await send(msg);
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.message || body.error?.message || body.name || JSON.stringify(body).slice(0, 200)}`);
            return { messageId: body.messageId || body.id };
        },
        async verify() { return true; },
        close() {},
    };
}

const toList = (to) => String(to).split(',').map((a) => parseAddress(a));

async function build() {
    const env = process.env;
    if (env.BREVO_API_KEY) {
        return {
            mode: 'brevo',
            transporter: httpTransport((m) => fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify({ sender: parseAddress(m.from), to: toList(m.to), subject: m.subject, htmlContent: m.html || undefined, textContent: m.text || undefined }),
                signal: AbortSignal.timeout(20_000),
            })),
        };
    }
    if (env.RESEND_API_KEY) {
        return {
            mode: 'resend',
            transporter: httpTransport((m) => fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
                body: JSON.stringify({ from: m.from, to: toList(m.to).map((a) => a.email), subject: m.subject, html: m.html || undefined, text: m.text || undefined }),
                signal: AbortSignal.timeout(20_000),
            })),
        };
    }
    const pool = { pool: true, maxConnections: 3, maxMessages: 50 };
    if (env.SMTP_URL) return { mode: 'smtp-url', transporter: nodemailer.createTransport(env.SMTP_URL, pool) };
    if (env.SMTP_HOST) {
        const port = Number(env.SMTP_PORT || 587);
        return {
            mode: 'smtp',
            transporter: nodemailer.createTransport({
                host: env.SMTP_HOST, port, secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
                auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined, ...pool,
            }),
        };
    }
    if (env.EMAIL_USER && env.EMAIL_PASS) {
        return { mode: 'gmail', transporter: nodemailer.createTransport({ service: 'gmail', auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS }, ...pool }) };
    }
    if (env.NODE_ENV === 'production') return { mode: 'unconfigured', transporter: null };
    if (env.MAIL_DEV_TRANSPORT !== 'json') {
        try {
            const acct = await nodemailer.createTestAccount();
            logger.info('mail.ethereal', { user: acct.user, web: 'https://ethereal.email/login' });
            return {
                mode: 'ethereal',
                transporter: nodemailer.createTransport({ host: acct.smtp.host, port: acct.smtp.port, secure: acct.smtp.secure, auth: { user: acct.user, pass: acct.pass } }),
            };
        } catch (err) {
            logger.warn('mail.ethereal_unavailable', { error: err.message });
        }
    }
    return { mode: 'json', transporter: nodemailer.createTransport({ jsonTransport: true }) };
}

export async function getTransport() {
    if (!cached) cached = build().catch((err) => { cached = null; throw err; });
    return cached;
}

export async function transportInfo() {
    const { mode } = await getTransport();
    return { mode, from: mailFrom() };
}

export { nodemailer };
