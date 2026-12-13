/**
 * Lightweight in-process metrics: request counts and latency percentiles per
 * route, kept in a fixed-size ring buffer so memory never grows.
 * Exposed at GET /api/health/metrics.
 */
const WINDOW = 200; // samples kept per route

const routes = new Map();
const startedAt = Date.now();

export function recordRequest({ method, route, status, durationMs }) {
    const key = `${method} ${route}`;
    let r = routes.get(key);
    if (!r) {
        r = { count: 0, errors: 0, samples: new Float64Array(WINDOW), idx: 0, filled: 0 };
        routes.set(key, r);
    }
    r.count++;
    if (status >= 500) r.errors++;
    r.samples[r.idx] = durationMs;
    r.idx = (r.idx + 1) % WINDOW;
    r.filled = Math.min(r.filled + 1, WINDOW);
}

function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return +sorted[i].toFixed(1);
}

export function metricsSnapshot() {
    const out = {};
    for (const [key, r] of routes) {
        const sorted = Array.from(r.samples.slice(0, r.filled)).sort((a, b) => a - b);
        out[key] = {
            count: r.count,
            errors: r.errors,
            p50: percentile(sorted, 50),
            p95: percentile(sorted, 95),
            p99: percentile(sorted, 99),
        };
    }
    return {
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        routes: out,
    };
}
