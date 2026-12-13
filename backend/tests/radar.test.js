import test from 'node:test';
import assert from 'node:assert/strict';
import { windowsFor, searchRange, eventTouches, fitsBudget, fitsSpace, isStale, normCity } from '../services/radar/matcher.js';

const d = (s) => new Date(`${s}T00:00:00Z`);
const iso = (x) => x.toISOString().slice(0, 10);

test('windowsFor: exact dates first, then alternating earlier/later, same length', () => {
    const w = { checkIn: d('2027-01-10'), checkOut: d('2027-01-13'), flexDays: 2 };
    const wins = windowsFor(w, d('2027-01-01'));
    assert.deepEqual(wins.map((x) => x.shift), [0, -1, 1, -2, 2]);
    assert.deepEqual(wins.map((x) => iso(x.start)), ['2027-01-10', '2027-01-09', '2027-01-11', '2027-01-08', '2027-01-12']);
    for (const x of wins) assert.equal((x.end - x.start) / 86_400_000, 3);
});

test('windowsFor skips windows that start in the past; isStale when none remain', () => {
    const w = { checkIn: d('2027-01-10'), checkOut: d('2027-01-12'), flexDays: 1 };
    assert.deepEqual(windowsFor(w, d('2027-01-10')).map((x) => x.shift), [0, 1]);
    assert.equal(isStale(w, d('2027-01-11')), false);
    assert.equal(isStale(w, d('2027-01-12')), true);
});

test('eventTouches: overlap with the flexible span, or any new listing', () => {
    const w = { checkIn: d('2027-01-10'), checkOut: d('2027-01-12'), flexDays: 1 };
    assert.deepEqual([iso(searchRange(w).start), iso(searchRange(w).end)], ['2027-01-09', '2027-01-13']);
    assert.equal(eventTouches({ start: d('2027-01-12'), end: d('2027-01-14') }, w), true);
    assert.equal(eventTouches({ start: d('2027-01-13'), end: d('2027-01-15') }, w), false);   // checkout day only
    assert.equal(eventTouches({}, w), true);
});

test('fitsBudget compares the nightly price of what is being booked', () => {
    const home = { price: 8000, beds: 4, coLiving: { enabled: true, roomPrice: 2200 } };
    assert.equal(fitsBudget(home, { type: 'entire', maxPrice: 7000 }), false);
    assert.equal(fitsBudget(home, { type: 'room', rooms: 2, maxPrice: 4500 }), true);
    assert.equal(fitsBudget(home, { type: 'room', rooms: 3, maxPrice: 4500 }), false);
    assert.equal(fitsBudget(home, { type: 'entire' }), true);
});

test('fitsSpace: whole home needs every room, co-living needs enough rooms', () => {
    assert.equal(fitsSpace({ entireAvailable: false, roomsFree: 2, coLiving: true }, { type: 'entire' }), false);
    assert.equal(fitsSpace({ entireAvailable: false, roomsFree: 2, coLiving: true }, { type: 'room', rooms: 2 }), true);
    assert.equal(fitsSpace({ entireAvailable: true, roomsFree: 3, coLiving: false }, { type: 'room', rooms: 1 }), false);
});

test('normCity', () => assert.equal(normCity('  New   Delhi '), 'new delhi'));
