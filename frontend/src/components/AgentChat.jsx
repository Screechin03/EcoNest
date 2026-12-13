import { useEffect, useRef, useState } from 'react';
import Countdown from './Countdown';
import { Link } from 'react-router-dom';
import { FiSearch, FiCalendar, FiBookOpen, FiLock, FiCheck, FiX, FiClock, FiStar, FiChevronDown, FiLogIn } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import { API_URL } from '../config';
import { formatINR } from '../services/aiService';
import AskBar from './AskBar';

const SESSION_KEY = 'nest-agent-session';
const HISTORY_KEY = 'nest-agent-history';
const STARTERS = [
    'Book a quiet stay in Delhi under ₹8,000 from 20 to 23 Dec',
    'I’m travelling solo: book a single room in Mumbai under ₹3,000 next weekend',
    'Family of 4 in Bangalore this weekend, best eco score under ₹7k',
];
const TOOL_ICON = { search_stays: FiSearch, check_availability: FiCalendar, get_stay_details: FiBookOpen, hold_booking: FiLock };

async function send(message, sessionId) {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/ai/agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ message, sessionId: sessionId || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) throw new Error(`Easy there! Try again in ${data.retryAfterSec ?? 'a few'} seconds.`);
    if (res.status === 503) throw new Error('Our servers are waking up. Please try again in a few seconds.');
    if (!res.ok) throw new Error(data.error || 'Nest hit a snag. Please try again.');
    return data;
}

