import crypto from 'node:crypto';

/**
 * Google Gemini over REST, shaped like the Claude responses the rest of the AI
 * code expects, so the agent loop and its stored history stay in one format.
 *
 * Quota: free-tier limits are per project and per model. A 429 carries a
 * RetryInfo delay; that model rests until then and the next model in
 * GEMINI_MODELS is tried. When all of them are resting, callers get null and
 * fall back (to Claude if configured, else the rule-based answer).
 */
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODELS = (process.env.GEMINI_MODELS || 'gemini-flash-latest,gemini-flash-lite-latest').split(',').map((s) => s.trim()).filter(Boolean);
const resting = new Map(); // model -> epoch ms when it may be called again
const signatures = new Map(); // tool_use id -> Gemini thoughtSignature, echoed back on the next turn
const stats = { calls: 0, rateLimited: 0, inputTokens: 0, outputTokens: 0 };

export class GeminiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
}

export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);
export const geminiStatus = () => ({
    configured: geminiConfigured(),
    models: MODELS.map((m) => ({ model: m, restingForSeconds: Math.max(0, Math.round(((resting.get(m) || 0) - Date.now()) / 1000)) })),
    ...stats,
});

const SCHEMA_KEYS = new Set(['type', 'description', 'enum', 'properties', 'required', 'items', 'minimum', 'maximum', 'nullable', 'format']);
function toSchema(s) {
    if (!s || typeof s !== 'object') return s;
    const out = {};
    for (const [k, v] of Object.entries(s)) {
        if (!SCHEMA_KEYS.has(k)) continue;
        if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([p, ps]) => [p, toSchema(ps)]));
        else if (k === 'items') out.items = toSchema(v);
        else out[k] = v;
    }
    return out;
}

/** Claude-format messages -> Gemini contents. */
function toContents(messages) {
    const names = new Map(); // tool_use id -> tool name, for functionResponse
    const contents = [];
    for (const m of messages) {
        const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content || [];
        const parts = [];
        for (const b of blocks) {
            if (b.type === 'text' && b.text) parts.push({ text: b.text });
            else if (b.type === 'tool_use') {
                names.set(b.id, b.name);
                const part = { functionCall: { name: b.name, args: b.input || {} } };
                if (signatures.has(b.id)) part.thoughtSignature = signatures.get(b.id);
                parts.push(part);
            } else if (b.type === 'tool_result') {
                let response;
                try { response = JSON.parse(typeof b.content === 'string' ? b.content : JSON.stringify(b.content)); } catch { response = { text: String(b.content) }; }
                if (typeof response !== 'object' || Array.isArray(response) || response === null) response = { result: response };
                parts.push({ functionResponse: { name: names.get(b.tool_use_id) || 'tool', response: b.is_error ? { error: response } : response } });
            }
            // thinking and other Claude-only blocks are skipped
        }
        if (parts.length) contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts });
    }
    return contents;
}

function retryDelayMs(body) {
    const info = body?.error?.details?.find((d) => String(d['@type']).endsWith('RetryInfo'));
    const secs = parseFloat(String(info?.retryDelay || '').replace('s', ''));
    return Number.isFinite(secs) ? secs * 1000 : 60_000;
}

async function call(model, body, timeoutMs) {
    const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
        stats.rateLimited++;
        resting.set(model, Date.now() + retryDelayMs(data));
        return { rateLimited: true };
    }
    if (!res.ok) throw new GeminiError(`Gemini ${model}: ${res.status} ${data?.error?.message || ''}`.trim(), res.status);
    return { data };
}

/**
 * One Claude-shaped turn: { content, stop_reason, model, usage }.
 * Returns null when every model is resting after a 429.
 */
export async function geminiMessage({ system, messages, tools, maxTokens = 4096, thinking = true, timeoutMs = 45_000 }) {
    const body = {
        contents: toContents(messages),
        generationConfig: { maxOutputTokens: maxTokens, ...(thinking ? {} : { thinkingConfig: { thinkingBudget: 0 } }) },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (tools?.length) body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: toSchema(t.input_schema) })) }];

    for (const model of MODELS) {
        if ((resting.get(model) || 0) > Date.now()) continue;
        const out = await call(model, body, timeoutMs);
        if (out.rateLimited) continue;
        const { data } = out;
        stats.calls++;
        stats.inputTokens += data.usageMetadata?.promptTokenCount ?? 0;
        stats.outputTokens += data.usageMetadata?.candidatesTokenCount ?? 0;

        const cand = data.candidates?.[0];
        if (!cand || data.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(cand.finishReason)) {
            return { content: [], stop_reason: 'refusal', model, usage: {} };
        }
        const content = [];
        for (const p of cand.content?.parts || []) {
            if (p.thought) continue;
            if (p.functionCall) {
                const id = `gm_${crypto.randomUUID()}`;
                if (p.thoughtSignature) {
                    signatures.set(id, p.thoughtSignature);
                    if (signatures.size > 500) signatures.delete(signatures.keys().next().value);
                }
                content.push({ type: 'tool_use', id, name: p.functionCall.name, input: p.functionCall.args || {} });
            } else if (p.text) content.push({ type: 'text', text: p.text });
        }
        const stop_reason = content.some((b) => b.type === 'tool_use') ? 'tool_use' : cand.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn';
        return { content, stop_reason, model, usage: { input_tokens: data.usageMetadata?.promptTokenCount, output_tokens: data.usageMetadata?.candidatesTokenCount } };
    }
    return null;
}
