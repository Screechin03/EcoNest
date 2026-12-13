import Anthropic from '@anthropic-ai/sdk';
import { logger } from '../../lib/logger.js';

/**
 * Thin wrapper around the Claude API with a circuit breaker.
 *
 * The AI features degrade gracefully: if no key is configured, the breaker is
 * open, or a call fails, callers get `null` and fall back to the retrieval-only
 * answer. Search never breaks because the LLM is down.
 *
 * Breaker states: closed -> (N consecutive failures) -> open for COOLDOWN_MS
 * -> half-open (one trial call) -> closed on success / open again on failure.
 */
const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 60_000;

let client = null;
const breaker = { state: 'closed', failures: 0, openedAt: 0, lastError: null };
const usage = { calls: 0, inputTokens: 0, outputTokens: 0, refusals: 0 };

function isConfigured() {
    return Boolean(process.env.ANTHROPIC_API_KEY) && process.env.AI_ENABLED !== 'false';
}

function getClient() {
    if (!client) client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
    return client;
}

function canCall() {
    if (!isConfigured()) return false;
    if (breaker.state === 'open') {
        if (Date.now() - breaker.openedAt < COOLDOWN_MS) return false;
        breaker.state = 'half-open';
    }
    return true;
}

function onSuccess() {
    breaker.state = 'closed';
    breaker.failures = 0;
}

function onFailure(err) {
    breaker.failures++;
    breaker.lastError = err.message;
    if (breaker.state === 'half-open' || breaker.failures >= FAILURE_THRESHOLD) {
        breaker.state = 'open';
        breaker.openedAt = Date.now();
        logger.warn('LLM circuit opened', { failures: breaker.failures, error: err.message });
    }
}

/**
 * @returns {Promise<{text: string, model: string} | null>} null => use fallback
 */
export async function generate({ system, prompt, effort = 'low' }) {
    if (!canCall()) return null;
    try {
        const response = await getClient().beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            system,
            messages: [{ role: 'user', content: prompt }],
            output_config: { effort },
            // If a safety classifier declines, retry server-side on the
            // recommended fallback model instead of returning nothing.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
        });

        usage.calls++;
        usage.inputTokens += response.usage?.input_tokens ?? 0;
        usage.outputTokens += response.usage?.output_tokens ?? 0;

        if (response.stop_reason === 'refusal') {
            usage.refusals++;
            onSuccess(); // the service is healthy; this request just isn't answerable
            return null;
        }
        const text = response.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('')
            .trim();
        onSuccess();
        return text ? { text, model: response.model } : null;
    } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) {
            logger.error('Anthropic authentication failed - check ANTHROPIC_API_KEY');
        } else if (err instanceof Anthropic.RateLimitError) {
            logger.warn('Anthropic rate limited');
        } else {
            logger.error('LLM call failed', { error: err.message });
        }
        onFailure(err);
        return null;
    }
}

/**
 * One raw Messages API turn for the agent's tool loop, behind the same breaker.
 * Returns the full response (content blocks are echoed back unchanged on the
 * next turn), or null when the caller should switch to its rule-based fallback.
 */
export async function createMessage({ system, messages, tools, effort = 'medium' }) {
    if (!canCall()) return null;
    try {
        const response = await getClient().beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            system,
            messages,
            tools,
            output_config: { effort },
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
        }, { timeout: 45_000 });
        usage.calls++;
        usage.inputTokens += response.usage?.input_tokens ?? 0;
        usage.outputTokens += response.usage?.output_tokens ?? 0;
        if (response.stop_reason === 'refusal') usage.refusals++;
        onSuccess();
        return response;
    } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) logger.error('Anthropic authentication failed - check ANTHROPIC_API_KEY');
        else logger.error('LLM agent call failed', { error: err.message });
        onFailure(err);
        return null;
    }
}

export function llmStatus() {
    return {
        configured: isConfigured(),
        model: MODEL,
        breaker: { state: breaker.state, failures: breaker.failures, lastError: breaker.lastError },
        usage,
    };
}
