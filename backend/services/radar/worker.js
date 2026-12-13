import { claimNext, complete, fail, onPublish } from '../events/bus.js';
import { handleEvent, sweep, metrics } from './engine.js';
import { logger } from '../../lib/logger.js';

/**
 * Consumes inventory events and runs the reconciliation sweep.
 * Inline in the API (default) or as the standalone service (workers/radar.js,
 * with RADAR_WORKER=external on the API).
 */
export function startRadarWorker({ intervalMs = 5000, sweepMs = 5 * 60_000, isReady = () => true, batch = 25 } = {}) {
    let running = false, stopped = false, lastEventAt = null, failures = 0;

    const tick = async () => {
        if (running || stopped || !isReady()) return;
        running = true;
        try {
            for (let i = 0; i < batch; i++) {
                const evt = await claimNext();
                if (!evt) break;
                try {
                    const result = await handleEvent(evt);
                    await complete(evt, result);
                    lastEventAt = new Date().toISOString();
                } catch (err) {
                    failures++;
                    const dead = await fail(evt, err);
                    logger.error('radar.event_failed', { id: String(evt._id), type: evt.type, attempt: evt.attempts, dead, error: err.message });
                }
            }
        } catch (err) {
            logger.error('radar.worker_error', { error: err.message });
        } finally {
            running = false;
        }
    };

    const sweepTick = async () => {
        if (stopped || !isReady()) return;
        try {
            const r = await sweep();
            if (r.expired || r.offers) logger.info('radar.sweep', r);
        } catch (err) {
            logger.error('radar.sweep_failed', { error: err.message });
        }
    };

    const t1 = setInterval(tick, intervalMs); t1.unref?.();
    const t2 = setInterval(sweepTick, sweepMs); t2.unref?.();
    const off = onPublish(() => setTimeout(tick, 50));   // same-process publishes are handled at once
    setTimeout(tick, 1500);
    setTimeout(sweepTick, 10_000);
    logger.info('radar.worker_started', { intervalMs, sweepMs });

    return {
        stop() { stopped = true; clearInterval(t1); clearInterval(t2); off(); },
        status: () => ({ running, lastEventAt, failures, intervalMs, sweepMs, ...metrics }),
        tick,
    };
}
