import mongoose from 'mongoose';
import Listing from '../../models/listingModel.js';
import Review from '../../models/reviewModel.js';
import { BM25Index } from './bm25.js';
import { computeEcoScore } from '../insights.js';
import { logger } from '../../lib/logger.js';
import { loadScores, fidelityFor } from '../scores/scores.js';

/**
 * In-memory search index over listings + their guest reviews.
 *
 * Lifecycle (the "materialised view" pattern):
 *   - built lazily on first use, from one listings query + one review aggregation
 *   - rebuilt in the background when older than REFRESH_MS (stale-while-revalidate:
 *     callers keep getting the old index instantly while the new one builds)
 *   - marked dirty by write paths (listing/review create/update/delete) so the
 *     next read triggers a refresh
 *   - concurrent builds are coalesced into one
 *
 * At this catalogue size (hundreds of listings) a full rebuild takes
 * milliseconds. Past ~100k documents this would move to Atlas Search or a
 * vector store, behind the same `getIndex()` interface.
 */
const REFRESH_MS = 10 * 60_000;

let current = null;      // { bm25, listings, byId, cities, builtAt, buildMs }
let building = null;     // Promise while a build is running
let dirty = false;

async function build() {
    const t0 = Date.now();
    const [listings, reviewAgg, scores] = await Promise.all([
        Listing.find({}, 'title description price location city state area landmark tags beds baths area_size images isPopular owner createdAt coLiving').lean(),
        Review.aggregate([
            { $sort: { helpfulCount: -1, createdAt: -1 } },
            {
                $group: {
                    _id: '$listingId',
                    avgRating: { $avg: '$rating' },
                    count: { $sum: 1 },
                    comments: { $push: '$comment' },
                    avg_energyEfficiency: { $avg: { $cond: [{ $gt: ['$sustainability.energyEfficiency', 0] }, '$sustainability.energyEfficiency', null] } },
                    avg_waterConservation: { $avg: { $cond: [{ $gt: ['$sustainability.waterConservation', 0] }, '$sustainability.waterConservation', null] } },
                    avg_wasteManagement: { $avg: { $cond: [{ $gt: ['$sustainability.wasteManagement', 0] }, '$sustainability.wasteManagement', null] } },
                    avg_carbonFootprint: { $avg: { $cond: [{ $gt: ['$sustainability.carbonFootprint', 0] }, '$sustainability.carbonFootprint', null] } },
                    sustainabilityCount: { $sum: { $cond: [{ $gt: ['$sustainability.energyEfficiency', 0] }, 1, 0] } },
                },
            },
            { $project: { avgRating: 1, count: 1, comments: { $slice: ['$comments', 25] }, avg_energyEfficiency: 1, avg_waterConservation: 1, avg_wasteManagement: 1, avg_carbonFootprint: 1, sustainabilityCount: 1 } },
        ]),
        loadScores(),
    ]);

    const aggById = new Map(reviewAgg.map((a) => [String(a._id), a]));
    const bm25 = new BM25Index();
    const byId = new Map();
    const cities = new Set();

    for (const l of listings) {
        const agg = aggById.get(String(l._id)) ?? {};
        const eco = computeEcoScore(agg, l);
        const doc = {
            ...l,
            _id: String(l._id),
            rating: agg.avgRating ? Math.round(agg.avgRating * 10) / 10 : null,
            reviewCount: agg.count ?? 0,
            ecoScore: eco.score,
            ecoFeatures: eco.features,
            reviewSnippets: (agg.comments ?? []).slice(0, 6),
        };
        doc.fidelity = fidelityFor(doc, scores);
        byId.set(doc._id, doc);
        if (l.city) cities.add(l.city);

        bm25.add(doc._id, [
            { text: l.title, weight: 3 },
            { text: (l.tags ?? []).join(' '), weight: 2.5 },
            { text: `${l.city ?? ''} ${l.state ?? ''} ${l.area ?? ''} ${l.landmark ?? ''}`, weight: 2 },
            { text: l.location, weight: 1 },
            { text: l.description, weight: 1 },
            { text: eco.features.join(' '), weight: 1.5 },
            // Reviews make retrieval reflect what guests actually experienced
            { text: (agg.comments ?? []).join(' '), weight: 0.6 },
        ]);
    }

    const buildMs = Date.now() - t0;
    logger.info('search index built', { listings: listings.length, terms: bm25.postings.size, buildMs });
    return { bm25, listings: [...byId.values()], byId, cities: [...cities], builtAt: Date.now(), buildMs };
}

function triggerBuild() {
    if (!building) {
        dirty = false;
        building = build()
            .then((idx) => (current = idx))
            .catch((err) => {
                logger.error('search index build failed', { error: err.message });
                throw err;
            })
            .finally(() => {
                building = null;
            });
    }
    return building;
}

// The Python scorer writes propertyscores out of band. Check its latest run id
// at most once a minute and rebuild when it changes, so new scores appear
// within a minute without the scorer having to call the API.
let scoresVersion = null;
let scoresCheckedAt = 0;
function checkScoresVersion() {
    if (Date.now() - scoresCheckedAt < 60_000) return;
    scoresCheckedAt = Date.now();
    mongoose.connection.db?.collection('scorerruns').find({}, { projection: { startedAt: 1 } }).sort({ startedAt: -1 }).limit(1).next()
        .then((run) => {
            const v = run ? String(run._id) : null;
            if (scoresVersion !== null && v !== scoresVersion) dirty = true;
            scoresVersion = v;
        })
        .catch(() => {});
}

export async function getIndex() {
    if (!current) return triggerBuild();
    checkScoresVersion();
    const stale = dirty || Date.now() - current.builtAt > REFRESH_MS;
    if (stale) triggerBuild().catch(() => {}); // serve stale, refresh in background
    return current;
}

export function markIndexDirty() {
    dirty = true;
}

export function searchIndexStats() {
    if (!current) return { built: false };
    return {
        built: true,
        documents: current.bm25.size,
        terms: current.bm25.postings.size,
        cities: current.cities.length,
        ageSec: Math.round((Date.now() - current.builtAt) / 1000),
        buildMs: current.buildMs,
        dirty,
    };
}
