import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AgentChat from './components/AgentChat';
import { HiSparkles } from 'react-icons/hi2';
import { FiCpu, FiDatabase, FiZap, FiFilter, FiAlertTriangle, FiRefreshCw, FiInfo } from 'react-icons/fi';
import AskBar from './components/AskBar';
import ListingCard, { ListingCardSkeleton } from './components/ListingCard';
import Seo from './components/Seo';
import { aiService, formatINR } from './services/aiService';

/** Renders model text, turning [n] citations into links to the cited stay. */
function AnswerText({ text, results }) {
    const lines = text.split('\n').filter((l) => l.trim());
    const renderInline = (line, key) =>
        line.split(/(\[\d+\])/g).map((part, i) => {
            const m = part.match(/^\[(\d+)\]$/);
            if (!m) return <React.Fragment key={`${key}-${i}`}>{part.replace(/\*\*/g, '')}</React.Fragment>;
            const r = results[Number(m[1]) - 1];
            if (!r) return <React.Fragment key={`${key}-${i}`}>{part}</React.Fragment>;
            return (
                <Link
                    key={`${key}-${i}`}
                    to={`/listing/${r.listing._id}`}
                    title={r.listing.title}
                    className="mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-md bg-forest-100 px-1 align-[1px] text-[11px] font-bold text-forest-800 transition hover:bg-forest-700 hover:text-white"
                >
                    {m[1]}
                </Link>
            );
        });

    return (
        <div className="space-y-2 text-[15px] leading-relaxed text-ink">
            {lines.map((line, i) =>
                /^\s*[-•*]\s+/.test(line) ? (
                    <p key={i} className="flex gap-2 pl-1">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-clay-500" />
                        <span>{renderInline(line.replace(/^\s*[-•*]\s+/, ''), i)}</span>
                    </p>
                ) : (
                    <p key={i}>{renderInline(line, i)}</p>
                ),
            )}
        </div>
    );
}

function FilterChips({ parsed }) {
    const f = parsed.appliedFilters || {};
    const chips = [
        f.city && `📍 ${f.city}`,
        f.minPrice && `≥ ${formatINR(f.minPrice)}`,
        f.maxPrice && `≤ ${formatINR(f.maxPrice)}`,
        f.minBeds && `${f.minBeds}+ bedrooms`,
        f.guests && `${f.guests} guests`,
        ...(parsed.intents || []).map((i) => ({ eco: '🌱 eco-first', value: '💸 best value', luxury: '✨ premium', rating: '⭐ top rated' }[i])),
        parsed.text && `“${parsed.text}”`,
    ].filter(Boolean);
    if (!chips.length) return null;
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-xs font-medium text-ink-muted"><FiFilter size={12} /> Understood:</span>
            {chips.map((c) => (
                <span key={c} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-ink-soft ring-1 ring-ink/10">{c}</span>
            ))}
        </div>
    );
}

