import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiBell, FiCalendar, FiCheck, FiClock, FiLock, FiMapPin, FiPause, FiRefreshCw, FiX, FiZap } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import Seo from './components/Seo';
import Countdown from './components/Countdown';
import { FLEX, radarFetch } from './components/StayRadar';
import { API_URL } from './config';
import { formatINR } from './services/aiService';

const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const todayISO = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const STATUS = {
    active: { label: 'Watching', cls: 'bg-forest-50 text-forest-800 ring-forest-200' },
    offered: { label: 'Held for you', cls: 'bg-clay-50 text-clay-700 ring-clay-200' },
    booked: { label: 'Booked', cls: 'bg-forest-700 text-white ring-forest-700' },
    paused: { label: 'Paused', cls: 'bg-sand-100 text-ink-soft ring-ink/10' },
    expired: { label: 'Ended', cls: 'bg-sand-100 text-ink-muted ring-ink/10' },
    cancelled: { label: 'Stopped', cls: 'bg-sand-100 text-ink-muted ring-ink/10' },
};

const STEPS = [
    { icon: FiBell, title: 'Join the line', text: 'Sold out? Tell Radar the stay (or just a city and budget) and how flexible your dates are.' },
    { icon: FiZap, title: 'Something frees up', text: 'A cancellation, an expired hold or a new listing. Radar checks guests in the order they joined.' },
    { icon: FiLock, title: 'It’s held for you', text: 'The first match gets a 30-minute hold and an email. Miss it, and it passes to the next guest.' },
];

function OfferRow({ offer }) {
    const l = offer.listing || {};
    const pendingHold = offer.kind === 'hold' && offer.outcome === 'pending' && offer.booking?.status === 'pending';
    return (
        <li className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sand-50 px-4 py-3 text-sm ring-1 ring-ink/5">
            <div className="min-w-0">
                <p className="truncate font-medium">{l.title || 'A stay'} <span className="font-normal text-ink-muted">· {day(offer.start)} → {day(offer.end)}</span></p>
                <p className="text-ink-muted">
                    {offer.kind === 'notice' ? 'Emailed you: available, first come first served' : `Held for you · ${formatINR(offer.price)}`}
                    {offer.outcome === 'lapsed' && ' · hold ran out, passed to the next guest'}
                    {offer.outcome === 'declined' && ' · you released it'}
                    {offer.outcome === 'booked' && ' · booked'}
                </p>
            </div>
            {pendingHold && (
                <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-clay-700"><FiClock /> <Countdown until={offer.booking.holdExpiresAt} /></span>
                    <Link to={`/checkout/${offer.booking._id}`} className="btn-primary !px-4 !py-2 text-sm">Review &amp; pay</Link>
                </div>
            )}
        </li>
    );
}

