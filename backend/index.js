import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import cron from 'node-cron';
import helmet from 'helmet';
import compression from 'compression';
import mongoose from 'mongoose';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

// Load environment variables before anything reads them
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

const { default: connectDB, isDbReady } = await import('./config/db.js');
const { logger, requestContext } = await import('./lib/logger.js');
const { recordRequest } = await import('./lib/metrics.js');
const { rateLimit } = await import('./lib/rateLimiter.js');
const { cacheResponse } = await import('./lib/cache.js');
const { default: authRoutes } = await import('./routes/authRoutes.js');
const { default: listingRoutes } = await import('./routes/listingRoutes.js');
const { default: bookingRoutes } = await import('./routes/bookingRoutes.js');
const { default: paymentRoutes } = await import('./routes/paymentRoutes.js');
const { default: newsletterRoutes } = await import('./routes/newsletterRoutes.js');
const { default: reviewRoutes } = await import('./routes/reviewRoutes.js');
const { default: statsRoutes } = await import('./routes/statsRoutes.js');
const { default: contactRoutes } = await import('./routes/contactRoutes.js');
const { default: healthRoutes } = await import('./routes/healthRoutes.js');
const { default: aiRoutes } = await import('./routes/aiRoutes.js');
const { default: insightsRoutes } = await import('./routes/insightsRoutes.js');
const { default: seoRoutes } = await import('./routes/seoRoutes.js');
const { default: mediaRoutes } = await import('./routes/mediaRoutes.js');
const { default: radarRoutes } = await import('./routes/radarRoutes.js');
const { default: feedbackRoutes } = await import('./routes/feedbackRoutes.js');
const { default: scoreRoutes } = await import('./routes/scoreRoutes.js');
const { default: checkinRoutes } = await import('./routes/checkinRoutes.js');
const { startMailWorker } = await import('./services/mail/worker.js');
const { startRadarWorker } = await import('./services/radar/worker.js');
const { releaseExpiredHolds, reconcileOpenOrders, retryDueRefunds } = await import('./services/booking/janitor.js');
const { default: setupPassport } = await import('./config/passport.js');
const { beat } = await import('./services/heartbeat.js');
const { getIndex } = await import('./services/search/searchIndex.js');

connectDB();

const app = express();
// Render (and most PaaS) terminate TLS at a proxy; trust it so req.ip is the client IP.
app.set('trust proxy', 1);
const rootDir = path.resolve();

app.use(requestContext({ onFinish: recordRequest }));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());

// Configure CORS for production
const allowedOrigins = [
    'http://localhost:5173', // Local development frontend
    'https://econest.onrender.com', // Production frontend URL
    'https://econest-frontend.onrender.com', // Current production frontend URL
    'https://econest-70qt.onrender.com', // Backend URL (exact URL)
    'https://boulevard.onrender.com', // New Boulevard frontend URL
    'https://boulevard-frontend.onrender.com', // Alternative Boulevard frontend URL
];

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);
        if (!allowedOrigins.includes(origin) && !/\.onrender\.com$/.test(origin)) {
            logger.warn('Unexpected origin', { origin });
        }
        callback(null, true); // Allow all origins for now, but log unexpected ones
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-Id', 'X-Heartbeat-Token'],
    exposedHeaders: ['X-Request-Id', 'X-Cache', 'RateLimit-Limit', 'RateLimit-Remaining', 'Retry-After'],
    credentials: true,
    optionsSuccessStatus: 204
}));

app.use(express.json({ limit: '1mb' }));

// Session setup (required for passport)
if (process.env.MONGODB_URI) {
    app.use(session({
        secret: process.env.SESSION_SECRET || 'econest-secret-key',
        resave: false,
        saveUninitialized: false,
        store: MongoStore.create({
            mongoUrl: process.env.MONGODB_URI,
            ttl: 24 * 60 * 60, // = 1 day
            touchAfter: 24 * 3600 // Only update session once per day
        }),
        cookie: {
            secure: process.env.NODE_ENV === 'production',
            maxAge: 24 * 60 * 60 * 1000 // 24 hours
        }
    }));
}

const passport = setupPassport();
app.use(passport.initialize());
app.use(passport.session());

// Health first: it must answer even while the database is still connecting.
app.use('/api/health', healthRoutes);
app.use('/api/seo', seoRoutes);

// Fail fast with 503 instead of hanging on Mongoose's operation buffer when the DB is down.
app.use('/api', (req, res, next) => {
    if (isDbReady()) return next();
    res.setHeader('Retry-After', 10);
    res.status(503).json({ error: 'Service is warming up. Please retry in a few seconds.' });
});