function PipelinePanel({ data }) {
    const t = data.meta.timings;
    const items = [
        { icon: FiCpu, label: 'Answer', value: data.mode === 'ai' ? 'Claude (grounded)' : 'Search-only fallback' },
        { icon: FiDatabase, label: 'Searched', value: `${data.meta.documentsSearched} stays + reviews` },
        { icon: FiZap, label: 'Latency', value: `${t.retrievalMs} ms retrieve · ${t.generationMs} ms answer` },
        { icon: FiRefreshCw, label: 'Cache', value: data.meta.cache === 'HIT' ? 'Hit (instant)' : 'Miss (fresh)' },
    ];
    return (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {items.map(({ icon: Icon, label, value }) => (
                <div key={label} className="rounded-2xl bg-sand-100 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted"><Icon size={11} /> {label}</dt>
                    <dd className="mt-0.5 text-xs font-semibold text-ink">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

function Turn({ turn }) {
    if (turn.status === 'loading') {
        return (
            <div className="space-y-6">
                <UserBubble text={turn.query} />
                <div className="card p-6">
                    <div className="flex items-center gap-3 text-sm text-ink-soft">
                        <span className="grid h-8 w-8 animate-pulse place-items-center rounded-full bg-gradient-to-br from-clay-400 to-clay-600 text-white"><HiSparkles size={14} /></span>
                        Searching stays and guest reviews…
                    </div>
                    <div className="mt-5 space-y-2">
                        <div className="skeleton h-3.5 w-11/12" />
                        <div className="skeleton h-3.5 w-9/12" />
                    </div>
                </div>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2].map((i) => <ListingCardSkeleton key={i} />)}
                </div>
            </div>
        );
    }
    if (turn.status === 'error') {
        return (
            <div className="space-y-6">
                <UserBubble text={turn.query} />
                <div role="alert" className="flex items-start gap-3 rounded-3xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
                    <FiAlertTriangle className="mt-0.5 shrink-0" /> {turn.error}
                </div>
            </div>
        );
    }
    const { data } = turn;
    return (
        <div className="space-y-6">
            <UserBubble text={turn.query} />
            <div className="card space-y-5 p-6 sm:p-7">
                <div className="flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-clay-400 to-clay-600 text-white"><HiSparkles size={16} /></span>
                    <div className="min-w-0 flex-1 pt-1.5">
                        <AnswerText text={data.answer} results={data.results} />
                    </div>
                </div>
                {data.parsed.relaxed?.length > 0 && (
                    <p className="flex items-center gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-xs text-amber-800 ring-1 ring-amber-200">
                        <FiInfo /> No exact match, so we relaxed: {data.parsed.relaxed.join(', ')}.
                    </p>
                )}
                <FilterChips parsed={data.parsed} />
                <PipelinePanel data={data} />
            </div>
            {data.results.length > 0 && (
                <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                    {data.results.map((r, i) => (
                        <ListingCard key={r.listing._id} listing={r.listing} matchScore={r.matchScore} reasons={r.reasons} snippet={r.snippet} index={i} />
                    ))}
                </div>
            )}
        </div>
    );
}

function UserBubble({ text }) {
    return (
        <div className="flex justify-end">
            <p className="max-w-[85%] rounded-3xl rounded-br-lg bg-forest-800 px-5 py-3 text-[15px] text-white shadow-soft">{text}</p>
        </div>
    );
}

export default function ConciergePage() {
    const [params, setParams] = useSearchParams();
    const q = params.get('q') || '';
    const agentMode = params.get('mode') === 'agent';
    const [turns, setTurns] = useState([]);
    const [suggestions, setSuggestions] = useState([]);
    const [aiEnabled, setAiEnabled] = useState(null);
    const abortRef = useRef(null);
    const bottomRef = useRef(null);
    const lastAsked = useRef('');

    useEffect(() => {
        aiService.suggestions().then((d) => {
            setSuggestions(d.suggestions);
            setAiEnabled(d.ai);
        }).catch(() => {});
    }, []);

    const run = useCallback(async (query) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const id = Date.now();
        setTurns((t) => [...t, { id, query, status: 'loading' }]);
        try {
            const data = await aiService.concierge(query, { signal: controller.signal });
            setTurns((t) => t.map((x) => (x.id === id ? { ...x, status: 'done', data } : x)));
        } catch (err) {
            if (err.name === 'AbortError') {
                setTurns((t) => t.filter((x) => x.id !== id));
                return;
            }
            setTurns((t) => t.map((x) => (x.id === id ? { ...x, status: 'error', error: err.message } : x)));
        }
    }, []);

    // The URL is the source of truth, so every search is shareable and indexable.
    useEffect(() => {
        if (q && q !== lastAsked.current) {
            lastAsked.current = q;
            run(q);
        }
    }, [q, run]);

    useEffect(() => {
        if (turns.length) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, [turns.length]);

    const ask = (query) => {
        if (query === q) {
            lastAsked.current = query;
            run(query);
        } else {
            setParams({ q: query });
        }
    };

    return (
        <main className="min-h-screen bg-gradient-to-b from-forest-50/70 via-sand-50 to-sand-50 pb-24 pt-28">
            <Seo
                title={q ? `“${q}”: stays picked by Nest AI` : 'Ask Nest, the AI stay concierge'}
                description="Describe your ideal stay in plain words. Nest searches every listing and guest review, then recommends stays with citations, Eco Scores and fair-price checks."
            />
            <div className="container-page max-w-5xl">
                <div role="tablist" aria-label="Concierge mode" className="mx-auto mb-6 flex w-fit rounded-full bg-white/80 p-1 text-sm font-medium shadow-soft ring-1 ring-ink/5 backdrop-blur">
                    {[[false, 'Search & compare'], [true, 'Plan & book for me']].map(([isAgent, label]) => (
                        <button key={label} role="tab" aria-selected={agentMode === isAgent} onClick={() => setParams(isAgent ? { mode: 'agent' } : {})}
                            className={`rounded-full px-4 py-2 transition ${agentMode === isAgent ? 'bg-forest-800 text-white' : 'text-ink-muted hover:text-ink'}`}>
                            {isAgent && <HiSparkles className="mr-1.5 inline -translate-y-px" />}{label}
                        </button>
                    ))}
                </div>
                {agentMode ? <AgentChat initial={q} /> : <>
                {/\b(book|reserve|hold)\b/i.test(q) && (
                    <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-clay-50 px-5 py-3 text-sm text-clay-900 ring-1 ring-clay-200">
                        <span><HiSparkles className="mr-1.5 inline text-clay-600" />Want Nest to check dates and hold it for you?</span>
                        <button onClick={() => setParams({ mode: 'agent', q })} className="btn-primary !py-2 text-sm">Let Nest book it</button>
                    </div>
                )}
                {turns.length === 0 && (
                    <header className="mx-auto max-w-2xl pt-10 text-center animate-fade-up">
                        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-glow"><HiSparkles size={26} /></span>
                        <h1 className="mt-6 font-display text-4xl font-semibold sm:text-5xl">Where would you like to stay?</h1>
                        <p className="mt-4 text-lg text-ink-soft">Mention a city, a budget, how many of you are going, and the feel you want. Nest searches every listing and what guests said about it.</p>
                    </header>
                )}

                <div className="mt-10 space-y-14">
                    {turns.map((t, i) => (
                        <div key={t.id} ref={i === turns.length - 1 ? bottomRef : undefined} className="scroll-mt-28">
                            <Turn turn={t} />
                        </div>
                    ))}
                </div>

                <div className={`${turns.length ? 'sticky bottom-6 mt-14' : 'mx-auto mt-10 max-w-2xl'} z-10`}>
                    <AskBar onSubmit={ask} loading={turns.at(-1)?.status === 'loading'} autoFocus={!q} size={turns.length ? 'md' : 'lg'} />
                    {turns.length === 0 && (
                        <div className="mt-5 flex flex-wrap justify-center gap-2">
                            {suggestions.map((s) => (
                                <button key={s} onClick={() => ask(s)} className="chip">{s}</button>
                            ))}
                        </div>
                    )}
                    {aiEnabled === false && turns.length === 0 && (
                        <p className="mt-6 text-center text-xs text-ink-muted">AI answers are switched off on this server, so you’ll get search-only results with the same ranking.</p>
                    )}
                </div>
                </>}
            </div>
        </main>
    );
}
