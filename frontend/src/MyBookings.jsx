import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiCheck, FiClock, FiMapPin, FiNavigation, FiStar } from 'react-icons/fi';
import Seo from './components/Seo';
import AccountTabs from './components/AccountTabs';
import { DAY, fmt, range, nights, what, place, useApi, useNow, Photo, CancelControl } from './components/trip';
import { formatINR } from './services/aiService';

const IDEAS = ['Goa', 'Jaipur', 'Udaipur', 'Rishikesh', 'Kochi', 'Pondicherry'];
const mapsUrl = (l) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.location || place(l))}`;
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

function Section({ title, count, action, children }) {
    return (
        <section className="mt-14 first:mt-10">
            <div className="flex items-baseline justify-between gap-4">
                <h2 className="flex items-baseline gap-3 font-display text-[1.6rem] font-medium">{title}{count != null && <span className="font-sans text-sm text-ink-muted num">{count}</span>}</h2>
                {action}
            </div>
            <div className="mt-5">{children}</div>
        </section>
    );
}

/** The trip that's coming up, told as a countdown on its own photo. */
function NextTrip({ b, now, api, onCancelled, checkin = 'not_started' }) {
    const l = b.listing;
    const start = new Date(b.startDate), end = new Date(b.endDate);
    const here = start <= now;
    const days = Math.ceil((start - now) / DAY);
    const big = here ? 'You’re there' : days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`;
    const small = here ? `Checkout ${fmt(end, { weekday: 'long' })}, by 11 am` : days <= 1 ? 'Check-in after 2 pm' : `until ${l.city || 'check-in'}`;
    const ready = [
        ['Paid and confirmed', true],
        [`Check in ${fmt(start, { weekday: "short" })}`, here],
    ];
    return (
        <article className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-[0_1px_0_rgba(0,0,0,0.02),0_12px_32px_-16px_rgba(27,59,45,0.25)]">
            <Link to={`/booking/${b._id}`} className="group relative block aspect-[4/3] overflow-hidden sm:aspect-[21/9]">
                <Photo listing={l} className="transition-transform duration-700 group-hover:scale-[1.02]" />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-8">
                    <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/80">{here ? 'Staying now' : 'Your next trip'}</p>
                    <p className="mt-2 font-display text-[2.8rem] font-medium leading-none sm:text-[4rem] num">{big}</p>
                    <p className="mt-2 text-[15px] text-white/85">{small}</p>
                </div>
            </Link>

            <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_280px]">
                <div className="min-w-0">
                    <h3 className="font-display text-[1.6rem] font-medium leading-tight sm:text-[1.9rem]">{l.title}</h3>
                    <p className="mt-1 flex items-center gap-1.5 text-[15px] text-ink-muted"><FiMapPin size={14} /> {place(l)}</p>

                    <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 sm:grid-cols-4">
                        {[
                            ['Check-in', fmt(start, { weekday: 'short' }), 'after 2 pm'],
                            ['Checkout', fmt(end, { weekday: 'short' }), 'by 11 am'],
                            ['Stay', `${nights(b)} night${nights(b) > 1 ? 's' : ''}`, what(b)],
                            ['Paid', formatINR(b.price), `ref ${String(b._id).slice(-8).toUpperCase()}`],
                        ].map(([k, v, sub]) => (
                            <div key={k} className="bg-white p-4">
                                <dt className="text-[13px] text-ink-muted">{k}</dt>
                                <dd className="mt-1 font-medium num">{v}</dd>
                                <dd className="truncate text-[13px] text-ink-muted">{sub}</dd>
                            </div>
                        ))}
                    </dl>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Link to={`/booking/${b._id}`} className="btn-primary">Trip details</Link>
                        <a href={mapsUrl(l)} target="_blank" rel="noreferrer" className="btn-secondary"><FiNavigation size={14} /> Directions</a>
                        {!here && <div className="sm:ml-auto"><CancelControl booking={b} api={api} onCancelled={onCancelled} /></div>}
                    </div>
                </div>

                <aside className="rounded-xl bg-sand-50 p-5 ring-1 ring-sand-200">
                    <p className="font-display text-lg font-medium">Before you go</p>
                    <ul className="mt-3 space-y-3 text-[14px]">
                        {ready.map(([t, done]) => (
                            <li key={t} className="flex items-start gap-3">
                                <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${done ? 'border-forest-800 bg-forest-800 text-white' : 'border-ink/25 bg-white'}`}>{done && <FiCheck size={11} strokeWidth={3} />}</span>
                                <span className={done ? 'text-ink' : 'text-ink-soft'}>{t}</span>
                            </li>
                        ))}
                        <li className="flex items-start gap-3">
                            <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${checkin === 'approved' ? 'border-forest-800 bg-forest-800 text-white' : checkin === 'submitted' ? 'border-forest-800 bg-white' : checkin === 'changes_requested' ? 'border-clay-600 bg-clay-50' : 'border-ink/25 bg-white'}`}>
                                {checkin === 'approved' ? <FiCheck size={11} strokeWidth={3} /> : checkin === 'submitted' ? <span className="h-2 w-2 rounded-full bg-forest-800" /> : null}
                            </span>
                            <span className={checkin === 'approved' ? 'text-ink' : checkin === 'changes_requested' ? 'text-clay-800' : 'text-ink-soft'}>
                                {{ approved: 'IDs approved by your host', submitted: 'IDs sent, waiting for your host', changes_requested: 'Your host needs a new ID photo' }[checkin] || 'Pre check-in: add everyone’s ID'}
                            </span>
                        </li>
                        <li className="flex items-start gap-3">
                            <span aria-hidden className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-ink/25 bg-white" />
                            <span className="text-ink-soft">Host details are on the <Link to={`/booking/${b._id}`} className="link">trip page</Link></span>
                        </li>
                    </ul>
                    {checkin !== 'approved' && checkin !== 'submitted' && (
                        <Link to={`/booking/${b._id}/check-in`} className={`${checkin === 'changes_requested' ? 'btn-accent' : 'btn-primary'} mt-5 w-full`}>
                            {checkin === 'changes_requested' ? 'Update your ID' : 'Start pre check-in'}
                        </Link>
                    )}
                    {checkin === 'not_started' && <p className="mt-2 text-center text-[12px] text-ink-muted">2 minutes. Walk straight in on arrival.</p>}
                </aside>
            </div>
        </article>
    );
}