// Brute-force protection on credential endpoints: 10 attempts, then 1 per 6s.
app.use('/api/auth', rateLimit({ name: 'auth', capacity: 10, refillPerSec: 1 / 6 }), authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/reviews', reviewRoutes);
// Stats are aggregate queries over the whole catalogue: cache them for 5 minutes.
app.use('/api/stats', cacheResponse({ ttlMs: 5 * 60_000 }), statsRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/insights', insightsRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/radar', radarRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/scores', scoreRoutes);
app.use('/api/checkin', checkinRoutes);

app.use((err, req, res, next) => {
    // A malformed id in a URL is a link to nothing, not a server fault
    if (err.name === 'CastError' && err.kind === 'ObjectId') return res.status(404).json({ error: 'Not found', requestId: req.id });
    const status = err.status || (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500);
    if (status >= 500) logger.error('Unhandled error', { reqId: req.id, error: err.message, stack: err.stack });
    res.status(status).json({ error: status >= 500 && process.env.NODE_ENV === 'production' ? 'Server error' : err.message, requestId: req.id });
});

// Every minute: confirm paid orders the browser didn't report, release expired holds, retry refunds.
// Release expired holds every minute. Each release becomes an inventory event
// that Stay Radar turns into an offer for the next guest in line.
cron.schedule('* * * * *', async () => {
    if (!isDbReady()) return;
    try {
        await reconcileOpenOrders();   // paid at Razorpay but the browser never confirmed
        await releaseExpiredHolds();
        await retryDueRefunds();
    } catch (error) {
        logger.error('Error releasing expired holds', { error: error.message });
    }
});

// Hourly: ask guests who checked out today how their stay went; pre check-in reminders; delete old ID images.
cron.schedule('17 * * * *', async () => {
    if (!isDbReady()) return;
    try {
        const { requestStayReviews } = await import('./services/booking/reviewRequests.js');
        await requestStayReviews();
        const checkin = await import('./services/checkin/service.js');
        await checkin.remind();          // pre check-in nudges to guests (48 h out) and hosts (24 h out)
        await checkin.purgeExpired();    // ID images go 30 days after checkout
    } catch (error) {
        logger.error('Error sending review requests', { error: error.message });
    }
});

// In-process heartbeat while the instance is awake (the GitHub Action covers sleeping periods).
cron.schedule('0 3 * * *', async () => {
    if (!isDbReady()) return;
    try {
        await beat({ source: 'cron', note: 'daily in-process heartbeat' });
    } catch (error) {
        logger.error('Heartbeat failed', { error: error.message });
    }
});

// Email outbox delivery. MAIL_WORKER=external when the separate mailer service
// (workers/mailer.js) is deployed; otherwise the API delivers mail itself.
if (process.env.MAIL_WORKER !== 'external') {
    startMailWorker({ intervalMs: 15_000, isReady: isDbReady });
}

// Stay Radar: inline by default; RADAR_WORKER=external when workers/radar.js runs as its own service.
if (process.env.RADAR_WORKER !== 'external') {
    startRadarWorker({ intervalMs: 5_000, isReady: isDbReady });
}

// Warm the search index once the DB is up so the first concierge query is fast.
mongoose.connection.once('connected', () => {
    getIndex().catch(() => {});
});

if (process.env.NODE_ENV === 'production') {
    // Serve static files from the frontend build directory if they exist
    // This is just a fallback - we'll be using separate deployments for frontend and backend
    const frontendBuildPath = path.join(rootDir, '../frontend/dist');
    if (fs.existsSync(frontendBuildPath)) {
        app.use(express.static(frontendBuildPath));
        // Express 5 requires a named wildcard
        app.get('/{*splat}', (req, res) => {
            res.sendFile(path.join(frontendBuildPath, 'index.html'));
        });
    } else {
        // API-only mode
        app.get('/', (req, res) => {
            res.send('Boulevard API is running. Frontend is deployed separately.');
        });
    }
}

const PORT = process.env.PORT || 8000;
const server = app.listen(PORT, () => logger.info('Server running', { port: PORT }));

// Graceful shutdown: Render sends SIGTERM on every deploy. Stop accepting new
// connections, let in-flight requests finish, then close the DB pool.
function shutdown(signal) {
    logger.info('Shutting down', { signal });
    server.close(async () => {
        await mongoose.connection.close().catch(() => {});
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
