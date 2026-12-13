/**
 * Stay Radar microservice: turns freed inventory into offers for guests on the
 * waitlist. It talks to the API only through the inventory event log in MongoDB.
 *
 *   node workers/radar.js            (npm run radar)
 *
 * Deploy as its own service and set RADAR_WORKER=external on the API.
 * GET /health for health checks, GET /metrics for counters.
 */
import dotenv from 'dotenv';
dotenv.config();

const { default: http } = await import('node:http');
const { default: mongoose } = await import('mongoose');
const { startRadarWorker } = await import('../services/radar/worker.js');
const { radarStats } = await import('../services/radar/engine.js');
const { eventStats } = await import('../services/events/bus.js');
const { logger } = await import('../lib/logger.js');

if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is required');
    process.exit(1);
}
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
const dbUp = () => mongoose.connection.readyState === 1;
const worker = startRadarWorker({
    intervalMs: Number(process.env.RADAR_POLL_MS || 3000),
    sweepMs: Number(process.env.RADAR_SWEEP_MS || 5 * 60_000),
    isReady: dbUp,
});

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const server = http.createServer(async (req, res) => {
    if (req.url === '/health') return json(res, dbUp() ? 200 : 503, { service: 'radar', db: dbUp() ? 'up' : 'down' });
    if (req.url === '/metrics') {
        return json(res, 200, { service: 'radar', worker: worker.status(), events: await eventStats().catch(() => null), watches: await radarStats().catch(() => null) });
    }
    res.writeHead(404).end();
});
server.listen(Number(process.env.PORT || 8020), () => logger.info('radar.listening', { port: server.address().port }));

const shutdown = async () => { worker.stop(); server.close(); await mongoose.disconnect(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
