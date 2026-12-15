import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiChevronDown, FiClock, FiKey, FiLock } from 'react-icons/fi';
import { StatusChip } from './components/checkin';
import Seo from './components/Seo';
import { FidelityBadge } from './components/FidelityScore';
import { DAY, range, nights, what, place, useApi, useNow, Photo } from './components/trip';
import { formatINR } from './services/aiService';

const PILLARS = [['stay', 'The home'], ['utilities', 'Amenities'], ['location', 'Location'], ['value', 'Value'], ['reliability', 'Reliability']];
const firstName = (n = '') => n.split(/\s+/)[0] || 'Guest';

/** Host-side cancel. Says plainly what it costs the guest and the home before it runs. */
function HostCancelPanel({ booking, api, onDone, onClose }) {
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const paid = booking.status === 'confirmed';
    const run = async () => {
        setWorking(true); setError('');
        try { await api(`/bookings/${booking._id}/reject`, { method: 'PATCH' }); onDone(); } catch (e) { setError(e.message); setWorking(false); }
    };
    return (
        <div className="col-span-full mt-3 rounded-lg border border-clay-200 bg-clay-50 p-4" role="group" aria-label="Confirm cancellation">
            <p className="text-sm text-ink">
                {paid
                    ? <>{firstName(booking.user?.name)} gets a full refund of <span className="font-semibold num">{formatINR(booking.price)}</span> and an email. A cancelled confirmed stay also lowers this home’s Reliability score.</>
                    : <>{firstName(booking.user?.name)} hasn’t paid yet. Declining releases the dates and tells them by email.</>}
            </p>
            {error && <p role="alert" className="mt-2 text-sm text-clay-700">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-primary bg-clay-700 hover:bg-clay-800" onClick={run} disabled={working}>{working ? 'Working…' : paid ? 'Cancel and refund' : 'Decline hold'}</button>
                <button type="button" className="btn-secondary" onClick={onClose} disabled={working}>Keep it</button>
            </div>
        </div>
    );
}

function BookingRow({ b, api, onChange, now, kind, checkin }) {
    const [confirming, setConfirming] = useState(false);
    const left = b.holdExpiresAt ? Math.max(0, new Date(b.holdExpiresAt) - now) : null;
    const days = Math.ceil((new Date(b.startDate) - now) / DAY);
    return (
        <li className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 py-4 sm:grid-cols-[auto_1fr_auto] sm:items-center">
            <span aria-hidden className={`grid h-10 w-10 place-items-center rounded-full text-sm font-medium ${kind === 'cancelled' || kind === 'past' ? 'bg-sand-100 text-ink-soft' : 'bg-forest-900 text-white'}`}>{firstName(b.user?.name)[0]?.toUpperCase()}</span>
            <div className="min-w-0">
                <p className="font-medium text-ink">
                    {b.user?.name || 'Guest'}
                    {kind === 'upcoming' && <span className="ml-2 text-[13px] font-normal text-forest-700">{days <= 0 ? 'Staying now' : days === 1 ? 'Arrives tomorrow' : `Arrives in ${days} days`}</span>}
                    {kind === 'hold' && <span className="ml-2 inline-flex items-center gap-1 text-[13px] font-normal text-clay-700"><FiClock size={12} /> Paying now{left != null ? ` · ${Math.ceil(left / 60000)} min left` : ''}</span>}
                    {kind === 'cancelled' && <span className="ml-2 text-[13px] font-normal text-ink-muted">{b.cancelledBy === 'host' ? 'Cancelled by you' : b.cancelledBy === 'system' ? 'Released' : 'Guest cancelled'}</span>}
                </p>
                <p className="text-sm text-ink-muted">{range(b)} · {nights(b)} night{nights(b) > 1 ? 's' : ''} · {what(b)}</p>
                {kind === 'upcoming' && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2">
                        <StatusChip status={checkin || 'not_started'} host />
                        {checkin && checkin !== 'not_started' && <Link to={`/hosting/check-in/${b._id}`} className="text-[13px] font-medium text-forest-800 hover:underline">{checkin === 'submitted' ? 'Review IDs' : 'See IDs'}</Link>}
                    </p>
                )}
                {kind !== 'cancelled' && b.user?.email && b.status === 'confirmed' && <a href={`mailto:${b.user.email}`} className="text-sm text-forest-800 hover:underline">{b.user.email}</a>}
            </div>
            <div className="col-start-2 flex items-center gap-4 sm:col-start-auto sm:justify-end">
                <span className={`num text-[15px] ${kind === 'cancelled' ? 'text-ink-muted line-through' : 'font-medium text-ink'}`}>{formatINR(b.price)}</span>
                {(kind === 'upcoming' || kind === 'hold') && !confirming && (
                    <button type="button" onClick={() => setConfirming(true)} className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline">{kind === 'hold' ? 'Decline' : 'Cancel stay'}</button>
                )}
            </div>
            {confirming && <HostCancelPanel booking={b} api={api} onDone={onChange} onClose={() => setConfirming(false)} />}
        </li>
    );
}

