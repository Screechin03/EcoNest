/**
 * In-process LRU cache with per-entry TTL and request coalescing.
 *
 * - LRU: a Map keeps insertion order, so re-inserting on read moves a key to
 *   the "most recent" end and the first key is always the eviction candidate.
 * - TTL: entries expire lazily on read; no timers to leak.
 * - Coalescing ("single-flight"): if 50 requests miss the same key at once,
 *   only one loader runs and the other 49 await the same promise. This stops
 *   a cache stampede against MongoDB when a hot key expires.
 *
 * In a multi-instance deployment this layer would sit in front of a shared
 * Redis; the interface (get/set/wrap/invalidate) is deliberately the same.
 */
export class LRUCache {
    constructor({ max = 500, ttlMs = 60_000, name = 'cache' } = {}) {
        this.max = max;
        this.ttlMs = ttlMs;
        this.name = name;
        this.store = new Map();
        this.inflight = new Map();
        this.stats = { hits: 0, misses: 0, evictions: 0, coalesced: 0 };
    }

    get(key) {
        const entry = this.store.get(key);
        if (!entry) {
            this.stats.misses++;
            return undefined;
        }
        if (entry.expiresAt <= Date.now()) {
            this.store.delete(key);
            this.stats.misses++;
            return undefined;
        }
        // refresh recency
        this.store.delete(key);
        this.store.set(key, entry);
        this.stats.hits++;
        return entry.value;
    }

    set(key, value, ttlMs = this.ttlMs) {
        if (this.store.has(key)) this.store.delete(key);
        this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
        while (this.store.size > this.max) {
            const oldest = this.store.keys().next().value;
            this.store.delete(oldest);
            this.stats.evictions++;
        }
    }

    /** Returns cached value or runs loader once (even under concurrency). */
    async wrap(key, loader, ttlMs = this.ttlMs) {
        const cached = this.get(key);
        if (cached !== undefined) return { value: cached, hit: true };

        if (this.inflight.has(key)) {
            this.stats.coalesced++;
            return { value: await this.inflight.get(key), hit: true };
        }

        const promise = (async () => {
            try {
                const value = await loader();
                this.set(key, value, ttlMs);
                return value;
            } finally {
                this.inflight.delete(key);
            }
        })();
        this.inflight.set(key, promise);
        return { value: await promise, hit: false };
    }

    /** Drop every key starting with prefix (or everything when omitted). */
    invalidate(prefix = '') {
        let n = 0;
        for (const key of this.store.keys()) {
            if (key.startsWith(prefix)) {
                this.store.delete(key);
                n++;
            }
        }
        return n;
    }

    snapshot() {
        const total = this.stats.hits + this.stats.misses;
        return {
            name: this.name,
            size: this.store.size,
            max: this.max,
            ...this.stats,
            hitRate: total ? +(this.stats.hits / total).toFixed(3) : 0,
        };
    }
}

// Shared caches, sized for a 512MB free-tier instance.
export const apiCache = new LRUCache({ name: 'api', max: 300, ttlMs: 5 * 60_000 });
export const aiCache = new LRUCache({ name: 'ai', max: 200, ttlMs: 30 * 60_000 });

/**
 * Express middleware: caches JSON GET responses by URL.
 * Adds X-Cache: HIT|MISS so the behaviour is observable from the browser.
 */
export function cacheResponse({ ttlMs, cache = apiCache, keyPrefix = 'http:' } = {}) {
    return (req, res, next) => {
        if (req.method !== 'GET') return next();
        const key = keyPrefix + req.originalUrl;
        const cached = cache.get(key);
        if (cached !== undefined) {
            res.setHeader('X-Cache', 'HIT');
            return res.status(cached.status).json(cached.body);
        }
        res.setHeader('X-Cache', 'MISS');
        const originalJson = res.json.bind(res);
        res.json = (body) => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
                cache.set(key, { status: res.statusCode, body }, ttlMs);
            }
            return originalJson(body);
        };
        next();
    };
}
