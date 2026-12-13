import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { minFreeRooms, nightsBetween, quote, validateDates, roomPrice } from '../services/booking/inventory.js';
import { signatureValid } from '../services/booking/payments.js';
import { parseDates } from '../services/ai/dates.js';
import { codesMatch, hashCode, generateCode } from '../services/auth/otp.js';
import { backoffMs } from '../services/mail/outbox.js';

const B = (s, e, type = 'room', rooms = 1) => ({ startDate: s, endDate: e, type, rooms });

test('minFreeRooms takes the tightest night of the stay', () => {
    const rows = [B('2027-01-01', '2027-01-03'), B('2027-01-02', '2027-01-04')];
    assert.equal(minFreeRooms(rows, 3, '2027-01-01', '2027-01-05'), 1); // Jan 2 has two rooms taken
    assert.equal(minFreeRooms(rows, 3, '2027-01-03', '2027-01-05'), 2);
    assert.equal(minFreeRooms(rows, 3, '2027-01-04', '2027-01-06'), 3); // check-out day is free
});

test('an entire-home booking takes every room', () => {
    assert.equal(minFreeRooms([B('2027-01-01', '2027-01-02', 'entire')], 4, '2027-01-01', '2027-01-03'), 0);
});

test('quotes price rooms and whole homes', () => {
    const listing = { price: 9000, beds: 3 };
    assert.equal(roomPrice(listing), 3000);
    assert.equal(roomPrice({ ...listing, coLiving: { roomPrice: 2500 } }), 2500);
    assert.deepEqual(quote(listing, { start: '2027-01-01', end: '2027-01-04', type: 'room', rooms: 2 }).total, 18000);
    assert.equal(quote(listing, { start: '2027-01-01', end: '2027-01-04' }).total, 27000);
    assert.equal(nightsBetween('2027-01-01T18:00:00Z', '2027-01-02T09:00:00Z'), 1);
});

test('rejects bad date ranges', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    assert.throws(() => validateDates('2027-01-05', '2027-01-05', now), /after check-in/);
    assert.throws(() => validateDates('2026-12-01', '2026-12-03', now), /past/);
    assert.throws(() => validateDates('2027-01-01', '2027-04-01', now), /at most/);
    assert.equal(validateDates('2027-01-01', '2027-01-03', now), 2);
});

test('verifies Razorpay signatures', () => {
    const sig = crypto.createHmac('sha256', 'sek').update('order_1|pay_1').digest('hex');
    assert.equal(signatureValid('order_1', 'pay_1', sig, 'sek'), true);
    assert.equal(signatureValid('order_1', 'pay_2', sig, 'sek'), false);
    assert.equal(signatureValid('order_1', 'pay_1', 'short', 'sek'), false);
    assert.equal(signatureValid('order_1', 'pay_1', sig, undefined), false);
});

test('parses natural-language dates', () => {
    const now = new Date('2026-12-13T10:00:00Z'); // a Sunday
    assert.deepEqual(parseDates('goa from 20 dec to 23 dec', now).checkIn, '2026-12-20');
    assert.deepEqual(parseDates('delhi 5-8 jan', now), { checkIn: '2027-01-05', checkOut: '2027-01-08', rest: 'delhi' });
    assert.equal(parseDates('tomorrow for 3 nights', now).checkOut, '2026-12-17');
    assert.equal(parseDates('next weekend', now).checkIn, '2026-12-25');
    assert.equal(parseDates('24th december for a week', now).checkOut, '2026-12-31');
    assert.equal(parseDates('quiet stay', now).checkIn, null);
});

test('OTP codes are 6 digits and compared by hash', () => {
    const code = generateCode();
    assert.match(code, /^\d{6}$/);
    const h = hashCode('A@x.com', code);
    assert.equal(codesMatch('a@x.com', code, h), true);           // email is normalised
    assert.equal(codesMatch('a@x.com', code === '000000' ? '000001' : '000000', h), false);
    assert.equal(codesMatch('a@x.com', 'abcdef', h), false);
});

test('mail retry backoff grows and is capped', () => {
    const fixed = () => 0.5;
    assert.equal(backoffMs(1, fixed), 30_000);
    assert.equal(backoffMs(3, fixed), 120_000);
    assert.equal(backoffMs(20, fixed), 3_600_000);
});
