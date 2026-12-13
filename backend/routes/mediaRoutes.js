import express from 'express';
import { apiCache } from '../lib/cache.js';
import { getIndex } from '../services/search/searchIndex.js';
import { logger } from '../lib/logger.js';

const router = express.Router();

/** Deterministic PRNG so everyone sees the same set on a given day. */
function seeded(seed) {
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const msUntilUtcMidnight = () => { const n = new Date(); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1) - n.getTime(); };

async function fromUnsplash(day) {
    const key = process.env.UNSPLASH_ACCESS_KEY;
    if (!key) return null;
    const q = encodeURIComponent(process.env.UNSPLASH_QUERY || 'sustainable home interior,eco cabin,green architecture');
    const res = await fetch(`https://api.unsplash.com/photos/random?count=6&orientation=portrait&content_filter=high&query=${q}`, {
        headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' },
        signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`Unsplash ${res.status}`);
    const photos = await res.json();
    const utm = '?utm_source=boulevard&utm_medium=referral';
    return photos.map((p) => ({
        url: `${p.urls.raw}&w=1200&q=75&fm=jpg&fit=crop`,
        alt: p.alt_description || 'Home photo',
        caption: p.location?.name || p.description?.slice(0, 60) || null,
        credit: { name: p.user?.name, href: `${p.user?.links?.html}${utm}`, source: 'Unsplash', sourceHref: `https://unsplash.com/${utm}` },
        day,
    }));
}

async function fromListings(day) {
    const index = await getIndex();
    const pool = index.listings.filter((l) => l.images?.[0]);
    const rand = seeded(day);
    const shuffled = pool.map((l) => [rand() + (l.rating || 0) / 50 + (l.ecoScore || 0) / 500, l]).sort((a, b) => b[0] - a[0]).map(([, l]) => l);
    return shuffled.slice(0, 6).map((l) => ({
        url: l.images[0], alt: l.title, caption: l.title, sub: [l.city, l.state].filter(Boolean).join(', '),
        href: `/listing/${l._id}`, rating: l.rating, ecoScore: l.ecoScore, day,
    }));
}

/**
 * Images for the sign-in / sign-up carousel. A new set every day (UTC):
 * Unsplash when UNSPLASH_ACCESS_KEY is set, otherwise real Boulevard stays.
 */
router.get('/auth-images', async (req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    try {
        const { value } = await apiCache.wrap(`media:auth:${day}`, async () => {
            let images = await fromUnsplash(day).catch((err) => { logger.warn('media.unsplash_failed', { error: err.message }); return null; });
            const source = images?.length ? 'unsplash' : 'listings';
            if (!images?.length) images = await fromListings(day);
            return { day, source, images };
        }, msUntilUtcMidnight());
        res.set('Cache-Control', 'public, max-age=3600');
        res.json(value);
    } catch (err) {
        res.json({ day, source: 'none', images: [] });
    }
});

export default router;
