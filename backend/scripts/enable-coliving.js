/**
 * Turn on co-living (book-a-room) for homes with 3+ bedrooms.
 *   node scripts/enable-coliving.js [--dry-run] [--min-beds 3]
 * Idempotent; leaves homes that already have co-living settings alone.
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') });
const { default: Listing } = await import('../models/listingModel.js');

const dry = process.argv.includes('--dry-run');
const mi = process.argv.indexOf('--min-beds');
const minBeds = mi > 0 ? Number(process.argv[mi + 1]) : 3;
await mongoose.connect(process.env.MONGODB_URI);
const homes = await Listing.find({ beds: { $gte: minBeds }, 'coLiving.enabled': { $ne: true } }).select('title beds price');
for (const h of homes) {
    const roomPrice = Math.ceil(h.price / h.beds / 50) * 50;
    console.log(`${dry ? '[dry-run] ' : ''}${h.title}: ${h.beds} rooms at ₹${roomPrice}/night each`);
    if (!dry) await Listing.updateOne({ _id: h._id }, { $set: { coLiving: { enabled: true, roomPrice, houseRules: ['Quiet hours after 10pm', 'Shared kitchen, clean as you go', 'No smoking indoors'] } } });
}
console.log(`${homes.length} home(s) ${dry ? 'would be' : ''} updated.`);
await mongoose.disconnect();
