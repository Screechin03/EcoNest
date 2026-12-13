/**
 * Turns a natural-language request into structured filters + free text.
 *
 *   "quiet 2 bedroom place in Goa under ₹4k for a family of 4"
 *   -> { city: 'Goa', maxPrice: 4000, minBeds: 2, guests: 4, text: 'quiet family' }
 *
 * Deterministic on purpose: filters are exact constraints and should not
 * depend on an LLM being available, fast, or right.
 */

const NUM = String.raw`(\d+(?:[.,]\d+)?)\s*(k|thousand|lakh)?`;

function toNumber(raw, unit) {
    let n = parseFloat(String(raw).replace(/,/g, ''));
    if (!Number.isFinite(n)) return undefined;
    if (unit === 'k' || unit === 'thousand') n *= 1000;
    if (unit === 'lakh') n *= 100000;
    return Math.round(n);
}

const PRICE_CURRENCY = String.raw`(?:₹|rs\.?|inr|rupees?)?\s*`;

export function parseQuery(input = '', { knownCities = [] } = {}) {
    let text = ` ${String(input).toLowerCase()} `;
    const filters = {};
    const intents = new Set();

    const take = (re, fn) => {
        const m = text.match(re);
        if (m) {
            fn(m);
            text = text.replace(m[0], ' ');
        }
        return !!m;
    };

    // between X and Y / X-Y
    take(new RegExp(String.raw`between\s+${PRICE_CURRENCY}${NUM}\s*(?:and|to|-)\s*${PRICE_CURRENCY}${NUM}`), (m) => {
        filters.minPrice = toNumber(m[1], m[2]);
        filters.maxPrice = toNumber(m[3], m[4]);
    });
    // under / below / less than / max / upto X
    take(new RegExp(String.raw`(?:under|below|less than|cheaper than|max(?:imum)?|up ?to|within|<)\s*${PRICE_CURRENCY}${NUM}`), (m) => {
        filters.maxPrice = toNumber(m[1], m[2]);
    });
    // over / above / more than X
    take(new RegExp(String.raw`(?:over|above|more than|min(?:imum)?|at least|>)\s*${PRICE_CURRENCY}${NUM}`), (m) => {
        filters.minPrice = toNumber(m[1], m[2]);
    });
    // bare "₹3000" -> treat as a ceiling
    if (filters.maxPrice === undefined) {
        take(new RegExp(String.raw`(?:₹|rs\.?|inr)\s*${NUM}`), (m) => {
            filters.maxPrice = toNumber(m[1], m[2]);
        });
    }

    // bedrooms: "2 bedroom", "3 beds", "2bhk"
    take(/(\d+)\s*(?:bhk|bed(?:room)?s?|br)\b/, (m) => {
        filters.minBeds = parseInt(m[1], 10);
    });

    // guests: "for 4 people", "family of 5", "6 guests"
    take(/(?:for|of)\s+(\d+)(?!\s*(?:nights?|days?|weeks?|months?|k\b|thousand))\s*(?:people|persons?|guests?|adults?|friends)?\b|(\d+)\s*(?:people|persons|guests|adults)\b/, (m) => {
        const n = parseInt(m[1] || m[2], 10);
        if (n > 0 && n < 50) {
            filters.guests = n;
            const bedsNeeded = Math.ceil(n / 2);
            if (bedsNeeded > 1) filters.minBeds = Math.max(filters.minBeds ?? 1, bedsNeeded);
        }
    });

    // city: longest known city name contained in the query wins
    const sortedCities = [...knownCities].sort((a, b) => b.length - a.length);
    for (const city of sortedCities) {
        const re = new RegExp(String.raw`\b${city.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\b`);
        if (re.test(text)) {
            filters.city = city;
            text = text.replace(re, ' ');
            break;
        }
    }

    // ranking intents (soft preferences, not filters)
    if (/\b(eco|green|sustainab|solar|carbon|environment)/.test(text)) intents.add('eco');
    if (/\b(cheap|budget|affordable|value|inexpensive)/.test(text)) intents.add('value');
    if (/\b(luxury|premium|upscale|lavish)/.test(text)) intents.add('luxury');
    if (/\b(best rated|top rated|highly rated|well reviewed|best reviews)/.test(text)) intents.add('rating');

    // Intent words steer ranking; they shouldn't also be matched literally
    // ("eco friendly" must not boost every "family-friendly" listing).
    text = text.replace(/\beco[- ]?friendly\b|\beco\b|\bsustainab\w*|\bcheap\w*|\bbudget\b|\baffordabl\w*|\binexpensive\b|\b(?:best|top|highly) rated\b|\bwell reviewed\b|\bbest reviews\b/g, ' ');

    const cleaned = text
        .replace(/\b(in|at|near|around|with|and|a|an|the|for|of|under|below|place|stay)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    return { filters, intents: [...intents], text: cleaned };
}
