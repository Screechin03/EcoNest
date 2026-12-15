#!/usr/bin/env node
/**
 * Post-build: serve the app itself as 404.html.
 *
 * A static host answers /booking/123 with 404.html unless it has a rewrite rule.
 * With the app in that file, links from emails and refreshed pages open the right
 * page instead of the home page. The HTTP status is still 404, so search engines
 * won't index deep pages until the host also rewrites /* to /index.html
 * (Render: Static Site > Redirects/Rewrites > Rewrite, see README.md).
 */
import { copyFile } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
await copyFile(new URL('index.html', dist), new URL('404.html', dist));
console.log('spa-fallback: dist/404.html serves the app');