function Steps({ steps }) {
    const [open, setOpen] = useState(false);
    if (!steps?.length) return null;
    return (
        <div className="mt-4">
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink">
                <FiChevronDown className={`transition ${open ? 'rotate-180' : ''}`} /> What Nest did ({steps.length} step{steps.length > 1 ? 's' : ''})
            </button>
            {open && (
                <ol className="mt-3 space-y-2 border-l border-ink/10 pl-4">
                    {steps.map((s, i) => {
                        const Icon = TOOL_ICON[s.tool] || HiSparkles;
                        return (
                            <li key={i} className="relative text-sm text-ink-soft">
                                <span className={`absolute -left-[25px] top-0.5 grid h-4 w-4 place-items-center rounded-full ${s.ok ? 'bg-forest-100 text-forest-700' : 'bg-red-100 text-red-600'}`}>
                                    {s.ok ? <FiCheck size={10} /> : <FiX size={10} />}
                                </span>
                                <span className="inline-flex items-center gap-1.5"><Icon className="text-ink-muted" size={13} /> {s.summary}</span>
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
}

function StayCards({ card }) {
    if (!card.stays?.length) return null;
    return (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {card.stays.slice(0, 4).map((s, i) => (
                <Link key={s.id} to={`/listing/${s.id}`} className="group flex gap-3 rounded-2xl bg-white p-2.5 ring-1 ring-ink/5 transition hover:shadow-soft hover:ring-forest-200">
                    <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-sand-100">
                        {s.image && <img src={s.image} alt="" className="h-full w-full object-cover transition group-hover:scale-105" loading="lazy" />}
                        <span className="absolute left-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-forest-900/80 text-[11px] font-semibold text-white">{i + 1}</span>
                    </div>
                    <div className="min-w-0 py-0.5">
                        <p className="truncate font-medium">{s.title}</p>
                        <p className="truncate text-xs text-ink-muted">{s.city} · {s.beds} bed{s.beds > 1 ? 's' : ''}{s.rating ? <> · <FiStar className="inline" size={10} /> {s.rating}</> : null}</p>
                        <p className="mt-1 text-sm">
                            <strong>{formatINR(s.nightly ?? s.price)}</strong><span className="text-ink-muted"> /night{s.bookingType === 'room' ? ' · room' : ''}</span>
                        </p>
                        {s.total && <p className="text-xs text-ink-muted">{formatINR(s.total)} for {s.nights} night{s.nights > 1 ? 's' : ''}</p>}
                    </div>
                </Link>
            ))}
        </div>
    );
}

function HoldCard({ hold }) {
    return (
        <div className="mt-4 overflow-hidden rounded-3xl bg-white ring-2 ring-forest-600/70 shadow-lift">
            <div className="flex flex-col sm:flex-row">
                {hold.image && <img src={hold.image} alt="" className="h-36 w-full object-cover sm:h-auto sm:w-44" />}
                <div className="flex-1 p-5">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-forest-700"><FiLock /> Held for you</p>
                    <p className="mt-1 font-display text-xl font-semibold">{hold.title}</p>
                    <p className="text-sm text-ink-muted">{hold.city} · {hold.checkIn} → {hold.checkOut} · {hold.type === 'room' ? `${hold.rooms} room (co-living)` : 'Entire home'}</p>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className="font-display text-2xl font-semibold">{formatINR(hold.total)}</p>
                            <p className="flex items-center gap-1 text-xs text-clay-700"><FiClock /> Hold ends in <Countdown until={hold.holdExpiresAt} /></p>
                        </div>
                        <Link to={hold.checkoutUrl} className="btn-primary">Review &amp; pay</Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

function AgentTurn({ turn }) {
    if (turn.role === 'user') {
        return <div className="flex justify-end"><p className="max-w-[85%] rounded-3xl rounded-br-lg bg-forest-800 px-5 py-3 text-[15px] text-white shadow-soft">{turn.text}</p></div>;
    }
    return (
        <div className="flex gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-clay-400 to-clay-600 text-white"><HiSparkles /></span>
            <div className="min-w-0 flex-1">
                {turn.loading ? (
                    <div className="flex items-center gap-2 rounded-3xl rounded-tl-lg bg-white px-5 py-4 text-sm text-ink-muted ring-1 ring-ink/5">
                        <span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-forest-500" style={{ animationDelay: `${i * 120}ms` }} />)}</span>
                        Searching, checking dates and prices…
                    </div>
                ) : (
                    <div className={`rounded-3xl rounded-tl-lg px-5 py-4 ring-1 ${turn.error ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-white ring-ink/5'}`}>
                        <p className="whitespace-pre-line text-[15px] leading-relaxed">{turn.text}</p>
                        {turn.needsLogin && (
                            <Link to="/login" state={{ from: '/concierge?mode=agent' }} className="btn-primary mt-4"><FiLogIn /> Sign in to book</Link>
                        )}
                        {turn.cards?.map((c, i) => (c.type === 'hold' ? <HoldCard key={i} hold={c.hold} /> : <StayCards key={i} card={c} />))}
                        <Steps steps={turn.steps} />
                        {turn.mode && (
                            <p className="mt-3 text-[11px] text-ink-muted">{turn.mode === 'ai' ? `Planned by Claude${turn.model ? ` (${turn.model})` : ''}` : 'Rule-based planner (AI is off on this server)'} · {turn.ms} ms</p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

/**
 * The booking agent: a multi-step chat that searches, checks availability,
 * compares and holds stays. Payment always stays with the guest.
 */
export default function AgentChat({ initial = '' }) {
    const [sessionId, setSessionId] = useState(() => sessionStorage.getItem(SESSION_KEY));
    const [turns, setTurns] = useState(() => { try { return JSON.parse(sessionStorage.getItem(HISTORY_KEY)) || []; } catch { return []; } });
    const busy = turns.at(-1)?.loading;
    const endRef = useRef(null);

    useEffect(() => { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(turns.filter((t) => !t.loading).slice(-30))); }, [turns]);
    useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns.length]);

    const ask = async (text) => {
        if (!text.trim() || busy) return;
        setTurns((t) => [...t, { role: 'user', text }, { role: 'agent', loading: true }]);
        try {
            const d = await send(text, sessionId);
            if (d.sessionId !== sessionId) { setSessionId(d.sessionId); sessionStorage.setItem(SESSION_KEY, d.sessionId); }
            setTurns((t) => [...t.slice(0, -1), { role: 'agent', text: d.reply, steps: d.steps, cards: d.cards, needsLogin: d.needsLogin, mode: d.mode, model: d.model, ms: d.ms }]);
        } catch (e) {
            setTurns((t) => [...t.slice(0, -1), { role: 'agent', text: e.message, error: true }]);
        }
    };

    // Arriving with ?q= (e.g. "Let Nest book it" from search): send it once
    const sentInitial = useRef(false);
    useEffect(() => {
        if (initial && !sentInitial.current && !turns.some((t) => t.role === 'user' && t.text === initial)) {
            sentInitial.current = true;
            ask(initial);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initial]);

    const reset = () => { setTurns([]); setSessionId(null); sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(HISTORY_KEY); };

    return (
        <div>
            {turns.length === 0 ? (
                <header className="mx-auto max-w-2xl pt-6 text-center animate-fade-up">
                    <h1 className="font-display text-4xl font-semibold sm:text-5xl">Tell Nest what to book.</h1>
                    <p className="mt-4 text-lg text-ink-soft">Nest searches, checks dates and prices, compares options and holds the best one for you. You review and pay. Nothing is charged without you.</p>
                </header>
            ) : (
                <div className="space-y-6">
                    {turns.map((t, i) => <AgentTurn key={i} turn={t} />)}
                    <div ref={endRef} />
                </div>
            )}
            <div className={`${turns.length ? 'sticky bottom-6 mt-10' : 'mx-auto mt-10 max-w-2xl'} z-10`}>
                <AskBar onSubmit={ask} loading={busy} autoFocus size={turns.length ? 'md' : 'lg'} />
                {turns.length === 0 ? (
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                        {STARTERS.map((s) => <button key={s} onClick={() => ask(s)} className="chip">{s}</button>)}
                    </div>
                ) : (
                    <p className="mt-2 text-center"><button onClick={reset} className="text-xs text-ink-muted underline underline-offset-2 hover:text-ink">Start a new conversation</button></p>
                )}
            </div>
        </div>
    );
}
