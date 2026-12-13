/**
 * Small natural-language date-range parser for the booking agent's rule-based
 * mode (the LLM mode resolves dates itself). Understands:
 *   "2027-01-05 to 2027-01-08", "5 jan to 8 jan", "jan 5-8", "from 20th december for 3 nights",
 *   "tomorrow", "tonight", "this weekend", "next weekend", "next friday for 2 nights".
 * Returns ISO dates (YYYY-MM-DD) and the input with the date words removed.
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORD = '(\\d{1,2})(?:st|nd|rd|th)?';

const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86_400_000);
const monthIdx = (m) => MONTHS.indexOf(m.slice(0, 3).toLowerCase());

/** A day/month without a year means the next such date from today. */
function resolve(day, month, year, today) {
    let d = utc(year ?? today.getUTCFullYear(), month, day);
    if (year == null && d < today) d = utc(today.getUTCFullYear() + 1, month, day);
    return d;
}

export function parseDates(input = '', now = new Date()) {
    const today = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    let text = ` ${input.toLowerCase()} `;
    let start = null, end = null;
    const cut = (m) => { text = text.replace(m, ' '); };

    let m;
    // ISO dates
    const isoAll = [...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)];
    if (isoAll.length) {
        start = utc(+isoAll[0][1], +isoAll[0][2] - 1, +isoAll[0][3]);
        if (isoAll[1]) end = utc(+isoAll[1][1], +isoAll[1][2] - 1, +isoAll[1][3]);
        isoAll.forEach((x) => cut(x[0]));
    }
    // "5 jan - 8 jan", "5 jan to 8 feb 2027", "5-8 jan", "jan 5 to 8", "jan 5 - jan 8"
    if (!start && (m = text.match(new RegExp(`\\b${ORD}\\s*(?:-|–|to|till|until)\\s*${ORD}\\s+${MON}(?:\\s+(\\d{4}))?`)))) {
        const y = m[4] ? +m[4] : null, mo = monthIdx(m[3]);
        start = resolve(+m[1], mo, y, today); end = resolve(+m[2], mo, y ?? start.getUTCFullYear(), today); cut(m[0]);
    }
    if (!start && (m = text.match(new RegExp(`\\b${ORD}\\s+${MON}(?:\\s+(\\d{4}))?\\s*(?:-|–|to|till|until)\\s*${ORD}\\s+${MON}(?:\\s+(\\d{4}))?`)))) {
        start = resolve(+m[1], monthIdx(m[2]), m[3] ? +m[3] : null, today);
        end = resolve(+m[4], monthIdx(m[5]), m[6] ? +m[6] : null, today); cut(m[0]);
    }
    if (!start && (m = text.match(new RegExp(`\\b${MON}\\s+${ORD}\\s*(?:-|–|to|till|until)\\s*(?:${MON}\\s+)?${ORD}\\b`)))) {
        const mo1 = monthIdx(m[1]), mo2 = m[3] ? monthIdx(m[3]) : mo1;
        start = resolve(+m[2], mo1, null, today); end = resolve(+m[4], mo2, null, today); cut(m[0]);
    }
    // single date: "on 5 jan", "from jan 5th"
    if (!start && (m = text.match(new RegExp(`\\b(?:from|on|starting)?\\s*${ORD}\\s+${MON}(?:\\s+(\\d{4}))?\\b`)))) {
        start = resolve(+m[1], monthIdx(m[2]), m[3] ? +m[3] : null, today); cut(m[0]);
    } else if (!start && (m = text.match(new RegExp(`\\b(?:from|on|starting)?\\s*${MON}\\s+${ORD}\\b`)))) {
        start = resolve(+m[2], monthIdx(m[1]), null, today); cut(m[0]);
    }
    // relative words
    if (!start && (m = text.match(/\b(this|next) weekend\b/))) {
        const toFri = (5 - today.getUTCDay() + 7) % 7;
        start = addDays(today, toFri + (m[1] === 'next' && toFri < 7 ? 7 : 0));
        if (m[1] === 'this' && today.getUTCDay() === 6) start = today;          // already Saturday
        end = addDays(start, start.getUTCDay() === 6 ? 1 : 2); cut(m[0]);
    }
    if (!start && (m = text.match(/\b(today|tonight|tomorrow)\b/))) {
        start = m[1] === 'tomorrow' ? addDays(today, 1) : today; cut(m[0]);
    }
    if (!start && (m = text.match(new RegExp(`\\b(?:on |this |next )?(${DAYS.join('|')})\\b`)))) {
        const target = DAYS.indexOf(m[1]);
        let diff = (target - today.getUTCDay() + 7) % 7 || 7;
        if (/next/.test(m[0]) && diff < 7) diff += 7;
        start = addDays(today, diff); cut(m[0]);
    }
    // duration
    if ((m = text.match(/\bfor\s+(\d{1,2}|a|one|two|three|four|five|six|seven)\s+(night|day|week)s?\b/))) {
        const words = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
        let n = words[m[1]] ?? +m[1];
        if (m[2] === 'week') n *= 7;
        if (start && !end) end = addDays(start, n);
        cut(m[0]);
    }
    if (start && !end) end = addDays(start, 1);
    text = text.replace(/\b(from|till|until|starting)\b/g, ' ').replace(/\s+/g, ' ').trim();
    return { checkIn: start ? iso(start) : null, checkOut: end ? iso(end) : null, rest: text };
}
