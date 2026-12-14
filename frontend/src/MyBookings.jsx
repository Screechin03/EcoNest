import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiCheck, FiClock } from 'react-icons/fi';
import Seo from './components/Seo';
import AccountTabs from './components/AccountTabs';
import { DAY, fmt, range, nights, what, place, useApi, useNow, Photo, CancelControl } from './components/trip';
import { formatINR } from './services/aiService';

const ASPECTS = [
    ['cleanliness', 'Cleanliness'], ['accuracy', 'Matched the listing'], ['checkIn', 'Check-in'], ['communication', 'Host communication'],
    ['location', 'Location'], ['utilities', 'Amenities worked'], ['value', 'Value for money'],
];
const ISSUES = [
    ['noise', 'Noise'], ['cleanliness', 'Not clean'], ['wifi', 'Wifi'], ['water', 'Water'], ['power', 'Power cuts'], ['ac', 'AC'],
    ['safety', 'Safety'], ['access', 'Getting in'], ['pests', 'Pests'], ['not_as_described', 'Not as described'], ['host', 'Host'], ['other', 'Other'],
];

function Feedback({ booking, api, onDone }) {
    const [ratings, setRatings] = useState({});
    const [wouldReturn, setWouldReturn] = useState(null);
    const [issues, setIssues] = useState([]);
    const [note, setNote] = useState('');
    const [state, setState] = useState({ status: 'idle', error: '' });
    const submit = async (e) => {
        e.preventDefault();
        setState({ status: 'sending', error: '' });
        try {
            await api('/feedback', { method: 'POST', body: JSON.stringify({ booking: booking._id, ratings, wouldReturn: wouldReturn ?? undefined, issues, note: note.trim() || undefined }) });
            onDone(booking._id);
        } catch (err) { setState({ status: 'error', error: err.message }); }
    };
    return (
        <form onSubmit={submit} className="mt-4 rounded-xl border border-ink/10 bg-white p-4 sm:p-6">
            <p className="text-sm leading-relaxed text-ink-soft">Private: your note is never shown to the host or other guests. Ratings count anonymously toward the home’s Fidelity score.</p>
            <fieldset className="mt-5">
                <legend className="sr-only">Ratings, 1 to 5</legend>
                <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                    {ASPECTS.map(([k, label]) => (
                        <div key={k} className="flex items-center justify-between gap-3">
                            <span className="text-[14px] text-ink">{label}</span>
                            <div className="flex shrink-0 overflow-hidden rounded-md border border-ink/15" role="radiogroup" aria-label={label}>
                                {[1, 2, 3, 4, 5].map((n) => (
                                    <button key={n} type="button" role="radio" aria-checked={ratings[k] === n} aria-label={`${n} of 5`}
                                        onClick={() => setRatings((r) => ({ ...r, [k]: r[k] === n ? undefined : n }))}
                                        className={`h-9 w-9 border-l border-ink/10 text-sm num transition first:border-l-0 sm:h-8 sm:w-8 ${ratings[k] >= n ? 'bg-ink text-white' : 'bg-white text-ink-soft hover:bg-sand-100'}`}>
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </fieldset>
            <div className="mt-5 flex flex-wrap items-center gap-3">
                <span className="text-[14px] text-ink">Would you stay again?</span>
                {[[true, 'Yes'], [false, 'No']].map(([v, l]) => (
                    <button key={l} type="button" aria-pressed={wouldReturn === v} onClick={() => setWouldReturn(wouldReturn === v ? null : v)}
                        className={`rounded-full border px-4 py-1.5 text-sm transition ${wouldReturn === v ? 'border-ink bg-ink text-white' : 'border-ink/20 text-ink-soft hover:border-ink'}`}>{l}</button>
                ))}
            </div>
            <div className="mt-5">
                <p className="text-[14px] text-ink">Anything go wrong?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                    {ISSUES.map(([k, l]) => {
                        const on = issues.includes(k);
                        return <button key={k} type="button" aria-pressed={on} onClick={() => setIssues((xs) => (on ? xs.filter((x) => x !== k) : [...xs, k]))}
                            className={`rounded-full border px-3 py-1 text-[13px] transition ${on ? 'border-clay-700 bg-clay-50 text-clay-800' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>{l}</button>;
                    })}
                </div>
            </div>
            <label className="mt-5 block">
                <span className="flex justify-between text-[14px] text-ink">A note for Boulevard <span className="text-[13px] text-ink-muted num">{note.length}/1000</span></span>
                <textarea className="input mt-1.5 min-h-[90px]" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the next guest know?" />
            </label>
            {state.status === 'error' && <p role="alert" className="mt-3 text-sm text-clay-700">{state.error}</p>}
            <button type="submit" className="btn-primary mt-4 w-full sm:w-auto" disabled={state.status === 'sending'}>{state.status === 'sending' ? 'Sending…' : 'Send privately'}</button>
        </form>
    );
}

function Section({ title, count, children }) {
    return (
        <section className="mt-12 first:mt-8">
            <h2 className="flex items-baseline gap-3 font-display text-2xl font-medium">{title}<span className="font-sans text-sm text-ink-muted num">{count}</span></h2>
            <div className="mt-4">{children}</div>
        </section>
    );
}

export default function MyBookings() {
    const api = useApi();
    const now = useNow(1000);
    const [bookings, setBookings] = useState(null);
    const [needsFeedback, setNeedsFeedback] = useState(new Set());
    const [error, setError] = useState('');
    const [openFeedback, setOpenFeedback] = useState(null);
    const [thanked, setThanked] = useState(new Set());
    const [notice, setNotice] = useState('');

    useEffect(() => {
        api('/bookings').then(setBookings).catch((e) => setError(e.message));
        api('/feedback/pending').then((xs) => setNeedsFeedback(new Set(xs.map((b) => String(b._id))))).catch(() => {});
    }, [api]);

    const groups = useMemo(() => {
        const g = { holds: [], upcoming: [], past: [], cancelled: [] };
        for (const b of bookings || []) {
            if (!b.listing) continue;
            if (b.status === 'cancelled') g.cancelled.push(b);
            else if (b.status === 'pending') { if (!b.holdExpiresAt || new Date(b.holdExpiresAt) > now - 60_000) g.holds.push(b); }
            else if (new Date(b.endDate) <= now) g.past.push(b);
            else g.upcoming.push(b);
        }
        g.upcoming.sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
        g.past.sort((a, b) => new Date(b.endDate) - new Date(a.endDate));
        return g;
    }, [bookings, now]);

    const onCancelled = (id, refunded, wasConfirmed) => {
        setBookings((bs) => bs.map((b) => (b._id === id ? { ...b, status: 'cancelled', cancelledBy: 'guest' } : b)));
        setNotice(refunded ? 'Cancelled. Your refund has started and a confirmation email is on its way.' : wasConfirmed ? 'Cancelled. A confirmation email is on its way.' : 'Hold released. Nothing was charged.');
    };
    const onFeedback = (id) => { setThanked((s) => new Set(s).add(id)); setNeedsFeedback((s) => { const n = new Set(s); n.delete(id); return n; }); setOpenFeedback(null); };

    const [next, ...later] = groups.upcoming;
    const daysTo = next ? Math.ceil((new Date(next.startDate) - now) / DAY) : null;
    const total = bookings?.length ?? 0;

    return (
        <>
            <Seo title="Trips" noindex />
            <main className="container-page max-w-5xl pb-24 pt-24 sm:pt-28">
                <AccountTabs />
                <h1 className="font-display text-[2.2rem] font-medium leading-tight tracking-tight sm:text-[2.8rem]">Your trips</h1>
                {notice && <p role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900"><FiCheck className="mt-0.5 shrink-0" />{notice}</p>}
                {error && <p role="alert" className="mt-6 rounded-lg border border-clay-200 bg-clay-50 px-4 py-3 text-sm text-clay-800">{error}</p>}

                {!bookings && !error && (
                    <div className="mt-8 space-y-4"><div className="skeleton h-64 rounded-xl" /><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div>
                )}

                {bookings && total === 0 && (
                    <div className="mt-10 border-t border-ink/10 pt-10">
                        <p className="font-display text-2xl">No trips yet.</p>
                        <p className="mt-2 max-w-md text-[15px] text-ink-soft">When you book a home it appears here, with your dates, receipt and the option to cancel.</p>
                        <div className="mt-6 flex flex-wrap gap-3">
                            <Link to="/bookings" className="btn-primary">Browse stays</Link>
                            <Link to="/concierge" className="btn-secondary">Describe a trip</Link>
                        </div>
                    </div>
                )}

                {groups.holds.length > 0 && (
                    <Section title="Waiting for payment" count={groups.holds.length}>
                        <ul className="space-y-3">
                            {groups.holds.map((b) => {
                                const left = b.holdExpiresAt ? Math.max(0, new Date(b.holdExpiresAt) - now) : null;
                                const mm = left !== null ? `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` : null;
                                return (
                                    <li key={b._id} className="grid grid-cols-[72px_1fr] gap-4 rounded-xl border border-clay-200 bg-clay-50/60 p-3 sm:grid-cols-[96px_1fr_auto] sm:items-center sm:p-4">
                                        <div className="aspect-square overflow-hidden rounded-lg"><Photo listing={b.listing} /></div>
                                        <div className="min-w-0">
                                            <p className="truncate font-display text-lg">{b.listing.title}</p>
                                            <p className="text-sm text-ink-muted">{range(b)} · {what(b)}</p>
                                            <p className="mt-1 flex items-center gap-1.5 text-sm text-clay-800"><FiClock /> {left === 0 ? 'Hold expired' : mm ? <>Held for <span className="num font-medium">{mm}</span></> : 'Held'}</p>
                                        </div>
                                        <div className="col-span-2 flex flex-wrap items-center gap-3 sm:col-span-1 sm:justify-end">
                                            {left !== 0 && <Link to={`/checkout/${b._id}`} className="btn-primary w-full sm:w-auto">Pay {formatINR(b.price)}</Link>}
                                            <CancelControl booking={b} api={api} onCancelled={onCancelled} />
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </Section>
                )}

                {next && (
                    <Section title="Upcoming" count={groups.upcoming.length}>
                        <article className="overflow-hidden rounded-xl border border-ink/10 bg-white md:grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
                            <Link to={`/listing/${next.listing._id}`} className="block aspect-[16/10] md:aspect-auto md:min-h-[300px]"><Photo listing={next.listing} /></Link>
                            <div className="flex flex-col p-5 sm:p-7">
                                <p className="kicker text-forest-700">{daysTo <= 0 ? 'Today' : daysTo === 1 ? 'Tomorrow' : `In ${daysTo} days`}</p>
                                <h3 className="mt-2 font-display text-[1.7rem] font-medium leading-tight">{next.listing.title}</h3>
                                <p className="mt-1 text-[15px] text-ink-muted">{place(next.listing)}</p>
                                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-ink/10 py-4 text-[14px]">
                                    <div><dt className="text-ink-muted">Check-in</dt><dd className="mt-0.5 font-medium">{fmt(next.startDate, { weekday: 'short' })}<span className="block text-[13px] font-normal text-ink-muted">after 2 pm</span></dd></div>
                                    <div><dt className="text-ink-muted">Checkout</dt><dd className="mt-0.5 font-medium">{fmt(next.endDate, { weekday: 'short' })}<span className="block text-[13px] font-normal text-ink-muted">by 11 am</span></dd></div>
                                    <div><dt className="text-ink-muted">Stay</dt><dd className="mt-0.5 font-medium">{nights(next)} night{nights(next) > 1 ? 's' : ''} · {what(next)}</dd></div>
                                    <div><dt className="text-ink-muted">Paid</dt><dd className="mt-0.5 font-medium num">{formatINR(next.price)}</dd></div>
                                </dl>
                                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                                    <Link to={`/booking/${next._id}`} className="btn-primary">Trip details</Link>
                                    <CancelControl booking={next} api={api} onCancelled={onCancelled} />
                                </div>
                                <p className="mt-auto pt-5 text-[12px] text-ink-muted">Booking <span className="font-mono">{String(next._id).slice(-8).toUpperCase()}</span></p>
                            </div>
                        </article>
                        {later.length > 0 && (
                            <ul className="mt-3 divide-y divide-ink/10 rounded-xl border border-ink/10 bg-white">
                                {later.map((b) => (
                                    <li key={b._id} className="grid grid-cols-[64px_1fr] gap-4 p-3 sm:grid-cols-[80px_1fr_auto] sm:items-center sm:p-4">
                                        <Link to={`/booking/${b._id}`} className="aspect-square overflow-hidden rounded-lg"><Photo listing={b.listing} /></Link>
                                        <div className="min-w-0">
                                            <Link to={`/booking/${b._id}`} className="block truncate font-display text-lg hover:underline">{b.listing.title}</Link>
                                            <p className="text-sm text-ink-muted">{range(b)} · {nights(b)} night{nights(b) > 1 ? 's' : ''} · <span className="num">{formatINR(b.price)}</span></p>
                                        </div>
                                        <div className="col-span-2 sm:col-span-1 sm:text-right"><CancelControl booking={b} api={api} onCancelled={onCancelled} /></div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Section>
                )}

                {groups.past.length > 0 && (
                    <Section title="Past stays" count={groups.past.length}>
                        <ul className="space-y-3">
                            {groups.past.map((b) => {
                                const id = String(b._id);
                                const asks = needsFeedback.has(id);
                                return (
                                    <li key={id} className="rounded-xl border border-ink/10 bg-white p-3 sm:p-4">
                                        <div className="grid grid-cols-[64px_1fr] gap-4 sm:grid-cols-[80px_1fr_auto] sm:items-center">
                                            <Link to={`/listing/${b.listing._id}`} className="aspect-square overflow-hidden rounded-lg"><Photo listing={b.listing} /></Link>
                                            <div className="min-w-0">
                                                <Link to={`/listing/${b.listing._id}`} className="block truncate font-display text-lg hover:underline">{b.listing.title}</Link>
                                                <p className="text-sm text-ink-muted">{range(b)} · {place(b.listing)}</p>
                                            </div>
                                            <div className="col-span-2 flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-1 sm:justify-end">
                                                {thanked.has(id) ? <span className="flex items-center gap-1.5 text-sm text-forest-700"><FiCheck /> Thanks, feedback sent</span>
                                                    : asks ? <button type="button" className="btn-secondary w-full sm:w-auto" aria-expanded={openFeedback === id} onClick={() => setOpenFeedback(openFeedback === id ? null : id)}>{openFeedback === id ? 'Close' : 'How was it?'}</button>
                                                        : null}
                                                <Link to={`/listing/${b.listing._id}`} className="flex items-center gap-1 text-sm font-medium text-ink-soft hover:text-ink">Book again <FiArrowRight /></Link>
                                            </div>
                                        </div>
                                        {openFeedback === id && <Feedback booking={b} api={api} onDone={onFeedback} />}
                                    </li>
                                );
                            })}
                        </ul>
                    </Section>
                )}

                {groups.cancelled.length > 0 && (
                    <Section title="Cancelled" count={groups.cancelled.length}>
                        <ul className="divide-y divide-ink/10 border-y border-ink/10">
                            {groups.cancelled.map((b) => (
                                <li key={b._id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between">
                                    <Link to={`/listing/${b.listing._id}`} className="truncate text-[15px] text-ink-soft hover:text-ink hover:underline">{b.listing.title}</Link>
                                    <span className="shrink-0 text-sm text-ink-muted">
                                        {range(b)} · {b.cancelledBy === 'host' ? 'cancelled by the host' : b.cancelledBy === 'system' ? 'dates were taken' : 'cancelled by you'}
                                        {b.refund?.status === 'due' ? ' · refund in progress' : b.refund?.status === 'done' || (b.paymentId && b.cancelledBy === 'guest') ? ' · refunded' : ''}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Section>
                )}
            </main>
        </>
    );
}
