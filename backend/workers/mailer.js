/**
 * Mailer microservice: delivers the email outbox, independent of the API.
 *
 *   node workers/mailer.js            (npm run mailer)
 *
 * Deploy it as its own service and set MAIL_WORKER=external on the API so only
 * this process sends. It exposes GET /health for the platform's health checks.
 */
import dotenv from 'dotenv';
dotenv.config();

const { default: http } = await import('node:http');
const { default: mongoose } = await import('mongoose');
const { startMailWorker } = await import('../services/mail/worker.js');
const { outboxStats } = await import('../services/mail/outbox.js');
const { transportInfo } = await import('../services/mail/transport.js');
const { logger } = await import('../lib/logger.js');

if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is required');
    process.exit(1);
}
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
const worker = startMailWorker({ intervalMs: Number(process.env.MAIL_POLL_MS || 5000), isReady: () => mongoose.connection.readyState === 1 });

const server = http.createServer(async (req, res) => {
    if (req.url === '/health') {
        const body = { service: 'mailer', db: mongoose.connection.readyState === 1 ? 'up' : 'down', worker: worker.status(), transport: await transportInfo().catch(() => null), outbox: await outboxStats().catch(() => null) };
        res.writeHead(body.db === 'up' ? 200 : 503, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(body));
    }
    res.writeHead(404).end();
});
server.listen(Number(process.env.PORT || 8010), () => logger.info('mailer.listening', { port: server.address().port }));

const shutdown = async () => { worker.stop(); server.close(); await mongoose.disconnect(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
