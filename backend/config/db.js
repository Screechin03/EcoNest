import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { logger } from '../lib/logger.js';

// Standalone scripts (seeders, heartbeat) import this module directly, so load .env here too.
dotenv.config();

/**
 * Connects with exponential backoff instead of exiting on the first failure.
 *
 * Why: a free-tier Atlas cluster that was paused, or a cold network path,
 * often fails the first attempt. Exiting made Render mark the whole deploy as
 * failed; retrying keeps the process up (liveness OK) while /api/health/ready
 * reports the database as unavailable until the connection lands.
 */
const MAX_DELAY_MS = 30_000;

const connectDB = async (attempt = 1) => {
    if (!process.env.MONGODB_URI) {
        logger.error('MONGODB_URI is not set; the API will run without a database');
        return;
    }
    try {
        await mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 10_000,
            maxPoolSize: 10,
        });
        logger.info('MongoDB connected', { attempt });
    } catch (err) {
        const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** (attempt - 1));
        logger.error('MongoDB connection failed', { attempt, retryInMs: delay, error: err.message });
        setTimeout(() => connectDB(attempt + 1), delay).unref();
    }
};

mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

export const isDbReady = () => mongoose.connection.readyState === 1;

export default connectDB;
