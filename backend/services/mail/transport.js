import nodemailer from 'nodemailer';
import { logger } from '../../lib/logger.js';

/**
 * Picks a nodemailer transport from the environment, in priority order:
 *   1. SMTP_URL                       e.g. smtps://user:pass@smtp.resend.com:465
 *   2. SMTP_HOST (+ SMTP_PORT/USER/PASS/SECURE)
 *   3. EMAIL_USER + EMAIL_PASS        Gmail with an app password (the original setup)
 *   4. development only: an Ethereal test inbox (emails are captured, never delivered)
 *      or, offline, a JSON transport that just logs.
 * In production with nothing configured, mail stays queued and /api/health/mail says why.
 */
let cached = null;

export function mailFrom() {
    return process.env.MAIL_FROM || (process.env.EMAIL_USER ? `Boulevard <${process.env.EMAIL_USER}>` : 'Boulevard <no-reply@boulevard.local>');
}

async function build() {
    const env = process.env;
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
