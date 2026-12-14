import { getIndex } from '../search/searchIndex.js';
import { parseQuery } from '../search/queryParser.js';
import { tokenize, expandQuery, sentences } from '../search/text.js';

/**
 * Hybrid retrieval for the Stay Concierge.
 *
 *   1. parse      natural language -> hard filters + soft intents + free text
 *   2. filter     exact constraints (price, beds, city)
 *   3. retrieve   BM25 over listing text + guest reviews, synonym-expanded
 *   4. re-rank    blend lexical relevance with rating, eco score and value
 *   5. relax      no results? progressively loosen filters, and say which ones
 */

function passes(doc, f) {
    if (f.city && doc.city !== f.city) return false;
    if (f.maxPrice !== undefined && doc.price > f.maxPrice) return false;
    if (f.minPrice !== undefined && doc.price < f.minPrice) return false;
    if (f.minBeds !== undefined && (doc.beds ?? 1) < f.minBeds) return false;
    return true;
}

// Applied in order until something matches. City is loosened last because
// it's usually the one constraint a traveller won't trade away.
const RELAXATIONS = [
    { label: 'bedroom count', apply: (f) => (f.minBeds ? { ...f, minBeds: undefined } : null) },
    { label: 'budget (+25%)', apply: (f) => (f.maxPrice ? { ...f, maxPrice: Math.round(f.maxPrice * 1.25), _budgetRaised: true } : null) },
    { label: 'budget', apply: (f) => (f.maxPrice || f.minPrice ? { ...f, maxPrice: undefined, minPrice: undefined } : null) },
    { label: 'city', apply: (f) => (f.city ? { ...f, city: undefined } : null) },
];

/** Walks the relaxation ladder until `rank(filters)` returns something. */
function searchWithRelaxation(initialFilters, rank) {
    let filters = { ...initialFilters };
    const relaxed = [];
    let ranked = rank(filters);
    for (const step of RELAXATIONS) {
        if (ranked.length) break;
        const next = step.apply(filters);
        if (!next) continue;
        filters = next;
        relaxed.push(step.label);
        ranked = rank(filters);
    }
    // "budget (+25%)" followed by "budget" reads oddly; keep the stronger one
    const labels = relaxed.includes('budget') ? relaxed.filter((l) => l !== 'budget (+25%)') : relaxed;
    return { ranked, filters, relaxed: labels };
}

export function bestSnippet(text, terms) {
    const termSet = new Set(terms);
    let best = null;
    let bestScore = 0;
    for (const s of sentences(text)) {
        const score = tokenize(s).filter((t) => termSet.has(t)).length;
        if (score > bestScore) {
            best = s;
            bestScore = score;
        }
    }
    return best;
}

function rankCandidates(candidates, { lexical, intents, terms }) {
    const maxLex = Math.max(0, ...candidates.map((c) => lexical.get(c._id)?.score ?? 0)) || 1;
    const prices = candidates.map((c) => c.price).sort((a, b) => a - b);
    const priceRank = (p) => (prices.length > 1 ? prices.indexOf(p) / (prices.length - 1) : 0.5);

    const w = { lex: 0.6, rating: 0.15, eco: 0.15, value: 0.1 };
    if (intents.includes('eco')) { w.eco = 0.3; w.lex = 0.45; }
    if (intents.includes('value')) { w.value = 0.25; w.lex = 0.5; }
    if (intents.includes('rating')) { w.rating = 0.3; w.lex = 0.45; }
    const hasText = terms.length > 0;
    if (!hasText) { w.lex = 0; w.rating += 0.3; w.eco += 0.15; w.value += 0.15; }

    return candidates
        .map((doc) => {
            const lex = (lexical.get(doc._id)?.score ?? 0) / maxLex;
            // Fidelity rank key (LAED) instead of raw stars: inflation-corrected and evidence-aware
            const rating = doc.fidelity ? Math.max(0, Math.min(1, doc.fidelity.rankKey / 100)) : doc.rating ? (doc.rating - 1) / 4 : 0.5;
            const eco = doc.ecoScore !== null && doc.ecoScore !== undefined ? doc.ecoScore / 100 : 0.4;
            let value = 1 - priceRank(doc.price);
            if (intents.includes('luxury')) value = 1 - value;
            const score = w.lex * lex + w.rating * rating + w.eco * eco + w.value * value;
            return { doc, score, lex, matched: lexical.get(doc._id)?.matched ?? [] };
        })
        .filter((r) => !hasText || r.lex > 0)
        .sort((a, b) => b.score - a.score);
}

