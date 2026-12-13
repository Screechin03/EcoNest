/**
 * Stay Insights: transparency signals that mainstream rental platforms don't
 * surface. Everything here is derived from real data on the platform and is
 * labelled as an estimate where it is one.
 *
 *  - Eco Score: guest-verified sustainability (from review sub-ratings)
 *  - Fair Price Index: where this price sits among comparable stays
 *  - Stay Footprint: estimated kg CO2e per night vs a conventional hotel room
 *  - Review Pulse: which aspects guests talk about and how they rate them
 */
import { tokenize } from './search/text.js';

const ECO_DIMENSIONS = ['energyEfficiency', 'waterConservation', 'wasteManagement', 'carbonFootprint'];

const ECO_FEATURE_KEYWORDS = {
    'Solar power': ['solar'],
    'Rainwater harvesting': ['rainwater', 'harvest'],
    Composting: ['compost'],
    'Organic garden': ['organic', 'garden', 'farm'],
    Recycling: ['recycl'],
    'EV charging': ['ev charging', 'electric vehicle', 'charging point'],
    'Natural ventilation': ['ventilat', 'breez', 'cross ventilation'],
    'Public transit nearby': ['metro', 'station', 'bus stop', 'transit'],
};

const rating1to5ToPct = (v) => Math.round(((v - 1) / 4) * 100);

export function computeEcoScore(agg = {}, listing = {}) {
    const dims = {};
    for (const d of ECO_DIMENSIONS) {
        const v = agg[`avg_${d}`];
        if (typeof v === 'number' && v > 0) dims[d] = rating1to5ToPct(v);
    }
    const values = Object.values(dims);
    const count = agg.sustainabilityCount ?? 0;
    const haystack = `${listing.title ?? ''} ${listing.description ?? ''} ${(listing.tags ?? []).join(' ')}`.toLowerCase();
    const features = Object.entries(ECO_FEATURE_KEYWORDS)
        .filter(([, kws]) => kws.some((k) => new RegExp(`\\b${k}`).test(haystack)))
        .map(([label]) => label);

    if (!values.length || count === 0) {
        return { score: null, dimensions: {}, ratingsCount: 0, confidence: 'none', features, grade: null };
    }
    const score = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    const confidence = count >= 10 ? 'high' : count >= 3 ? 'medium' : 'low';
    const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D';
    return { score, dimensions: dims, ratingsCount: count, confidence, features, grade };
}

function percentileRank(values, x) {
    if (!values.length) return null;
    const below = values.filter((v) => v < x).length;
    const equal = values.filter((v) => v === x).length;
    return Math.round(((below + 0.5 * equal) / values.length) * 100);
}