/** A small calendar leaf: month over day. */
function DateLeaf({ d }) {
    const x = new Date(d);
    return (
        <span className="grid w-12 shrink-0 overflow-hidden rounded-lg border border-ink/10 bg-white text-center leading-none shadow-sm">
            <span className="bg-clay-600 py-1 text-[10px] font-semibold uppercase tracking-wider text-white">{x.toLocaleDateString('en-IN', { month: 'short' })}</span>
            <span className="py-1.5 font-display text-xl num">{x.getDate()}</span>
        </span>
    );
}

export default function MyBookings() {
    const api = useApi();
    const now = useNow(1000);
    const [bookings, setBookings] = useState(null);
    const [needsFeedback, setNeedsFeedback] = useState(new Set());
    const [checkins, setCheckins] = useState({});
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [showCancelled, setShowCancelled] = useState(false);

    useEffect(() => {
        api('/bookings').then(setBookings).catch((e) => setError(e.message));
        api('/feedback/pending').then((xs) => setNeedsFeedback(new Set(xs.map((b) => String(b._id))))).catch(() => {});
        api('/checkin/mine').then(setCheckins).catch(() => {});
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

    const stats = useMemo(() => {
        const done = [...groups.past, ...groups.upcoming];
        return {
            trips: done.length,
            nights: done.reduce((s, b) => s + nights(b), 0),
            cities: new Set(done.map((b) => b.listing.city).filter(Boolean)).size,
        };
    }, [groups]);

    const onCancelled = (id, refunded, wasConfirmed) => {
        setBookings((bs) => bs.map((b) => (b._id === id ? { ...b, status: 'cancelled', cancelledBy: 'guest' } : b)));
        setNotice(refunded ? 'Cancelled. Your refund has started and a confirmation email is on its way.' : wasConfirmed ? 'Cancelled. A confirmation email is on its way.' : 'Hold released. Nothing was charged.');
    };

    const [next, ...later] = groups.upcoming;
    const total = bookings?.length ?? 0;
    const toReview = groups.past.filter((b) => needsFeedback.has(String(b._id))).length;
    const lede = !bookings ? '' : next
        ? new Date(next.startDate) <= now ? `Enjoy ${next.listing.city || 'your stay'}.` : `${next.listing.city || 'Your next stay'} is coming up. Time to start packing.`
        : stats.trips ? 'Where to next?' : '';

    return (
        <>
            <Seo title="Trips" noindex />
            <main className="container-page max-w-5xl pb-24 pt-24 sm:pt-28">
                <AccountTabs />
                <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1 className="font-display text-[2.4rem] font-medium leading-[1.05] tracking-tight sm:text-[3.2rem]">Your trips</h1>
                        {lede && <p className="mt-2 text-[16px] text-ink-soft">{lede}</p>}
                    </div>
                    {stats.trips > 0 && (
                        <dl className="flex gap-6 sm:gap-8">
                            {[['Trips', stats.trips], ['Nights away', stats.nights], [stats.cities === 1 ? 'City' : 'Cities', stats.cities]].map(([k, v]) => (
                                <div key={k} className="flex flex-col-reverse">
                                    <dt className="mt-1.5 text-[12px] uppercase tracking-[0.12em] text-ink-muted">{k}</dt>
                                    <dd className="font-display text-[2rem] font-medium leading-none text-forest-800 num">{v}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </header>

                {notice && <p role="status" className="mt-6 flex items-start gap-2 rounded-lg border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900"><FiCheck className="mt-0.5 shrink-0" />{notice}</p>}
                {error && <p role="alert" className="mt-6 rounded-lg border border-clay-200 bg-clay-50 px-4 py-3 text-sm text-clay-800">{error}</p>}

                {!bookings && !error && (
                    <div className="mt-10 space-y-4"><div className="skeleton aspect-[21/9] rounded-2xl" /><div className="skeleton h-24 rounded-xl" /></div>
                )}

                {bookings && total === 0 && (
                    <section className="mt-10 overflow-hidden rounded-2xl bg-forest-900 px-6 py-12 text-white sm:px-12 sm:py-16">
                        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/60">No trips yet</p>
                        <p className="mt-3 max-w-xl font-display text-[2.2rem] font-medium leading-[1.1] sm:text-[2.8rem]">Your next story starts with a place.</p>
                        <p className="mt-3 max-w-md text-[15px] text-white/75">Every home here is ranked by how reliably it delivers what it promises, so the photos are the least of it.</p>
                        <div className="mt-7 flex flex-wrap gap-2">
                            {IDEAS.map((c) => <Link key={c} to={`/bookings?city=${encodeURIComponent(c)}`} className="rounded-full border border-white/25 px-4 py-1.5 text-sm text-white/90 transition hover:border-white hover:bg-white hover:text-forest-900">{c}</Link>)}
                        </div>
                        <div className="mt-8 flex flex-wrap gap-3">
                            <Link to="/bookings" className="btn bg-white text-forest-900 hover:bg-sand-100">Browse stays</Link>
                            <Link to="/concierge" className="btn border border-white/30 text-white hover:border-white">Plan a trip with AI</Link>
                        </div>
                    </section>
                )}

                {groups.holds.length > 0 && (
                    <Section title="Waiting for payment" count={groups.holds.length}>
                        <ul className="space-y-3">
                            {groups.holds.map((b) => {
                                const left = b.holdExpiresAt ? Math.max(0, new Date(b.holdExpiresAt) - now) : null;
                                return (
                                    <li key={b._id} className="grid grid-cols-[72px_1fr] gap-4 rounded-xl border border-clay-200 bg-clay-50/60 p-3 sm:grid-cols-[96px_1fr_auto] sm:items-center sm:p-4">
                                        <div className="aspect-square overflow-hidden rounded-lg"><Photo listing={b.listing} /></div>
                                        <div className="min-w-0">
                                            <p className="truncate font-display text-lg">{b.listing.title}</p>
                                            <p className="text-sm text-ink-muted">{range(b)} · {what(b)}</p>
                                            <p className="mt-1 flex items-center gap-1.5 text-sm text-clay-800"><FiClock /> {left === 0 ? 'Hold expired' : left != null ? <>Held for <span className="num font-medium">{clock(left)}</span></> : 'Held'}</p>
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
                    <Section title={new Date(next.startDate) <= now ? 'Right now' : 'Coming up'} count={groups.upcoming.length > 1 ? groups.upcoming.length : null}>
                        <NextTrip b={next} now={now} api={api} onCancelled={onCancelled} checkin={checkins[String(next._id)]} />
                        {later.length > 0 && (
                            <>
                                <h3 className="mt-10 text-[13px] font-medium uppercase tracking-[0.12em] text-ink-muted">Also booked</h3>
                                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                                    {later.map((b) => (
                                        <li key={b._id}>
                                            <Link to={`/booking/${b._id}`} className="group flex items-center gap-4 rounded-xl border border-ink/10 bg-white p-3 transition hover:border-ink/25">
                                                <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg"><Photo listing={b.listing} /></div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate font-display text-[1.1rem] group-hover:underline">{b.listing.title}</p>
                                                    <p className="truncate text-sm text-ink-muted">{b.listing.city} · {nights(b)} night{nights(b) > 1 ? 's' : ''}</p>
                                                    <p className="mt-0.5 text-sm text-forest-800">In {Math.max(1, Math.ceil((new Date(b.startDate) - now) / DAY))} days</p>
                                                </div>
                                                <DateLeaf d={b.startDate} />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </Section>
                )}

                {groups.past.length > 0 && (
                    <Section title="Where you’ve been" count={groups.past.length}
                        action={toReview > 0 && <p className="hidden items-center gap-1.5 text-sm text-clay-700 sm:flex"><FiStar size={14} /> {toReview} waiting for your review</p>}>
                        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                            {groups.past.map((b) => {
                                const asks = needsFeedback.has(String(b._id));
                                return (
                                    <li key={b._id} className="group flex flex-col overflow-hidden rounded-xl border border-ink/10 bg-white">
                                        <Link to={`/listing/${b.listing._id}`} className="relative block aspect-[4/3] overflow-hidden">
                                            <Photo listing={b.listing} className="transition-transform duration-700 group-hover:scale-[1.03]" />
                                            <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[12px] font-medium text-ink shadow-sm num">{fmt(b.startDate, { day: undefined, month: 'short', year: 'numeric' })}</span>
                                        </Link>
                                        <div className="flex flex-1 flex-col p-4">
                                            <Link to={`/listing/${b.listing._id}`} className="truncate font-display text-[1.15rem] hover:underline">{b.listing.title}</Link>
                                            <p className="text-sm text-ink-muted">{b.listing.city || place(b.listing)} · {nights(b)} night{nights(b) > 1 ? 's' : ''}</p>
                                            <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                                                {asks
                                                    ? <Link to={`/review/${b._id}`} className="btn-accent px-3.5 py-2"><FiStar size={14} /> Rate your stay</Link>
                                                    : <Link to={`/review/${b._id}`} className="flex items-center gap-1.5 text-sm text-forest-700 hover:underline"><FiCheck size={14} /> Reviewed</Link>}
                                                <Link to={`/listing/${b.listing._id}`} className="flex items-center gap-1 text-sm font-medium text-ink-soft hover:text-ink">Book again <FiArrowRight size={14} /></Link>
                                            </div>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </Section>
                )}

                {groups.cancelled.length > 0 && (
                    <section className="mt-14 border-t border-ink/10 pt-6">
                        <button type="button" onClick={() => setShowCancelled((v) => !v)} aria-expanded={showCancelled} className="text-sm font-medium text-ink-soft hover:text-ink">
                            {showCancelled ? 'Hide' : 'Show'} cancelled ({groups.cancelled.length})
                        </button>
                        {showCancelled && (
                            <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
                                {groups.cancelled.map((b) => (
                                    <li key={b._id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between">
                                        <Link to={`/booking/${b._id}`} className="truncate text-[15px] text-ink-soft hover:text-ink hover:underline">{b.listing.title}</Link>
                                        <span className="shrink-0 text-sm text-ink-muted">
                                            {range(b)} · {b.cancelledBy === 'host' ? 'cancelled by the host' : b.cancelledBy === 'system' ? 'dates were taken' : 'cancelled by you'}
                                            {b.refund?.status === 'due' ? ' · refund in progress' : b.refund?.status === 'done' || (b.paymentId && b.cancelledBy === 'guest') ? ' · refunded' : ''}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}
            </main>
        </>
    );
}
