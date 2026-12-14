import crypto from 'node:crypto';

/**
 * Authenticated encryption (AES-256-GCM) for small secrets kept in the
 * database, such as a home's door code. The key comes from DATA_ENCRYPTION_KEY;
 * without it, from JWT_SECRET, so it works out of the box. Set
 * DATA_ENCRYPTION_KEY before rotating JWT_SECRET, or sealed values can't be read.
 */
const key = () => crypto.createHash('sha256').update(`boulevard:seal:${process.env.DATA_ENCRYPTION_KEY || process.env.JWT_SECRET || 'dev-only'}`).digest();

export function seal(text) {
    if (text == null || text === '') return '';
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${body.toString('base64url')}`;
}

/** @returns {string|null} null when the value can't be opened (wrong key or tampered) */
export function unseal(sealed) {
    if (!sealed) return '';
    const [v, iv, tag, body] = String(sealed).split('.');
    if (v !== 'v1' || !iv || !tag || body == null) return null;
    try {
        const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
        d.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
    } catch {
        return null;
    }
}