function median(values) {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Compares a listing's nightly price with comparable stays, widening the
 * comparison set until there are enough data points to be meaningful.
 */
export function computeFairPrice(listing, allListings, { minComps = 4 } = {}) {
    const others = allListings.filter((l) => String(l._id) !== String(listing._id) && l.price > 0);
    const sameCity = others.filter((l) => l.city && l.city === listing.city);
    const sameCityBeds = sameCity.filter((l) => Math.abs((l.beds ?? 1) - (listing.beds ?? 1)) <= 1);

    let comps = sameCityBeds;
    let basis = `${listing.beds ?? 1}±1-bed stays in ${listing.city}`;
    if (comps.length < minComps) {
        comps = sameCity;
        basis = `stays in ${listing.city}`;
    }
    if (comps.length < minComps) {
        comps = others.filter((l) => Math.abs((l.beds ?? 1) - (listing.beds ?? 1)) <= 1);
        basis = `similar-size stays across Boulevard`;
    }
    if (comps.length < 2) return { available: false, reason: 'Not enough comparable stays yet' };

    // Compare on price per bedroom so a 4-bed villa isn't "expensive" next to studios
    const perBed = (l) => l.price / Math.max(1, l.beds ?? 1);
    const compValues = comps.map(perBed);
    const pct = percentileRank(compValues, perBed(listing));
    const medianPrice = median(comps.map((l) => l.price));
    const deltaPct = medianPrice ? Math.round(((listing.price - medianPrice) / medianPrice) * 100) : 0;
    const label = pct <= 35 ? 'Great value' : pct <= 70 ? 'Fairly priced' : 'Premium';

    return {
        available: true,
        percentile: pct,
        label,
        medianPrice,
        deltaPct,
        comparables: comps.length,
        basis,
    };
}

/**
 * Stay Footprint (estimate).
 * Model: a home-stay bedroom-night baseline, reduced by up to 40% according
 * to guest-rated energy + carbon practices. Benchmarks are configurable and
 * deliberately conservative; the UI labels the result as an estimate.
 */
export const FOOTPRINT_ASSUMPTIONS = {
    hotelRoomNightKg: Number(process.env.HOTEL_KG_CO2E_PER_NIGHT ?? 30),
    homeBedroomNightKg: Number(process.env.HOME_KG_CO2E_PER_BEDROOM_NIGHT ?? 14),
    maxPracticeReduction: 0.4,
};

export function computeFootprint(listing, eco) {
    const { hotelRoomNightKg, homeBedroomNightKg, maxPracticeReduction } = FOOTPRINT_ASSUMPTIONS;
    const beds = Math.max(1, listing.beds ?? 1);
    const base = homeBedroomNightKg * (1 + 0.6 * (beds - 1)); // shared spaces scale sub-linearly
    const practice = [eco?.dimensions?.energyEfficiency, eco?.dimensions?.carbonFootprint].filter((v) => typeof v === 'number');
    const practiceFactor = practice.length ? practice.reduce((a, b) => a + b, 0) / practice.length / 100 : 0;
    const perNightKg = Math.round(base * (1 - maxPracticeReduction * practiceFactor) * 10) / 10;
    const hotelEquivalentKg = hotelRoomNightKg * beds;
    const savingPct = Math.max(0, Math.round((1 - perNightKg / hotelEquivalentKg) * 100));
    return {
        perNightKg,
        hotelEquivalentKg,
        savingPct,
        savedPerWeekKg: Math.max(0, Math.round((hotelEquivalentKg - perNightKg) * 7)),
        basedOnGuestData: practice.length > 0,
        assumptions: FOOTPRINT_ASSUMPTIONS,
    };
}

const ASPECTS = {
    Cleanliness: ['clean', 'spotless', 'tidy', 'hygien', 'dirty', 'dust'],
    Location: ['location', 'locat', 'close', 'walk', 'nearby', 'central', 'access'],
    'Peace & quiet': ['quiet', 'peaceful', 'calm', 'noise', 'noisy', 'loud', 'serene'],
    'Wi-Fi & work': ['wifi', 'internet', 'work', 'desk', 'laptop', 'connect'],
    Host: ['host', 'owner', 'responsive', 'helpful', 'welcom', 'friendly'],
    Value: ['value', 'price', 'worth', 'afford', 'expens', 'cheap'],
    'Views & nature': ['view', 'garden', 'nature', 'green', 'sunset', 'mountain', 'beach', 'lake'],
    Comfort: ['comfort', 'bed', 'spacious', 'cozy', 'cosy', 'amenit'],
    Sustainability: ['eco', 'solar', 'compost', 'recycl', 'sustainab', 'organic', 'rainwater'],
};

/**
 * "Review Pulse": for each aspect, how many reviews mention it and the average
 * star rating of those reviews. Rating-weighted mentions are a robust
 * sentiment proxy that doesn't need an ML model.
 */
export function computeReviewPulse(reviews = []) {
    const out = [];
    for (const [aspect, stems] of Object.entries(ASPECTS)) {
        const hits = reviews.filter((r) => {
            const tokens = tokenize(r.comment).join(' ');
            return stems.some((s) => tokens.includes(s));
        });
        if (!hits.length) continue;
        const avg = hits.reduce((a, r) => a + (r.rating ?? 0), 0) / hits.length;
        out.push({
            aspect,
            mentions: hits.length,
            avgRating: Math.round(avg * 10) / 10,
            sentiment: avg >= 4.2 ? 'positive' : avg >= 3.2 ? 'mixed' : 'negative',
        });
    }
    return out.sort((a, b) => b.mentions - a.mentions).slice(0, 6);
}
