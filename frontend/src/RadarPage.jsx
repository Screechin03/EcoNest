import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Seo from './components/Seo';
import Countdown from './components/Countdown';
import AccountTabs from './components/AccountTabs';
import { FLEX, radarFetch } from './components/StayRadar';
import { API_URL } from './config';
import { formatINR } from './services/aiService';

const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const todayISO = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const OPEN = ['active', 'offered', 'paused'];
const ordinal = (n) => {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    return `${n}${teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
};

function Status({ w }) {
    const hold = [...(w.offers || [])].reverse().find((o) => o.kind === 'hold' && o.outcome === 'pending' && o.booking?.status === 'pending');
    if (w.status === 'offered' && hold) {
        return (
            <div className="flex flex-col items-start gap-2 sm:items-end">
                <p className="text-sm font-medium text-clay-700">
                    Held for you · <Countdown until={hold.booking.holdExpiresAt} expired="expiring" /> left
                </p>
                <Link to={`/checkout/${hold.booking._id}`} className="btn-primary py-2">Review and pay {formatINR(hold.price)}</Link>
            </div>
        );
    }
    if (w.status === 'active') {
        return (
            <p className="text-sm text-ink">
                <span className="num font-medium">{w.position === 1 ? 'Next in line' : `${ordinal(w.position)} in line`}</span>
            </p>
        );
    }
    const text = { booked: 'Booked', paused: 'Paused', expired: 'Ended', cancelled: 'Left waitlist' }[w.status] || w.status;
    return <p className="text-sm text-ink-muted">{text}</p>;
}

function History({ offers }) {
    const past = (offers || []).filter((o) => o.outcome !== 'pending');
    if (!past.length) return null;
    const label = { lapsed: 'not paid in time, passed on', declined: 'released', booked: 'booked', notified: 'emailed' };
    return (
        <ul className="mt-2 space-y-0.5 text-[13px] text-ink-muted">
            {past.map((o, i) => (
                <li key={i}>
                    {o.kind === 'hold' ? 'Offered' : 'Available'} {o.listing?.title && `· ${o.listing.title} `}· {day(o.start)}–{day(o.end)}{o.price ? ` · ${formatINR(o.price)}` : ''} · {label[o.outcome] || o.outcome}
                </li>
            ))}
        </ul>
    );
}

function WatchRow({ w, onChange }) {
    const [busy, setBusy] = useState(false);
    const title = w.mode === 'listing' ? (w.listing?.title || 'A stay') : `Any stay in ${w.cityLabel}`;
    const found = w.mode === 'city' ? [...(w.offers || [])].reverse().find((o) => o.outcome === 'pending' || o.outcome === 'booked') : null;
    const image = w.mode === 'listing' ? w.listing?.images?.[0] : found?.listing?.images?.[0];
    const act = async (path, method) => {
        setBusy(true);
        try { await radarFetch(path, { method }); onChange(); } catch { setBusy(false); }
    };
    const meta = [
        `${day(w.checkIn)} – ${day(w.checkOut)}${w.flexDays ? `, ± ${w.flexDays} day${w.flexDays > 1 ? 's' : ''}` : ''}`,
        w.type === 'room' ? `${w.rooms} room${w.rooms > 1 ? 's' : ''} in a shared home` : 'Entire home',
        w.maxPrice ? `up to ${formatINR(w.maxPrice)} a night` : null,
        w.autoHold ? null : 'email only',
    ].filter(Boolean).join(' · ');

    return (
        <li className="grid grid-cols-[72px_1fr] gap-x-4 gap-y-3 py-5 sm:grid-cols-[96px_1fr_auto] sm:gap-x-6">
            {image ? (
                <img src={image} alt="" className="aspect-[4/3] w-full rounded-md object-cover" />
            ) : (
                <div className="grid aspect-[4/3] w-full place-items-center rounded-md bg-sand-100 font-display text-xl text-ink-soft">{w.cityLabel?.[0]}</div>
            )}
            <div className="min-w-0">
                <h3 className="truncate font-medium text-ink">
                    {w.mode === 'listing' && w.listing?._id ? <Link to={`/listing/${w.listing._id}`} className="hover:underline">{title}</Link> : title}
                </h3>
                <p className="mt-0.5 text-sm text-ink-soft">{meta}</p>
                {found?.listing?.title && <p className="mt-1 text-sm text-ink">Found: {found.listing.title}, {day(found.start)}–{day(found.end)}</p>}
                {w.status === 'active' && w.strikes > 0 && <p className="mt-1 text-[13px] text-ink-muted">An earlier offer wasn’t paid in time, so you moved to the back of the line.</p>}
                {w.status === 'paused' && <p className="mt-1 text-[13px] text-ink-muted">Paused after two offers weren’t paid in time.</p>}
                <History offers={w.offers} />
                {OPEN.includes(w.status) && (
                    <div className="mt-2 flex gap-4 text-[13px]">
                        {w.status === 'paused' && <button type="button" disabled={busy} onClick={() => act(`/watches/${w._id}/resume`, 'POST')} className="link">Resume</button>}
                        <button type="button" disabled={busy} onClick={() => act(`/watches/${w._id}`, 'DELETE')} className="text-ink-muted hover:text-ink">Leave waitlist</button>
                    </div>
                )}
            </div>
            <div className="col-start-2 sm:col-start-auto sm:text-right"><Status w={w} /></div>
        </li>
    );
}

function CityForm({ onCreated, onClose }) {
    const [cities, setCities] = useState([]);
    const [f, setF] = useState({ city: '', checkIn: todayISO(7), checkOut: todayISO(9), maxPrice: '', type: 'entire', flexDays: 1, autoHold: true });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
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
        setBusy(true); setError('');
        try {
            await radarFetch('/watches', { method: 'POST', body: { ...f, flexDays: Number(f.flexDays), maxPrice: f.maxPrice ? Number(f.maxPrice) : undefined } });
            onCreated();
            onClose();
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={submit} className="mb-2 rounded-lg border border-ink/10 bg-white p-5">
            <p className="text-sm text-ink-soft">No particular place in mind? We’ll hold the first stay in the city that fits your dates and budget.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_0.9fr_1fr]">
                <label className="text-[13px] font-medium text-ink-soft">City
                    <select className="input mt-1" value={f.city} onChange={set('city')} required>
                        {cities.map((c) => <option key={c}>{c}</option>)}
                    </select>
                </label>
                <label className="text-[13px] font-medium text-ink-soft">Check-in
                    <input className="input mt-1" type="date" min={todayISO()} value={f.checkIn} onChange={set('checkIn')} required />
                </label>
                <label className="text-[13px] font-medium text-ink-soft">Check-out
                    <input className="input mt-1" type="date" min={f.checkIn} value={f.checkOut} onChange={set('checkOut')} required />
                </label>
                <label className="text-[13px] font-medium text-ink-soft">Flexibility
                    <select className="input mt-1" value={f.flexDays} onChange={set('flexDays')}>
                        {FLEX.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
                    </select>
                </label>
                <label className="text-[13px] font-medium text-ink-soft">Max per night
                    <input className="input mt-1" type="number" min="100" step="100" placeholder="Any" value={f.maxPrice} onChange={set('maxPrice')} />
                </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-ink-soft">
                    <label className="flex items-center gap-2">
                        <select className="input w-auto py-1.5 text-[13px]" value={f.type} onChange={set('type')} aria-label="What to book">
                            <option value="entire">Entire home</option>
                            <option value="room">One room in a shared home</option>
                        </select>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="h-3.5 w-3.5 accent-forest-800" checked={f.autoHold} onChange={set('autoHold')} />
                        Hold the first match for me
                    </label>
                </div>
                <div className="flex gap-2">
                    <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
                    <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Start watching'}</button>
                </div>
            </div>
            {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
        </form>
    );
}

export default function RadarPage() {
    const [watches, setWatches] = useState(null);
    const [error, setError] = useState('');
    const [adding, setAdding] = useState(false);
    const load = useCallback(() => {
        radarFetch('/watches').then((d) => setWatches(d.watches)).catch((e) => setError(e.message));
    }, []);

    useEffect(() => {
        load();
        const t = setInterval(load, 15_000);   // offers arrive asynchronously
        return () => clearInterval(t);
    }, [load]);

    const refreshSoon = () => { load(); setTimeout(load, 2000); setTimeout(load, 6000); };
    const open = (watches || []).filter((w) => OPEN.includes(w.status));
    const closed = (watches || []).filter((w) => !OPEN.includes(w.status));

    return (
        <main className="container-page max-w-5xl pb-24 pt-24">
            <Seo title="Waitlist" noindex />
            <AccountTabs />
            <header className="page-header">
                <div>
                    <h1 className="page-title">Waitlist</h1>
                    <p className="page-lede">Stays you’re waiting on. When dates come free, whoever joined first gets a 30-minute hold, then the next person, and so on.</p>
                </div>
                {!adding && <button type="button" onClick={() => setAdding(true)} className="btn-secondary shrink-0">Watch a city</button>}
            </header>

            {adding && <div className="mt-6"><CityForm onCreated={refreshSoon} onClose={() => setAdding(false)} /></div>}

            {error && <p className="mt-6 text-sm text-red-700">{error}</p>}
            {!watches && !error && <div className="skeleton mt-6 h-24" />}

            {watches && !open.length && (
                <p className="mt-8 max-w-lg text-[15px] text-ink-soft">
                    You’re not waiting on anything. When a stay you want is booked for your dates, choose “Join waitlist” on its page.
                </p>
            )}
            {open.length > 0 && <ul className="divide-y divide-ink/10">{open.map((w) => <WatchRow key={w._id} w={w} onChange={load} />)}</ul>}

            {closed.length > 0 && (
                <section className="mt-14">
                    <h2 className="kicker">Closed</h2>
                    <ul className="mt-2 divide-y divide-ink/10 opacity-75">{closed.map((w) => <WatchRow key={w._id} w={w} onChange={load} />)}</ul>
                </section>
            )}
        </main>
    );
}