function WatchCard({ w, onChange }) {
    const [busy, setBusy] = useState(false);
    const s = STATUS[w.status] || STATUS.active;
    const target = w.mode === 'listing'
        ? (w.listing?.title || 'A stay')
        : `Any stay in ${w.cityLabel}${w.maxPrice ? ` under ${formatINR(w.maxPrice)}/night` : ''}`;
    const image = w.mode === 'listing' ? w.listing?.images?.[0] : null;
    const act = async (path, method) => {
        setBusy(true);
        try { await radarFetch(path, { method }); onChange(); } catch { setBusy(false); }
    };

    return (
        <article className="card overflow-hidden">
            <div className="flex flex-col sm:flex-row">
                {image ? (
                    <img src={image} alt="" className="h-36 w-full object-cover sm:h-auto sm:w-48" />
                ) : (
                    <div className="grid h-24 w-full place-items-center bg-forest-800 text-forest-100 sm:h-auto sm:w-48"><FiMapPin size={28} /></div>
                )}
                <div className="flex-1 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h3 className="font-display text-xl font-semibold">
                                {w.mode === 'listing' && w.listing?._id ? <Link to={`/listing/${w.listing._id}`} className="hover:underline">{target}</Link> : target}
                            </h3>
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                                <span className="inline-flex items-center gap-1"><FiCalendar /> {day(w.checkIn)} → {day(w.checkOut)}{w.flexDays ? ` (± ${w.flexDays} day${w.flexDays > 1 ? 's' : ''})` : ''}</span>
                                <span>{w.type === 'room' ? `${w.rooms} room${w.rooms > 1 ? 's' : ''} (co-living)` : 'Entire home'}</span>
                                <span>{w.autoHold ? 'Auto-hold on' : 'Email only'}</span>
                            </p>
                        </div>
                        <span className={`badge ring-1 ${s.cls}`}>{s.label}</span>
                    </div>

                    {w.status === 'active' && (
                        <p className="mt-3 text-sm">
                            {w.position === 1 ? <b>You’re next in line.</b> : <>You’re <b>#{w.position}</b> in line.</>}
                            {w.strikes > 0 && <span className="text-ink-muted"> One offer went unclaimed, so you moved to the back.</span>}
                        </p>
                    )}
                    {w.closedReason && w.status !== 'active' && <p className="mt-3 text-sm text-ink-muted">{w.closedReason}.</p>}

                    {w.offers?.length > 0 && (
                        <ul className="mt-4 space-y-2">
                            {[...w.offers].reverse().map((o, i) => <OfferRow key={i} offer={o} />)}
                        </ul>
                    )}

                    <div className="mt-4 flex gap-4 text-sm">
                        {['active', 'offered', 'paused'].includes(w.status) && (
                            <button type="button" disabled={busy} onClick={() => act(`/watches/${w._id}`, 'DELETE')} className="inline-flex items-center gap-1 font-medium text-ink-muted hover:text-ink">
                                <FiX /> Stop watching
                            </button>
                        )}
                        {w.status === 'paused' && (
                            <button type="button" disabled={busy} onClick={() => act(`/watches/${w._id}/resume`, 'POST')} className="inline-flex items-center gap-1 font-medium text-forest-700 hover:underline">
                                <FiRefreshCw /> Resume
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </article>
    );
}

function CityWatchForm({ onCreated }) {
    const [cities, setCities] = useState([]);
    const [f, setF] = useState({ city: '', checkIn: todayISO(7), checkOut: todayISO(9), maxPrice: '', type: 'entire', flexDays: 1, autoHold: true });
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

    useEffect(() => {
        fetch(`${API_URL}/stats/cities`).then((r) => r.json()).then((d) => {
            const names = (Array.isArray(d) ? d : []).map((c) => c.name).filter(Boolean);
            setCities(names);
            setF((x) => ({ ...x, city: x.city || names[0] || '' }));
        }).catch(() => {});
    }, []);

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true); setMsg(null);
        try {
            const { watch, existing } = await radarFetch('/watches', {
                method: 'POST',
                body: { ...f, flexDays: Number(f.flexDays), maxPrice: f.maxPrice ? Number(f.maxPrice) : undefined },
            });
            setMsg({ ok: true, text: existing ? 'You’re already watching this.' : watch.status === 'offered' ? 'Found one already, it’s held for you below.' : 'Radar is on it.' });
            onCreated();
        } catch (err) {
            setMsg({ ok: false, text: err.message });
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={submit} className="card p-6">
            <h2 className="font-display text-xl font-semibold">Watch a whole city</h2>
            <p className="mt-1 text-sm text-ink-muted">No particular stay in mind? Radar grabs the first one that fits your dates and budget.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium">City
                    <select className="input mt-1.5" value={f.city} onChange={set('city')} required>
                        {cities.map((c) => <option key={c}>{c}</option>)}
                    </select>
                </label>
                <label className="text-sm font-medium">Budget per night (optional)
                    <input className="input mt-1.5" type="number" min="100" step="100" placeholder="e.g. 6000" value={f.maxPrice} onChange={set('maxPrice')} />
                </label>
                <label className="text-sm font-medium">Check-in
                    <input className="input mt-1.5" type="date" min={todayISO()} value={f.checkIn} onChange={set('checkIn')} required />
                </label>
                <label className="text-sm font-medium">Check-out
                    <input className="input mt-1.5" type="date" min={f.checkIn} value={f.checkOut} onChange={set('checkOut')} required />
                </label>
                <label className="text-sm font-medium">What to book
                    <select className="input mt-1.5" value={f.type} onChange={set('type')}>
                        <option value="entire">Entire home</option>
                        <option value="room">A room in a co-living home</option>
                    </select>
                </label>
                <label className="text-sm font-medium">Date flexibility
                    <select className="input mt-1.5" value={f.flexDays} onChange={set('flexDays')}>
                        {FLEX.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
                    </select>
                </label>
            </div>
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-forest-700" checked={f.autoHold} onChange={set('autoHold')} />
                Hold the first match for me automatically (nothing is charged until I pay)
            </label>
            {msg && <p className={`mt-3 text-sm ${msg.ok ? 'text-forest-700' : 'text-red-600'}`} role="status">{msg.text}</p>}
            <button className="btn-primary mt-5" disabled={busy}>{busy ? 'Starting…' : 'Start watching'}</button>
        </form>
    );
}

export default function RadarPage() {
    const [watches, setWatches] = useState(null);
    const [error, setError] = useState('');
    const load = useCallback(() => {
        radarFetch('/watches').then((d) => setWatches(d.watches)).catch((e) => setError(e.message));
    }, []);

    useEffect(() => {
        load();
        const t = setInterval(load, 15_000);   // offers arrive asynchronously
        return () => clearInterval(t);
    }, [load]);

    const open = (watches || []).filter((w) => ['active', 'offered', 'paused'].includes(w.status));
    const past = (watches || []).filter((w) => !['active', 'offered', 'paused'].includes(w.status));

    return (
        <main className="container-page pb-20 pt-28">
            <Seo title="Stay Radar" description="Join the waitlist for sold-out stays. When someone cancels, Boulevard holds it for the next guest in line." noindex />
            <header className="max-w-3xl">
                <span className="badge bg-clay-50 text-clay-700 ring-1 ring-clay-200"><HiSparkles /> Only on Boulevard</span>
                <h1 className="mt-4 font-display text-4xl font-semibold sm:text-5xl">Stay Radar</h1>
                <p className="mt-3 text-lg text-ink-muted">A fair waitlist for sold-out stays. When a room frees up, it goes to whoever has waited longest, and it’s held for them before anyone else can grab it.</p>
            </header>

            <ol className="mt-10 grid gap-4 sm:grid-cols-3">
                {STEPS.map((s, i) => (
                    <li key={s.title} className="rounded-3xl bg-white p-5 ring-1 ring-ink/5">
                        <span className="grid h-10 w-10 place-items-center rounded-full bg-forest-50 text-forest-700"><s.icon /></span>
                        <p className="mt-3 font-semibold">{i + 1}. {s.title}</p>
                        <p className="mt-1 text-sm text-ink-muted">{s.text}</p>
                    </li>
                ))}
            </ol>

            <div className="mt-12 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
                <section aria-labelledby="my-watches">
                    <h2 id="my-watches" className="font-display text-2xl font-semibold">Your watches</h2>
                    {error && <p className="mt-4 text-red-600">{error}</p>}
                    {!watches && !error && <div className="mt-4 h-40 animate-pulse rounded-3xl bg-sand-100" />}
                    {watches && !open.length && (
                        <div className="mt-4 rounded-3xl bg-white p-8 text-center ring-1 ring-ink/5">
                            <FiPause className="mx-auto text-ink-muted" size={22} />
                            <p className="mt-3 font-medium">Nothing on your radar yet</p>
                            <p className="mt-1 text-sm text-ink-muted">Open a sold-out stay and choose “Join the waitlist”, or watch a whole city.</p>
                        </div>
                    )}
                    <div className="mt-4 space-y-4">{open.map((w) => <WatchCard key={w._id} w={w} onChange={load} />)}</div>
                    {past.length > 0 && (
                        <>
                            <h3 className="mt-10 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-ink-muted"><FiCheck /> History</h3>
                            <div className="mt-3 space-y-4 opacity-80">{past.map((w) => <WatchCard key={w._id} w={w} onChange={load} />)}</div>
                        </>
                    )}
                </section>
                <aside><div className="lg:sticky lg:top-28"><CityWatchForm onCreated={() => { load(); setTimeout(load, 2000); setTimeout(load, 6000); }} /></div></aside>
            </div>
        </main>
    );
}
