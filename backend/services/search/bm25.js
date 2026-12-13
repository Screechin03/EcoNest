import { tokenize } from './text.js';

/**
 * Okapi BM25 inverted index.
 *
 *   score(D, Q) = Σ_q  w_q · IDF(q) · tf(q,D)·(k1+1) / (tf(q,D) + k1·(1 − b + b·|D|/avgdl))
 *
 * Documents are made of weighted fields, e.g. a title counts 3x body text.
 * Field weighting is done by scaling term frequencies, the BM25F approach.
 * Posting lists map term -> Map(docIdx -> weightedTf).
 */
export class BM25Index {
    constructor({ k1 = 1.2, b = 0.75 } = {}) {
        this.k1 = k1;
        this.b = b;
        this.docs = [];        // external ids / payloads
        this.lengths = [];     // weighted document lengths
        this.postings = new Map();
        this.totalLength = 0;
    }

    /**
     * @param {any} payload anything returned back with results
     * @param {Array<{text: string, weight?: number}>} fields
     */
    add(payload, fields) {
        const idx = this.docs.length;
        this.docs.push(payload);
        const tf = new Map();
        let length = 0;
        for (const { text, weight = 1 } of fields) {
            for (const term of tokenize(text)) {
                tf.set(term, (tf.get(term) ?? 0) + weight);
                length += weight;
            }
        }
        this.lengths.push(length);
        this.totalLength += length;
        for (const [term, freq] of tf) {
            if (!this.postings.has(term)) this.postings.set(term, new Map());
            this.postings.get(term).set(idx, freq);
        }
        return idx;
    }

    get size() {
        return this.docs.length;
    }

    idf(term) {
        const n = this.postings.get(term)?.size ?? 0;
        // BM25+ style floor keeps very common terms from going negative
        return Math.log(1 + (this.size - n + 0.5) / (n + 0.5));
    }

    /**
     * @param {Map<string, number>} weightedTerms term -> query weight
     * @returns {Array<{doc: any, score: number, matched: string[]}>}
     */
    search(weightedTerms, { limit = 10, filter } = {}) {
        if (!this.size) return [];
        const avgdl = this.totalLength / this.size || 1;
        const scores = new Map();
        const matched = new Map();

        for (const [term, qWeight] of weightedTerms) {
            const posting = this.postings.get(term);
            if (!posting) continue;
            const idf = this.idf(term);
            for (const [docIdx, tf] of posting) {
                const norm = tf + this.k1 * (1 - this.b + (this.b * this.lengths[docIdx]) / avgdl);
                const s = qWeight * idf * ((tf * (this.k1 + 1)) / norm);
                scores.set(docIdx, (scores.get(docIdx) ?? 0) + s);
                if (!matched.has(docIdx)) matched.set(docIdx, new Set());
                matched.get(docIdx).add(term);
            }
        }

        const results = [];
        for (const [docIdx, score] of scores) {
            const doc = this.docs[docIdx];
            if (filter && !filter(doc)) continue;
            results.push({ doc, score, matched: [...matched.get(docIdx)] });
        }
        results.sort((a, b) => b.score - a.score);
        return results.slice(0, limit);
    }
}
