/**
 * Checks the mail setup end to end:  npm run mail:test -- you@example.com
 * 1. builds the transport from env and runs SMTP verify()
 * 2. sends one real test message directly (bypassing the outbox)
 */
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') });

const { getTransport, mailFrom, nodemailer } = await import('../services/mail/transport.js');
const to = process.argv[2];
const { mode, transporter } = await getTransport();
console.log(`Transport: ${mode}  From: ${mailFrom()}`);
if (!transporter) {
    console.error('No transport configured. Set BREVO_API_KEY, RESEND_API_KEY, SMTP_URL, SMTP_HOST or EMAIL_USER + EMAIL_PASS.');
    process.exit(1);
}
try {
    if (transporter.verify && !['json', 'brevo', 'resend'].includes(mode)) { await transporter.verify(); console.log('SMTP verify: OK'); }
} catch (err) {
    console.error('SMTP verify failed:', err.message);
    if (mode === 'gmail') console.error('Gmail needs 2-step verification and an App Password (not your normal password).');
    process.exit(1);
}
if (!to) { console.log('Pass an address to also send a test message.'); process.exit(0); }
const info = await transporter.sendMail({ from: mailFrom(), to, subject: 'Boulevard mail test', text: 'If you can read this, outgoing mail works.' });
console.log('Sent:', info.messageId);
const preview = nodemailer.getTestMessageUrl(info);
if (preview) console.log('Preview:', preview);
transporter.close?.();
