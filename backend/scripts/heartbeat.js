#!/usr/bin/env node
/**
 * Standalone heartbeat: connects straight to MongoDB (no API, no Render),
 * performs a write + reads, and exits. Used by the monthly GitHub Action so
 * the Atlas cluster stays active even if the Render service is down.
 *
 *   MONGODB_URI=... node scripts/heartbeat.js [--source github-action] [--note "..."]
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { beat } from '../services/heartbeat.js';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, '..', '.env') });

const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : fallback;
};

const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
}

try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 20_000 });
    const report = await beat({ source: arg('source', 'script'), note: arg('note') });
    console.log(JSON.stringify(report, null, 2));
    await mongoose.disconnect();
} catch (err) {
    // A paused Atlas cluster typically fails here with a server selection timeout.
    console.error('Heartbeat failed:', err.message);
    console.error('If the Atlas cluster is paused, resume it in the Atlas UI first (Database > Resume).');
    process.exit(1);
}