function Group({ title, items, children, collapsed = false }) {
    const [open, setOpen] = useState(!collapsed);
    if (!items.length) return null;
    return (
        <section className="border-t border-ink/10 pt-5">
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-baseline justify-between text-left">
                <h3 className="font-display text-[1.2rem] font-medium">{title} <span className="ml-1 font-sans text-sm text-ink-muted">{items.length}</span></h3>
                <FiChevronDown className={`text-ink-muted transition ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && <ul className="divide-y divide-ink/10">{children}</ul>}
        </section>
    );
}

/** Arrival instructions for one home, released to a guest only after their IDs are approved. */
function SelfCheckInPanel({ home, api }) {
    const [d, setD] = useState(null);
    const [text, setText] = useState('');
    const [on, setOn] = useState(false);
    const [state, setState] = useState({ status: 'idle', error: '' });
    useEffect(() => {
        let live = true;
        setD(null); setState({ status: 'idle', error: '' });
        api(`/checkin/listing/${home._id}/self-checkin`).then((x) => { if (!live) return; setD(x); setText(x.instructions); setOn(x.enabled); }).catch((e) => live && setState({ status: 'failed', error: e.message }));
        return () => { live = false; };
    }, [api, home._id]);
    // Never show an empty form when loading failed: saving it would erase the real instructions
    if (state.status === 'failed') return <p role="alert" className="rounded-xl border border-ink/10 bg-white p-5 text-sm text-clay-700">Couldn’t load your self check-in instructions. Refresh to try again.</p>;
    if (!d) return <div className="h-40 animate-pulse rounded-xl bg-sand-100" />;
    const dirty = text !== d.instructions || on !== d.enabled;
    const save = async () => {
        setState({ status: 'saving', error: '' });
        try { const x = await api(`/checkin/listing/${home._id}/self-checkin`, { method: 'PUT', body: JSON.stringify({ enabled: on, instructions: text }) }); setD(x); setText(x.instructions); setOn(x.enabled); setState({ status: 'saved', error: '' }); }
        catch (e) { setState({ status: 'error', error: e.message }); }
    };
    return (
        <div className="rounded-xl border border-ink/10 bg-white p-5">
            <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 font-medium"><FiKey size={15} /> Self check-in</p>
                <label className="relative inline-flex cursor-pointer items-center">
                    <input type="checkbox" className="peer sr-only" checked={on} onChange={(e) => setOn(e.target.checked)} aria-label="Offer self check-in" />
                    <span className="h-6 w-11 rounded-full bg-ink/15 transition peer-checked:bg-forest-800 peer-focus-visible:ring-2 peer-focus-visible:ring-forest-700/30" />
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                </label>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">Guests see this on their trip page only after you approve their IDs, from the morning of check-in.</p>
            {d.unreadable && <p className="mt-2 text-[13px] text-clay-700">The saved instructions couldn’t be read (the server key changed). Please enter them again.</p>}
            {on && (
                <textarea className="input mt-3 min-h-[120px] text-sm" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
                    placeholder={'Key box by the gate, code 4821.\nFlat 3B, second floor, lift on the left.\nWifi: Marina-Guest / sea-breeze-22'} />
            )}
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-muted"><FiLock size={11} /> Stored encrypted. Change the code between guests.</p>
            {state.status === 'error' && <p role="alert" className="mt-2 text-sm text-clay-700">{state.error}</p>}
            {(dirty || state.status === 'saved') && (
                <button type="button" className="btn-primary mt-3 w-full" disabled={!dirty || state.status === 'saving' || (on && !text.trim())} onClick={save}>
                    {state.status === 'saving' ? 'Saving…' : !dirty ? 'Saved' : 'Save'}
                </button>
            )}
        </div>
    );
}

/** What the scorer knows about this home, including the levers guests never see. */
function ScorePanel({ score }) {
    if (!score) {
        return (
            <div className="rounded-xl border border-ink/10 bg-white p-5">
                <p className="text-[13px] text-ink-muted">Fidelity score</p>
                <p className="mt-2 font-display text-[1.3rem] font-medium">Not scored yet</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">The score comes from what guests say after real stays. Your first reviews and post-stay feedback start it.</p>
            </div>
        );
    }
    const claims = (score.claims || []).filter((c) => c.confirmed + c.contradicted >= 0.5).slice(0, 6);
    return (
        <div className="rounded-xl border border-ink/10 bg-white p-5">
            <div className="flex items-center gap-4">
                <FidelityBadge fidelity={score} size={64} />
                <div>
                    <p className="text-[13px] text-ink-muted">Fidelity score</p>
                    <p className="font-display text-[1.3rem] font-medium leading-tight">{score.cityRank && score.cityCount ? `#${score.cityRank} of ${score.cityCount} in ${score.city?.replace(/\b\w/g, (m) => m.toUpperCase())}` : `${score.score} of 100`}</p>
                    <p className="text-[13px] text-ink-muted num">Likely between {Math.round(score.lower)} and {Math.round(score.upper)}</p>
                </div>
            </div>

            <dl className="mt-5 space-y-2.5">
                {PILLARS.map(([k, label]) => {
                    const p = score.pillars?.[k];
                    if (!p) return null;
                    return (
                        <div key={k} className="grid grid-cols-[96px_1fr_28px] items-center gap-3 text-sm">
                            <dt className="text-ink-soft">{label}</dt>
                            <dd className="h-1.5 overflow-hidden rounded-full bg-ink/10"><span className="block h-full rounded-full bg-forest-700" style={{ width: `${Math.round(p.score)}%` }} /></dd>
                            <dd className="text-right num text-ink">{Math.round(p.score)}</dd>
                        </div>
                    );
                })}
            </dl>

            {score.levers?.length > 0 && (
                <div className="mt-5 border-t border-ink/10 pt-4">
                    <p className="text-sm font-medium text-ink">What would raise it</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
                        {score.levers.map((l) => <li key={l} className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-forest-700" />{l}</li>)}
                    </ul>
                </div>
            )}

            {claims.length > 0 && (
                <div className="mt-5 border-t border-ink/10 pt-4">
                    <p className="text-sm font-medium text-ink">Promises guests checked</p>
                    <ul className="mt-2 space-y-1.5 text-sm">
                        {claims.map((c) => (
                            <li key={c.id} className="flex items-baseline justify-between gap-3">
                                <span className="text-ink-soft">{c.label}</span>
                                <span className={`num ${c.contradicted > c.confirmed ? 'text-clay-700' : 'text-ink'}`}>{Math.round(c.confirmed)} kept · {Math.round(c.contradicted)} not</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <p className="mt-5 text-[13px] text-ink-muted">Guests see the score and the five areas. The suggestions and counts above are only shown to you.</p>
        </div>
    );
}

export default function OwnerBookings() {
    const api = useApi('/owner-bookings');
    const now = useNow(30_000);
    const [homes, setHomes] = useState(null);
    const [scores, setScores] = useState({});
    const [bookings, setBookings] = useState({});
    const [selected, setSelected] = useState(null);
    const [error, setError] = useState('');
    const [tick, setTick] = useState(0);
    const [checkins, setCheckins] = useState({});

    useEffect(() => {
        let live = true;
        (async () => {
            try {
                const me = JSON.parse(localStorage.getItem('user') || '{}');
                const [list, mine, ci] = await Promise.all([api(`/listings/host/${me.id || me._id}`), api('/scores/host/mine').catch(() => []), api('/checkin/host').catch(() => ({ statuses: {} }))]);
                const per = await Promise.all(list.map((l) => api(`/bookings/listing/${l._id}`).catch(() => [])));
                if (!live) return;
                setHomes(list);
                setCheckins(ci.statuses || {});
                setScores(Object.fromEntries(mine.map((m) => [String(m.listing), m.score])));
                setBookings(Object.fromEntries(list.map((l, i) => [l._id, per[i]])));
                setSelected((s) => s || list[0]?._id || null);
            } catch (e) { if (live) setError(e.message); }
        })();
        return () => { live = false; };
    }, [api, tick]);

    const all = useMemo(() => Object.values(bookings).flat(), [bookings]);
    const toReview = useMemo(() => all.filter((b) => checkins[String(b._id)] === 'submitted' && b.status === 'confirmed').sort((a, b) => new Date(a.startDate) - new Date(b.startDate)), [all, checkins]);
    const stats = useMemo(() => {
        const yearStart = new Date(new Date(now).getFullYear(), 0, 1);
        const confirmed = all.filter((b) => b.status === 'confirmed');
        const upcoming = confirmed.filter((b) => new Date(b.endDate) > now);
        const in30 = confirmed.reduce((s, b) => {
            const a = Math.max(new Date(b.startDate), now), z = Math.min(new Date(b.endDate), now + 30 * DAY);
            return s + Math.max(0, Math.round((z - a) / DAY));
        }, 0);
        const paid = confirmed.filter((b) => new Date(b.startDate) >= yearStart).reduce((s, b) => s + (b.price || 0), 0);
        const scored = Object.values(scores).filter((x) => x && !x.provisional);
        const avg = scored.length ? Math.round(scored.reduce((s, x) => s + x.score, 0) / scored.length) : null;
        return { upcoming: upcoming.length, in30, paid, avg, scored: scored.length };
    }, [all, scores, now]);

    if (error) {
        return <main className="container-page pb-24 pt-28"><h1 className="font-display text-3xl">Hosting</h1><p role="alert" className="mt-3 text-ink-soft">{error}</p></main>;
    }
    if (!homes) {
        return (
            <main className="container-page pb-24 pt-28" aria-busy="true">
                <div className="h-10 w-48 animate-pulse rounded bg-sand-100" />
                <div className="mt-8 h-24 animate-pulse rounded-xl bg-sand-100" />
            </main>
        );
    }
    if (!homes.length) {
        return (
            <main className="container-page pb-24 pt-28">
                <h1 className="font-display text-[2.4rem] font-medium">Hosting</h1>
                <div className="mt-8 max-w-xl rounded-xl border border-ink/10 bg-white p-6">
                    <p className="font-display text-[1.3rem]">You haven’t listed a home yet</p>
                    <p className="mt-2 text-ink-soft">Listing takes one page. You’ll see a preview of what guests see, and the promises they’ll check after their stay.</p>
                    <Link to="/createListing" className="btn-primary mt-5 inline-flex">List your home</Link>
                </div>
            </main>
        );
    }

    const home = homes.find((h) => h._id === selected) || homes[0];
    const list = bookings[home._id] || [];
    const by = (f) => list.filter(f).sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
    const holds = by((b) => b.status === 'pending' && (!b.holdExpiresAt || new Date(b.holdExpiresAt) > now));
    const upcoming = by((b) => b.status === 'confirmed' && new Date(b.endDate) > now);
    const past = by((b) => b.status === 'confirmed' && new Date(b.endDate) <= now).reverse();
    const cancelled = by((b) => b.status === 'cancelled').reverse();
    const refresh = () => setTick((t) => t + 1);

    return (
        <>
            <Seo title="Hosting" />
            <main className="pb-24 pt-24 sm:pt-28">
                <div className="container-page">
                    <header className="flex flex-wrap items-end justify-between gap-4">
                        <div>
                            <p className="eyebrow text-ink-muted">Your homes</p>
                            <h1 className="mt-2 font-display text-[2.2rem] font-medium leading-tight sm:text-[2.6rem]">Hosting</h1>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Link to="/listing" className="btn-secondary">Edit listings</Link>
                            <Link to="/createListing" className="btn-primary">List another home</Link>
                        </div>
                    </header>

                    <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 lg:grid-cols-4">
                        {[
                            ['Upcoming stays', stats.upcoming, 'across all homes'],
                            ['Nights booked', stats.in30, 'in the next 30 days'],
                            ['Booked', formatINR(stats.paid), 'paid by guests since 1 Jan'],
                            ['Fidelity', stats.avg ?? '—', stats.scored ? `average of ${stats.scored} scored home${stats.scored > 1 ? 's' : ''}` : 'no guest scores yet'],
                        ].map(([k, v, sub]) => (
                            <div key={k} className="bg-white p-4 sm:p-5">
                                <dt className="text-[13px] text-ink-muted">{k}</dt>
                                <dd className="mt-1 font-display text-[1.6rem] font-medium leading-none num">{v}</dd>
                                <dd className="mt-1.5 text-[13px] text-ink-muted">{sub}</dd>
                            </div>
                        ))}
                    </dl>

                    {toReview.length > 0 && (
                        <section aria-label="IDs to review" className="mt-6 rounded-xl border border-clay-200 bg-clay-50 p-4 sm:p-5">
                            <p className="font-medium text-clay-900">{toReview.length === 1 ? 'A guest sent IDs to review' : `${toReview.length} guests sent IDs to review`}</p>
                            <ul className="mt-2 divide-y divide-clay-200">
                                {toReview.map((b) => (
                                    <li key={b._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                                        <span className="text-clay-900">{b.user?.name || 'Guest'} · {homes.find((h) => h._id === String(b.listing?._id || b.listing))?.title || 'your home'} · {range(b)}</span>
                                        <Link to={`/hosting/check-in/${b._id}`} className="font-medium text-clay-900 underline underline-offset-4">Review</Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {homes.length > 1 && (
                        <div className="-mx-4 mt-8 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0" role="tablist" aria-label="Your homes">
                            {homes.map((h) => {
                                const active = h._id === home._id;
                                const waiting = (bookings[h._id] || []).filter((b) => b.status === 'confirmed' && new Date(b.endDate) > now).length;
                                return (
                                    <button key={h._id} type="button" role="tab" aria-selected={active} onClick={() => setSelected(h._id)}
                                        className={`flex w-[260px] shrink-0 items-center gap-3 rounded-xl border bg-white p-2.5 text-left transition ${active ? 'border-ink shadow-[0_0_0_1px_rgb(21,33,27)]' : 'border-ink/10 hover:border-ink/30'}`}>
                                        <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-sand-100"><Photo listing={h} /></span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium text-ink">{h.title}</span>
                                            <span className="block truncate text-[13px] text-ink-muted">{place(h)}</span>
                                            <span className="block text-[13px] text-forest-700">{waiting ? `${waiting} upcoming` : 'Nothing upcoming'}</span>
                                        </span>
                                        {scores[h._id] && <FidelityBadge fidelity={scores[h._id]} size={34} />}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline justify-between gap-3">
                                <div className="min-w-0">
                                    <h2 className="font-display text-[1.6rem] font-medium leading-tight">{home.title}</h2>
                                    <p className="mt-1 text-sm text-ink-muted">{place(home)} · {formatINR(home.price)} a night</p>
                                </div>
                                <Link to={`/listing/${home._id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-forest-800 hover:underline">See it as a guest <FiArrowRight size={14} /></Link>
                            </div>

                            <div className="mt-6 space-y-6">
                                {!holds.length && !upcoming.length && (
                                    <p className="rounded-lg border border-ink/10 bg-white px-4 py-3 text-sm text-ink-soft">No upcoming guests for this home. Bookings appear here as soon as a guest pays, and you get an email too.</p>
                                )}
                                <Group title="Guests paying now" items={holds}>{holds.map((b) => <BookingRow key={b._id} b={b} api={api} onChange={refresh} now={now} kind="hold" />)}</Group>
                                <Group title="Upcoming" items={upcoming}>{upcoming.map((b) => <BookingRow key={b._id} b={b} api={api} onChange={refresh} now={now} kind="upcoming" checkin={checkins[String(b._id)]} />)}</Group>
                                <Group title="Past stays" items={past} collapsed={past.length > 4}>{past.map((b) => <BookingRow key={b._id} b={b} api={api} onChange={refresh} now={now} kind="past" />)}</Group>
                                <Group title="Cancelled" items={cancelled} collapsed>{cancelled.map((b) => <BookingRow key={b._id} b={b} api={api} onChange={refresh} now={now} kind="cancelled" />)}</Group>
                            </div>
                        </div>

                        <aside className="space-y-4 lg:sticky lg:top-24">
                            <SelfCheckInPanel home={home} api={api} />
                            <ScorePanel score={scores[home._id]} />
                            <p className="px-1 text-[13px] leading-relaxed text-ink-muted">Bookings are confirmed by the guest’s payment, so there is nothing to approve. You can decline a hold, or cancel a stay with a full refund to the guest.</p>
                        </aside>
                    </div>
                </div>
            </main>
        </>
    );
}
