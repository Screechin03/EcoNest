#!/usr/bin/env node
/**
 * Post-build: writes dist/sitemap.xml with one URL per listing, pulled from
 * the API's /api/seo/sitemap.xml. Never fails the build: if the API is asleep
 * or unreachable, the static public/sitemap.xml (already copied to dist) stays.
 */
import { writeFile } from 'node:fs/promises';

const api = (process.env.VITE_API_BASE_URL || 'https://econest-70qt.onrender.com/api').replace(/\/$/, '');
const out = new URL('../dist/sitemap.xml', import.meta.url);

try {
    const res = await fetch(`${api}/seo/sitemap.xml`, { signal: AbortSignal.timeout(45_000) });
    const xml = await res.text();
    if (!res.ok || !xml.includes('<urlset')) throw new Error(`HTTP ${res.status}`);
    await writeFile(out, xml);
    console.log(`sitemap: wrote ${(xml.match(/<url>/g) || []).length} URLs from ${api}`);
} catch (err) {
    console.warn(`sitemap: kept static fallback (${err.message})`);
}
