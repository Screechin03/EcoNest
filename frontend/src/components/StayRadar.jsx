import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiCheck, FiLock, FiBell, FiUsers } from 'react-icons/fi';
import { API_URL } from '../config';

export const FLEX = [
    { v: 0, label: 'Exact dates' },
    { v: 1, label: '± 1 day' },
    { v: 2, label: '± 2 days' },
    { v: 3, label: '± 3 days' },
];
const toISO = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

export async function radarFetch(path, { method = 'GET', body } = {}) {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/radar${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
}

export function useDemand(listingId) {
    const [waiting, setWaiting] = useState(null);
    useEffect(() => {
        if (!listingId) return undefined;
        let live = true;
        radarFetch(`/demand/${listingId}`).then((d) => live && setWaiting(d.waiting)).catch(() => {});
        return () => { live = false; };
    }, [listingId]);
    return waiting;
}

/**
 * Shown when a stay is sold out for the chosen dates: join the waitlist, and
 * Stay Radar holds it for you the moment someone cancels.
 */
export function RadarJoin({ listing, startDate, endDate, type = 'entire', rooms = 1, className = '' }) {
    const navigate = useNavigate();
    const waiting = useDemand(listing?._id);
    const [flexDays, setFlex] = useState(1);
    const [autoHold, setAutoHold] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [joined, setJoined] = useState(null);

    const join = async () => {
        if (!localStorage.getItem('token')) return navigate('/login', { state: { from: `/listing/${listing._id}` } });
        setBusy(true); setError('');
        try {
            const { watch } = await radarFetch('/watches', {
                method: 'POST',
                body: { listingId: listing._id, checkIn: toISO(startDate), checkOut: toISO(endDate), flexDays, type, rooms, autoHold },
            });
            setJoined(watch);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    };

    if (joined) {
        return (
            <div className={`rounded-2xl bg-forest-50 p-5 ring-1 ring-forest-200 ${className}`} role="status">
                <p className="flex items-center gap-2 font-semibold text-forest-800"><FiCheck /> You’re on Stay Radar</p>
                <p className="mt-1 text-sm text-ink-soft">
                    {joined.position ? <>You’re <b>#{joined.position}</b> in line. </> : null}
                    {joined.autoHold
                        ? <>If it frees up, we’ll hold it for you for {joined.offerMinutes} minutes and email you a link to pay.</>
                        : <>If it frees up, we’ll email you straight away.</>}
                </p>
                <Link to="/radar" className="mt-3 inline-block text-sm font-semibold text-forest-700 underline-offset-4 hover:underline">See my Radar</Link>
            </div>
        );
    }

    return (
        <div className={`rounded-2xl bg-sand-50 p-5 ring-1 ring-ink/10 ${className}`}>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="flex items-center gap-2 font-semibold"><FiBell className="text-clay-600" /> Sold out? Join Stay Radar</p>
                    <p className="mt-1 text-sm text-ink-muted">When someone cancels, the next guest in line gets it, held for them. No refreshing.</p>
                </div>
                {waiting > 0 && (
                    <span className="badge shrink-0 bg-white text-ink-soft ring-1 ring-ink/10"><FiUsers /> {waiting} waiting</span>
                )}
            </div>

            <fieldset className="mt-4">
                <legend className="text-xs font-medium uppercase tracking-wider text-ink-muted">How flexible are your dates?</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                    {FLEX.map((f) => (
                        <button
                            key={f.v}
                            type="button"
                            aria-pressed={flexDays === f.v}
                            onClick={() => setFlex(f.v)}
                            className={`rounded-full px-3 py-1.5 text-sm ring-1 transition ${flexDays === f.v ? 'bg-forest-700 text-white ring-forest-700' : 'bg-white text-ink-soft ring-ink/10 hover:ring-ink/25'}`}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>
            </fieldset>

            <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-forest-700" checked={autoHold} onChange={(e) => setAutoHold(e.target.checked)} />
                <span>
                    <span className="flex items-center gap-1.5 font-medium"><FiLock size={13} /> Hold it for me automatically</span>
                    <span className="block text-ink-muted">Nothing is charged until you pay. Unclaimed holds pass to the next guest.</span>
                </span>
            </label>

            {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}
            <button type="button" onClick={join} disabled={busy} className="btn-primary mt-4 w-full">
                {busy ? 'Joining…' : 'Join the waitlist'}
            </button>
        </div>
    );
}