function reasonsFor({ doc, matched }, filters, originalTerms) {
    const reasons = [];
    const direct = matched.filter((m) => originalTerms.includes(m));
    if (direct.length) reasons.push(`Matches “${direct.slice(0, 3).join('”, “')}”`);
    else if (matched.length) reasons.push(`Related: ${matched.slice(0, 3).join(', ')}`);
    if (filters.city) reasons.push(`In ${doc.city}`);
    if (filters.maxPrice) reasons.push(`₹${doc.price.toLocaleString('en-IN')} — within your ₹${filters.maxPrice.toLocaleString('en-IN')} budget`);
    if (filters.minBeds) reasons.push(`${doc.beds} bedroom${doc.beds > 1 ? 's' : ''}`);
    if (doc.fidelity && !doc.fidelity.provisional && doc.fidelity.score >= 70) reasons.push(`Fidelity ${doc.fidelity.score}: delivers what it promises`);
    else if (doc.rating) reasons.push(`Rated ${doc.rating}★ by ${doc.reviewCount} guest${doc.reviewCount === 1 ? '' : 's'}`);
    if (doc.ecoScore !== null && doc.ecoScore >= 70) reasons.push(`Eco Score ${doc.ecoScore}`);
    return reasons.slice(0, 4);
}

export async function retrieve(query, { limit = 6 } = {}) {
    const index = await getIndex();
    const parsed = parseQuery(query, { knownCities: index.cities });
    const originalTerms = tokenize(parsed.text);
    const weighted = expandQuery(originalTerms);

    const lexicalAll = index.bm25.search(weighted, { limit: index.bm25.size });
    const lexical = new Map(lexicalAll.map((r) => [r.doc, { score: r.score, matched: r.matched }]));

    const candidatesFor = (f) => index.listings.filter((d) => passes(d, f));
    let textMatched = true;
    let { ranked, filters, relaxed } = searchWithRelaxation(parsed.filters, (f) =>
        rankCandidates(candidatesFor(f), { lexical, intents: parsed.intents, terms: originalTerms }),
    );
    // The words matched nothing even with loose filters: show the best stays that
    // fit the filters instead of an empty page, and say so.
    if (!ranked.length) {
        textMatched = false;
        ({ ranked, filters, relaxed } = searchWithRelaxation(parsed.filters, (f) =>
            rankCandidates(candidatesFor(f), { lexical: new Map(), intents: parsed.intents, terms: [] }),
        ));
    }
    const { _budgetRaised, ...appliedFilters } = filters;
    filters = appliedFilters;

    const top = ranked.slice(0, limit).map((r) => {
        const snippetTerms = [...weighted.keys()];
        const snippet = r.doc.reviewSnippets.map((t) => bestSnippet(t, snippetTerms)).find(Boolean) ?? null;
        return {
            listing: {
                _id: r.doc._id,
                title: r.doc.title,
                city: r.doc.city,
                state: r.doc.state,
                location: r.doc.location,
                price: r.doc.price,
                beds: r.doc.beds,
                baths: r.doc.baths,
                images: (r.doc.images ?? []).slice(0, 1),
                tags: (r.doc.tags ?? []).slice(0, 5),
                rating: r.doc.rating,
                reviewCount: r.doc.reviewCount,
                ecoScore: r.doc.ecoScore,
                fidelity: r.doc.fidelity,
                description: r.doc.description,
            },
            matchScore: Math.round(Math.min(1, r.score) * 100),
            reasons: reasonsFor(r, filters, originalTerms),
            snippet,
        };
    });

    return {
        parsed: { ...parsed, appliedFilters: filters, relaxed, textMatched },
        results: top,
        indexVersion: index.builtAt,
        documents: index.bm25.size,
    };
}
