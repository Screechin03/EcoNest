import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, expandQuery } from '../services/search/text.js';
import { BM25Index } from '../services/search/bm25.js';
import { parseQuery } from '../services/search/queryParser.js';
import { LRUCache } from '../lib/cache.js';
import { TokenBucketLimiter } from '../lib/rateLimiter.js';
import { computeEcoScore, computeFairPrice, computeFootprint, computeReviewPulse } from '../services/insights.js';

describe('text', () => {
    test('tokenize lowercases, stems and drops stopwords', () => {
        assert.deepEqual(tokenize('The Beaches near a quiet Villa with Wi-Fi!'), ['beach', 'quiet', 'villa', 'wifi']);
    });
    test('expandQuery adds weighted synonyms', () => {
        const w = expandQuery(['quiet']);
        assert.equal(w.get('quiet'), 1);
        assert.ok(w.get('peaceful') < 1);
    });
});

describe('BM25', () => {
    const idx = new BM25Index();
    idx.add('a', [{ text: 'Sea view cottage by the beach', weight: 3 }]);
    idx.add('b', [{ text: 'City apartment near metro station' }]);
    idx.add('c', [{ text: 'Mountain cabin' }, { text: 'peaceful and quiet, great beach trips nearby' }]);

    test('ranks the most relevant document first', () => {
        const res = idx.search(new Map([['beach', 1]]));
        assert.equal(res[0].doc, 'a'); // title weight beats body mention
        assert.deepEqual(res.map((r) => r.doc).sort(), ['a', 'c']);
    });
    test('respects filters', () => {
        const res = idx.search(new Map([['beach', 1]]), { filter: (id) => id !== 'a' });
        assert.deepEqual(res.map((r) => r.doc), ['c']);
    });
    test('unknown terms return nothing', () => {
        assert.equal(idx.search(new Map([['spaceship', 1]])).length, 0);
    });
});

describe('queryParser', () => {
    const knownCities = ['Goa', 'Mumbai', 'New Delhi', 'Delhi'];
    test('extracts price ceiling with k suffix and city', () => {
        const q = parseQuery('quiet villa in Goa under ₹4k', { knownCities });
        assert.equal(q.filters.maxPrice, 4000);
        assert.equal(q.filters.city, 'Goa');
        assert.match(q.text, /quiet villa/);
    });
    test('prefers the longest matching city', () => {
        assert.equal(parseQuery('flat in new delhi', { knownCities }).filters.city, 'New Delhi');
    });
    test('range and bedrooms', () => {
        const q = parseQuery('2bhk between 2000 and 3500', { knownCities });
        assert.deepEqual([q.filters.minPrice, q.filters.maxPrice, q.filters.minBeds], [2000, 3500, 2]);
    });
    test('guests imply bedrooms but nights do not', () => {
        assert.equal(parseQuery('family of 5', { knownCities }).filters.minBeds, 3);
        assert.equal(parseQuery('stay for 2 nights', { knownCities }).filters.guests, undefined);
    });
    test('detects intents', () => {
        assert.deepEqual(parseQuery('cheap eco friendly stay').intents.sort(), ['eco', 'value']);
    });
});

describe('LRUCache', () => {
    test('evicts least recently used', () => {
        const c = new LRUCache({ max: 2 });
        c.set('a', 1); c.set('b', 2);
        c.get('a');      // a is now most recent
        c.set('c', 3);   // evicts b
        assert.equal(c.get('b'), undefined);
        assert.equal(c.get('a'), 1);
    });
    test('expires by TTL', async () => {
        const c = new LRUCache({ ttlMs: 5 });
        c.set('a', 1);
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(c.get('a'), undefined);
    });
    test('coalesces concurrent loads (single-flight)', async () => {
        const c = new LRUCache();
        let calls = 0;
        const loader = async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return 42; };
        const results = await Promise.all(Array.from({ length: 20 }, () => c.wrap('k', loader)));
        assert.equal(calls, 1);
        assert.ok(results.every((r) => r.value === 42));
        assert.equal(c.stats.coalesced, 19);
    });
});

describe('TokenBucketLimiter', () => {
    test('allows a burst then blocks, then refills', () => {
        const l = new TokenBucketLimiter({ capacity: 3, refillPerSec: 1 });
        const t = 1_000_000;
        assert.ok(l.take('ip', t).allowed);
        assert.ok(l.take('ip', t).allowed);
        assert.ok(l.take('ip', t).allowed);
        const blocked = l.take('ip', t);
        assert.equal(blocked.allowed, false);
        assert.equal(blocked.retryAfterSec, 1);
        assert.ok(l.take('ip', t + 1000).allowed);
    });
    test('keys are independent', () => {
        const l = new TokenBucketLimiter({ capacity: 1, refillPerSec: 0.01 });
        assert.ok(l.take('a').allowed);
        assert.ok(l.take('b').allowed);
        assert.equal(l.take('a').allowed, false);
    });
});

describe('insights', () => {
    test('eco score is null without guest data, never invented', () => {
        const eco = computeEcoScore({}, { title: 'Solar powered cottage' });
        assert.equal(eco.score, null);
        assert.deepEqual(eco.features, ['Solar power']);
    });
    test('eco score maps 1-5 ratings onto 0-100', () => {
        const eco = computeEcoScore({ avg_energyEfficiency: 5, avg_waterConservation: 5, avg_wasteManagement: 3, avg_carbonFootprint: 3, sustainabilityCount: 4 }, {});
        assert.equal(eco.score, 75);
        assert.equal(eco.confidence, 'medium');
    });
    test('fair price compares per-bedroom price within the city', () => {
        const mk = (id, price, beds = 1, city = 'Goa') => ({ _id: id, price, beds, city });
        const all = [mk(1, 2000), mk(2, 2500), mk(3, 3000), mk(4, 3500), mk(5, 4000), mk(6, 1500)];
        const fp = computeFairPrice(all[5], all);
        assert.equal(fp.label, 'Great value');
        assert.ok(fp.deltaPct < 0);
        assert.equal(computeFairPrice(mk(9, 9000), all.slice(0, 1)).available, false);
    });
    test('footprint improves with guest-rated practices', () => {
        const plain = computeFootprint({ beds: 1 }, null);
        const green = computeFootprint({ beds: 1 }, { dimensions: { energyEfficiency: 100, carbonFootprint: 100 } });
        assert.ok(green.perNightKg < plain.perNightKg);
        assert.equal(green.basedOnGuestData, true);
    });
    test('review pulse groups mentions by aspect', () => {
        const pulse = computeReviewPulse([
            { comment: 'Very clean and quiet', rating: 5 },
            { comment: 'Wifi was slow, but clean', rating: 3 },
        ]);
        const clean = pulse.find((p) => p.aspect === 'Cleanliness');
        assert.equal(clean.mentions, 2);
        assert.equal(clean.avgRating, 4);
    });
});
