import Anthropic from '@anthropic-ai/sdk';
import { logger } from '../../lib/logger.js';
import { geminiConfigured, geminiMessage, geminiStatus } from './gemini.js';

/**
 * The AI features' one door to a language model, with graceful degradation.
 *
 * Providers are tried in AI_PROVIDERS order (default "gemini,claude"), skipping
 * any without a key. Each has its own circuit breaker. Gemini answers a 429 by
 * resting that model and trying the next one (see gemini.js); when nothing can
 * answer, callers get null and use their retrieval-only / rule-based fallback,
 * so search and booking never break because a model is down or out of quota.
 *
 * Breaker states: closed -> (N consecutive failures) -> open for COOLDOWN_MS
 * -> half-open (one trial call) -> closed on success / open again on failure.
 */
const CLAUDE_MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const ORDER = (process.env.AI_PROVIDERS || 'gemini,claude').split(',').map((s) => s.trim().toLowerCase());
const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 60_000;

const usage = { calls: 0, inputTokens: 0, outputTokens: 0, refusals: 0, byProvider: {} };
let anthropic = null;
const claudeClient = () => (anthropic ||= new Anthropic({ timeout: 25_000, maxRetries: 1 }));

/** Claude-shaped turn from Claude itself. */
function claudeMessage({ system, messages, tools, effort, timeoutMs }) {
    return claudeClient().beta.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        system,
        messages,
        ...(tools ? { tools } : {}),
        output_config: { effort },
        // If a safety classifier declines, retry server-side on the recommended fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
    }, { timeout: timeoutMs });
}

const PROVIDERS = {
    gemini: {
        configured: () => geminiConfigured() && process.env.AI_ENABLED !== 'false',
        // Thinking off for one-shot answers (cheaper, faster); on for the agent's tool use.
        turn: ({ system, messages, tools, timeoutMs }) => geminiMessage({ system, messages, tools, thinking: Boolean(tools), timeoutMs }),
        status: geminiStatus,
    },
    claude: {
        configured: () => Boolean(process.env.ANTHROPIC_API_KEY) && process.env.AI_ENABLED !== 'false',
        turn: claudeMessage,
        status: () => ({ configured: PROVIDERS.claude.configured(), model: CLAUDE_MODEL }),
    },
};
const breakers = Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, { state: 'closed', failures: 0, openedAt: 0, lastError: null }]));

function canCall(name) {
    const b = breakers[name];
    if (b.state === 'open') {
        if (Date.now() - b.openedAt < COOLDOWN_MS) return false;
        b.state = 'half-open';
    }
    return true;
}
function onFailure(name, err) {
    const b = breakers[name];
    b.failures++;
    b.lastError = err.message;
    if (b.state === 'half-open' || b.failures >= FAILURE_THRESHOLD) {
        b.state = 'open';
        b.openedAt = Date.now();
        logger.warn('LLM circuit opened', { provider: name, failures: b.failures, error: err.message });
    }
}

const active = () => ORDER.filter((p) => PROVIDERS[p]?.configured());

async function turn(args) {
    for (const name of active()) {
        if (!canCall(name)) continue;
        try {
            const response = await PROVIDERS[name].turn(args);
            if (!response) continue; // every model out of quota: not a fault, try the next provider
            breakers[name].state = 'closed';
            breakers[name].failures = 0;
            usage.calls++;
            usage.byProvider[name] = (usage.byProvider[name] || 0) + 1;
            usage.inputTokens += response.usage?.input_tokens ?? 0;
            usage.outputTokens += response.usage?.output_tokens ?? 0;
            if (response.stop_reason === 'refusal') usage.refusals++;
            return response;
        } catch (err) {
            if (err instanceof Anthropic.AuthenticationError || err.status === 401 || err.status === 403) logger.error(`${name} authentication failed - check its API key`);
            else if (err instanceof Anthropic.RateLimitError) logger.warn('Anthropic rate limited');
            else logger.error('LLM call failed', { provider: name, error: err.message });
            onFailure(name, err);
        }
    }
    return null;
}

/**
 * @returns {Promise<{text: string, model: string} | null>} null => use fallback
 */
export async function generate({ system, prompt, effort = 'low' }) {
    const response = await turn({ system, messages: [{ role: 'user', content: prompt }], effort, timeoutMs: 25_000 });
    if (!response || response.stop_reason === 'refusal') return null; // refusal: this request just isn't answerable
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    return text ? { text, model: response.model } : null;
}

/**
 * One Messages-API-shaped turn for the agent's tool loop. Content blocks are
 * echoed back unchanged on the next turn; null => rule-based fallback.
 */
export function createMessage({ system, messages, tools, effort = 'medium' }) {
    return turn({ system, messages, tools, effort, timeoutMs: 45_000 });
}

export function llmStatus() {
    const order = active();
    return {
        configured: order.length > 0,
        order,
        model: order[0] === 'gemini' ? geminiStatus().models[0]?.model : order[0] === 'claude' ? CLAUDE_MODEL : null,
        providers: Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, { ...PROVIDERS[p].status(), breaker: { state: breakers[p].state, failures: breakers[p].failures, lastError: breakers[p].lastError } }])),
        usage,
    };
}
