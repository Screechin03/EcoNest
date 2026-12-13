import express from 'express';
import Listing from '../models/listingModel.js';
import { isDbReady } from '../config/db.js';
import { apiCache } from '../lib/cache.js';

const router = express.Router();
const SITE_URL = (process.env.FRONTEND_URL || 'https://boulevard-frontend.onrender.com').replace(/\/$/, '');

const STATIC_PAGES = [
    { path: '/', changefreq: 'daily', priority: '1.0' },
    { path: '/concierge', changefreq: 'weekly', priority: '0.9' },
    { path: '/bookings', changefreq: 'daily', priority: '0.9' },
    { path: '/cities', changefreq: 'weekly', priority: '0.7' },
    { path: '/contact', changefreq: 'monthly', priority: '0.4' },
];

const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/**
 * GET /api/seo/sitemap.xml - every public page plus one URL per listing.
 * The frontend build pulls this into dist/sitemap.xml (scripts/generate-sitemap.mjs).
 */
router.get('/sitemap.xml', async (req, res, next) => {
    try {
        const { value: xml } = await apiCache.wrap('seo:sitemap', async () => {
            const listings = isDbReady() ? await Listing.find({}, '_id updatedAt').lean() : [];
            const urls = [
                ...STATIC_PAGES.map((p) => `<url><loc>${SITE_URL}${p.path}</loc><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`),
                ...listings.map((l) => `<url><loc>${SITE_URL}/listing/${esc(l._id)}</loc>${l.updatedAt ? `<lastmod>${new Date(l.updatedAt).toISOString().slice(0, 10)}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>0.8</priority></url>`),
            ];
            return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
        }, 60 * 60_000);
        res.type('application/xml').send(xml);
    } catch (err) {
        next(err);
    }
});

export default router;
