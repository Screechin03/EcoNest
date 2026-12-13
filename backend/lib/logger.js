import { randomUUID } from 'crypto';

/**
 * Minimal structured (JSON-lines) logger.
 * JSON logs are what Render / Datadog / Loki etc. index best, and every line
 * carries the request id so one request can be traced across log lines.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const minLevel = LEVELS[process.env.LOG_LEVEL] ?? (process.env.NODE_ENV === 'production' ? LEVELS.info : LEVELS.debug);

function write(level, msg, fields = {}) {
    if (LEVELS[level] < minLevel) return;
    const line = { ts: new Date().toISOString(), level, msg, ...fields };
    const out = JSON.stringify(line);
    if (level === 'error' || level === 'warn') console.error(out);
    else console.log(out);
}

export const logger = {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
};

/**
 * Assigns every request an id (honouring an upstream X-Request-Id) and logs
 * one access line when the response finishes.
 */
export function requestContext({ onFinish } = {}) {
    return (req, res, next) => {
        const incoming = req.headers['x-request-id'];
        req.id = typeof incoming === 'string' && incoming.length <= 64 ? incoming : randomUUID();
        res.setHeader('X-Request-Id', req.id);
        const start = process.hrtime.bigint();

        res.on('finish', () => {
            const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
            // Express exposes the matched route pattern, which keeps metric cardinality low
            const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.baseUrl || req.path;
            onFinish?.({ method: req.method, route, status: res.statusCode, durationMs });
            if (req.path.startsWith('/api/health')) return; // keep heartbeat noise out of logs
            logger.info('request', {
                reqId: req.id,
                method: req.method,
                path: req.originalUrl,
                status: res.statusCode,
                ms: Math.round(durationMs),
            });
        });
        next();
    };
}
