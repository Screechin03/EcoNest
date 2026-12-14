import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';

/**
 * Private storage for identity documents.
 *
 * Cloudinary in "authenticated" mode: no public URL exists for these files.
 * The API fetches a signed, watermarked rendition server-side and streams it
 * to the guest or host after checking who they are, so no link to an ID ever
 * reaches a browser. Without Cloudinary credentials it uses a local folder in
 * development, and refuses uploads in production.
 */
const LOCAL_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.private-uploads');
const FOLDER = 'EcoNest/checkin';

const hasCloudinary = () => Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
export const storageMode = () => (hasCloudinary() ? 'cloudinary' : process.env.NODE_ENV === 'production' ? 'off' : 'local');

let configured = false;
function cld() {
    if (!configured) {
        cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
        configured = true;
    }
    return cloudinary;
}

/** What a file really is, from its first bytes (the name and declared type are the client's word). */
export function sniff(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
    if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
    if (/^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(buf.subarray(4, 12).toString('latin1'))) return 'image/heic';
    return null;
}

export async function putFile(buffer) {
    const mode = storageMode();
    if (mode === 'off') throw Object.assign(new Error('ID upload is not set up on this server yet.'), { status: 503 });
    if (mode === 'local') {
        const name = `${crypto.randomUUID()}`;
        await fs.mkdir(LOCAL_DIR, { recursive: true });
        await fs.writeFile(path.join(LOCAL_DIR, name), buffer, { mode: 0o600 });
        return `local:${name}`;
    }
    const res = await new Promise((resolve, reject) => {
        cld().uploader.upload_stream({ type: 'authenticated', folder: FOLDER, resource_type: 'image', overwrite: false, unique_filename: true }, (err, r) => (err ? reject(err) : resolve(r))).end(buffer);
    });
    return `cld:${res.public_id}`;
}

/**
 * The file as the viewer may see it. On Cloudinary: a JPEG of the first page,
 * at most 1600 px, metadata (and so location) stripped, with the booking
 * reference written across it, so a leaked screenshot can be traced.
 */
export async function readFile(key, { watermark = '' } = {}) {
    if (key.startsWith('local:')) {
        const name = key.slice(6);
        if (!/^[a-f0-9-]{36}$/.test(name)) throw new Error('bad key');
        const buffer = await fs.readFile(path.join(LOCAL_DIR, name));
        return { buffer, contentType: sniff(buffer) || 'application/octet-stream' };
    }
    const publicId = key.slice(4);
    const url = cld().url(publicId, {
        type: 'authenticated', sign_url: true, secure: true, format: 'jpg', page: 1,
        transformation: [
            { width: 1600, height: 1600, crop: 'limit' },
            ...(watermark ? [{ overlay: { font_family: 'Arial', font_size: 44, font_weight: 'bold', text: watermark }, color: '#FFFFFF', opacity: 45, angle: -28, gravity: 'center' }] : []),
        ],
    });
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`storage ${res.status}`);
    return { buffer: Buffer.from(await res.arrayBuffer()), contentType: 'image/jpeg' };
}

export async function removeFile(key) {
    if (key.startsWith('local:')) {
        await fs.rm(path.join(LOCAL_DIR, key.slice(6)), { force: true });
        return;
    }
    await cld().uploader.destroy(key.slice(4), { type: 'authenticated', resource_type: 'image', invalidate: true });
}
