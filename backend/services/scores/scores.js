import PropertyScore from '../../models/propertyScoreModel.js';
import { logger } from '../../lib/logger.js';

/**
 * Fidelity Score access for the API.
 *
 * The full model (LAED, scorer/) runs as an offline batch job (a laptop with
 * Qwen, or a nightly GitHub Action) and materialises results into the
 * `propertyscores` collection. The API only reads that collection, so it needs
 * no Python, no model and no extra Render service, and it keeps working if the
 * scorer has never run: unscored homes get a clearly labelled provisional
 * score from their star ratings.
 */

const PUBLIC_FIELDS = '-_id -__v -evidenceHash -blurbQuality -levers -expectation.tau';

export async function loadScores() {
    try {
        const rows = await PropertyScore.find({}, 'listing score lower upper rankKey confidence trend rank cityRank cityCount pillars.stay.score pillars.utilities.score pillars.location.score pillars.value.score pillars.reliability.score').lean();
        return new Map(rows.map((r) => [String(r.listing), r]));
    } catch (err) {
        logger.warn('could not load fidelity scores', { error: err.message });
        return new Map();
    }
}

/**
 * Stand-in until the scorer has seen a home: Bayesian average of stars shrunk
 * hard toward a neutral 60, with a wide interval so it ranks conservatively.
 */
export function provisionalScore(rating, reviewCount = 0) {
    const n = reviewCount || 0;
    const m = 0.6, C = 6;
    const mean = rating ? (C * m + n * ((rating - 1) / 4)) / (C + n) : m;
    const sd = 0.25 / Math.sqrt(1 + n / 2);
    const score = Math.round(mean * 100);
    return { score, lower: Math.max(0, Math.round((mean - 1.28 * sd) * 100)), upper: Math.min(100, Math.round((mean + 1.28 * sd) * 100)), rankKey: (mean - 0.5 * sd) * 100, confidence: 0, provisional: true };
}

export function fidelityFor(doc, scores) {
    const s = scores?.get(String(doc._id));
    return s ? { ...s, provisional: false } : provisionalScore(doc.rating, doc.reviewCount);
}

/**
 * Rank by the lower credible bound (a home needs evidence to rank high), but
 * give one slot in every `every` to the least-known home with the highest
 * upper bound, so new hosts get seen and can earn reviews. Deterministic, so
 * pagination stays stable between requests.
 */
export function rankByFidelity(items, getFidelity, { every = 6, exploreBelow = 0.35 } = {}) {
    const scored = items.map((it) => ({ it, f: getFidelity(it) }));
    const main = [...scored].sort((a, b) => b.f.rankKey - a.f.rankKey);
    const explore = scored.filter((x) => (x.f.confidence ?? 0) < exploreBelow).sort((a, b) => (b.f.upper ?? 0) - (a.f.upper ?? 0));
    const out = [];
    const used = new Set();
    let mi = 0, ei = 0;
    while (out.length < scored.length) {
        const slotIsExplore = out.length % every === every - 3; // 4th of every 6
        let pick = null;
        if (slotIsExplore) {
            while (ei < explore.length && used.has(explore[ei])) ei++;
            if (ei < explore.length) { pick = explore[ei]; pick.explored = true; }
        }
        if (!pick) {
            while (used.has(main[mi])) mi++;
            pick = main[mi];
        }
        used.add(pick);
        out.push(pick);
    }
    return out.map(({ it, f, explored }) => ({ item: it, fidelity: f, explored: Boolean(explored) }));
}

export async function scoreForListing(listingId) {
    return PropertyScore.findOne({ listing: listingId }).select(PUBLIC_FIELDS).lean();
}

export async function hostScores(listingIds) {
    return PropertyScore.find({ listing: { $in: listingIds } }).select('-_id -__v -evidenceHash').lean();
}

/** Ask a running scorer service to re-score soon. Optional: the scorer also polls. */
export function nudgeScorer(listingId) {
    const url = process.env.SCORER_URL;
    if (!url) return;
    fetch(`${url.replace(/\/$/, '')}/nudge/${listingId}`, { method: 'POST', signal: AbortSignal.timeout(1500) }).catch(() => {});
}
