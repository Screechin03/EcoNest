import { processDue, onEnqueue } from './outbox.js';
import { logger } from '../../lib/logger.js';

/**
 * Polls the outbox, and wakes immediately when this process enqueues mail.
 * Runs inline in the API (MAIL_WORKER=inline, the default) or as the separate
 * mailer service (workers/mailer.js) with MAIL_WORKER=external on the API.
 */
export function startMailWorker({ intervalMs = 15_000, isReady = () => true } = {}) {
    let running = false;
    let stopped = false;
    let lastRun = null;

    const tick = async () => {
        if (running || stopped || !isReady()) return;
        running = true;
        try {
            const tally = await processDue();
            lastRun = { at: new Date().toISOString(), ...tally };
        } catch (err) {
            logger.error('mail.worker_error', { error: err.message });
        } finally {
            running = false;
        }
    };

    const timer = setInterval(tick, intervalMs);
    timer.unref?.();
    const off = onEnqueue(() => setTimeout(tick, 50));
    setTimeout(tick, 1000);
    logger.info('mail.worker_started', { intervalMs });

    return {
        stop() { stopped = true; clearInterval(timer); off(); },
        status: () => ({ running, lastRun, intervalMs }),
        tick,
    };
}
