/**
 * Token-bucket rate limiter (per client key, in memory).
 *
 * Each client gets a bucket of `capacity` tokens that refills continuously at
 * `refillPerSec`. A request costs one token; an empty bucket means 429.
 * Unlike a fixed window it allows short bursts while bounding the sustained
 * rate, which suits human traffic (a burst of clicks, then nothing).
 *
 * Emits the IETF draft `RateLimit-*` headers plus `Retry-After` on 429.
 */
export class TokenBucketLimiter {
    constructor({ capacity = 30, refillPerSec = 0.5, maxKeys = 10_000 } = {}) {
        this.capacity = capacity;
        this.refillPerSec = refillPerSec;
        this.maxKeys = maxKeys;
        this.buckets = new Map();
    }

    take(key, now = Date.now()) {
        let bucket = this.buckets.get(key);
        if (!bucket) {
            bucket = { tokens: this.capacity, updatedAt: now };
            if (this.buckets.size >= this.maxKeys) {
                // shed the oldest key so memory stays bounded under a spray of IPs
                this.buckets.delete(this.buckets.keys().next().value);
            }
        } else {
            const elapsedSec = (now - bucket.updatedAt) / 1000;
            bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSec * this.refillPerSec);
            bucket.updatedAt = now;
            this.buckets.delete(key); // re-insert to keep LRU order
        }
        this.buckets.set(key, bucket);

        if (bucket.tokens >= 1) {
            bucket.tokens -= 1;
            return { allowed: true, remaining: Math.floor(bucket.tokens), retryAfterSec: 0 };
        }
        const retryAfterSec = Math.ceil((1 - bucket.tokens) / this.refillPerSec);
        return { allowed: false, remaining: 0, retryAfterSec };
    }
}

export function rateLimit({ capacity, refillPerSec, name = 'default', keyFn } = {}) {
    const limiter = new TokenBucketLimiter({ capacity, refillPerSec });
    return (req, res, next) => {
        const key = keyFn ? keyFn(req) : req.ip;
        const result = limiter.take(`${name}:${key}`);
        res.setHeader('RateLimit-Limit', capacity);
        res.setHeader('RateLimit-Remaining', result.remaining);
        if (!result.allowed) {
            res.setHeader('Retry-After', result.retryAfterSec);
            return res.status(429).json({
                error: 'Too many requests. Please slow down.',
                retryAfterSec: result.retryAfterSec,
            });
        }
        next();
    };
}
