/**
 * Text normalisation shared by indexing and querying.
 * Both sides MUST go through the same pipeline or terms won't line up.
 */

const STOPWORDS = new Set(`a an and are as at be but by for from has have i in is it its me my of on or our so
that the their them there these this to was we were what when where which who will with you your
want looking find need some any place places stay stays property properties room rooms near
please show me give good nice really very also can could would should like`.split(/\s+/));

// Light suffix stripping: enough to match "beaches"/"beach", "views"/"view",
// "working"/"work" without a full Porter stemmer.
export function stem(word) {
    if (word.length <= 3) return word;
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
    if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
    if (word.endsWith('es') && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
    if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
    return word;
}

export function tokenize(text = '') {
    return String(text)
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/wi-?fi/g, 'wifi')
        .split(/[^a-z0-9]+/)
        .filter((t) => t && t.length > 1 && !STOPWORDS.has(t))
        .map(stem);
}

/**
 * Query-side expansion: a hand-tuned synonym map acts as a cheap semantic
 * layer so "quiet" also matches reviews that say "peaceful" or "calm".
 * Expanded terms get a lower weight than the user's own words.
 */
const SYNONYMS = {
    quiet: ['peaceful', 'calm', 'serene', 'tranquil', 'silent'],
    peaceful: ['quiet', 'calm', 'serene'],
    beach: ['sea', 'ocean', 'coast', 'shore', 'seaside'],
    mountain: ['hill', 'himalaya', 'valley', 'trek'],
    hill: ['mountain', 'valley'],
    work: ['wifi', 'workspace', 'desk', 'remote', 'laptop'],
    remote: ['wifi', 'workspace', 'desk'],
    wifi: ['internet', 'connectivity'],
    family: ['kid', 'children', 'child', 'spacious'],
    kid: ['family', 'children', 'child'],
    eco: ['sustainable', 'green', 'solar', 'organic', 'compost', 'recycl'],
    sustainable: ['eco', 'green', 'solar'],
    green: ['eco', 'garden', 'nature'],
    nature: ['garden', 'forest', 'green', 'view'],
    romantic: ['couple', 'cozy', 'view', 'private'],
    couple: ['romantic', 'cozy'],
    cozy: ['cosy', 'warm', 'comfortable'],
    luxury: ['premium', 'villa', 'pool', 'spacious'],
    cheap: ['budget', 'affordable', 'value'],
    budget: ['affordable', 'cheap', 'value'],
    airport: ['flight', 'terminal'],
    station: ['metro', 'railway', 'train'],
    clean: ['spotless', 'tidy', 'hygienic'],
    view: ['scenic', 'overlook', 'sunset'],
    pool: ['swim'],
    pet: ['dog', 'cat'],
};

export function expandQuery(tokens) {
    const weighted = new Map();
    for (const t of tokens) weighted.set(t, Math.max(weighted.get(t) ?? 0, 1));
    for (const t of tokens) {
        for (const syn of SYNONYMS[t] ?? []) {
            const s = stem(syn);
            if (!weighted.has(s)) weighted.set(s, 0.45);
        }
    }
    return weighted; // term -> weight
}

/** Split long text into sentences for snippet extraction. */
export function sentences(text = '') {
    return String(text)
        .split(/(?<=[.!?])\s+|\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 12);
}
