import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
 * Inline waitlist option, shown in place of "Reserve" when the dates are taken.
 * Deliberately plain: one sentence, one choice, one button.
 */
export function RadarJoin({ listing, startDate, endDate, type = 'entire', rooms = 1, className = '' }) {
    const navigate = useNavigate();
    const waiting = useDemand(listing?._id);
    const [flexDays, setFlex] = useState(0);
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
            <div className={className} role="status">
                <p className="text-sm font-medium text-ink">You’re on the waitlist{joined.position ? `, number ${joined.position} in line` : ''}.</p>
                <p className="mt-1 text-sm text-ink-soft">
                    {joined.autoHold
                        ? `If these dates free up we’ll hold them for you for ${joined.offerMinutes} minutes and email you a link to pay.`
                        : 'If these dates free up we’ll email you straight away.'}{' '}
                    <Link to="/radar" className="link">View waitlist</Link>
                </p>
            </div>
        );
    }

    return (
        <div className={className}>
            <p className="text-sm text-ink-soft">
                {waiting > 0 ? `${waiting} ${waiting === 1 ? 'person is' : 'people are'} already waiting. ` : ''}
                Join the waitlist and you’ll be offered these dates in turn if they come free.
            </p>
            <div className="mt-3 flex items-center gap-2">
                <label className="sr-only" htmlFor="wl-flex">Date flexibility</label>
                <select id="wl-flex" value={flexDays} onChange={(e) => setFlex(Number(e.target.value))} className="input w-auto py-2 text-sm">
                    {FLEX.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
                </select>
                <button type="button" onClick={join} disabled={busy} className="btn-secondary flex-1">
                    {busy ? 'Joining…' : 'Join waitlist'}
                </button>
            </div>
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-[13px] text-ink-soft">
                <input type="checkbox" className="mt-0.5 h-3.5 w-3.5 accent-forest-800" checked={autoHold} onChange={(e) => setAutoHold(e.target.checked)} />
                Hold it for me automatically when it frees up. You only pay if you confirm.
            </label>
            {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
        </div>
    );
}
