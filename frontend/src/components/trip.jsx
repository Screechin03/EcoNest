import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_URL } from '../config';
import { formatINR } from '../services/aiService';

/** Pieces shared by Trips and the trip details page. */
export const DAY = 86_400_000;
export const fmt = (d, opts = {}) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...opts });
export const range = (b) => {
    const s = new Date(b.startDate), e = new Date(b.endDate);
    const sameYear = s.getFullYear() === e.getFullYear();
    return `${fmt(s, sameYear ? {} : { year: 'numeric' })} – ${fmt(e, { year: 'numeric' })}`;
};
export const nights = (b) => Math.max(1, Math.round((new Date(b.endDate) - new Date(b.startDate)) / DAY));
export const what = (b) => (b.type === 'room' ? `${b.rooms || 1} room${(b.rooms || 1) > 1 ? 's' : ''}, shared home` : 'Entire home');
export const place = (l) => [l?.area, l?.city].filter(Boolean).join(', ') || l?.location || '';

export function useApi(from = '/my-bookings') {
    const navigate = useNavigate();
    return useCallback(async (path, init = {}) => {
        const token = localStorage.getItem('token');
        if (!token) { navigate('/login', { state: { from } }); throw new Error('Sign in to see your trips.'); }
        const res = await fetch(`${API_URL}${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...init.headers } });
        if (res.status === 401) { localStorage.removeItem('token'); localStorage.removeItem('user'); navigate('/login', { state: { from } }); throw new Error('Your session ended. Sign in again.'); }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
        return data;
    }, [navigate, from]);
}

export function useNow(ms = 1000) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
    return now;
}

export function Photo({ listing, className = '' }) {
    const src = listing?.images?.[0];
    return src
        ? <img src={src} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />
        : <div className={`h-full w-full bg-sand-100 ${className}`} />;
}

export function CancelControl({ booking, onCancelled, api }) {
    const [step, setStep] = useState('idle'); // idle | confirm | working
    const [error, setError] = useState('');
    const paid = booking.status === 'confirmed' && booking.paymentId;
    const run = async () => {
        setStep('working'); setError('');
        try {
            const res = await api(`/bookings/${booking._id}`, { method: 'DELETE' });
            onCancelled(booking._id, res.refund === 'Refund initiated', booking.status === 'confirmed');
        } catch (e) { setError(e.message); setStep('confirm'); }
    };
    if (step === 'idle') return <button type="button" className="text-sm font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline" onClick={() => setStep('confirm')}>Cancel booking</button>;
    return (
        <div className="w-full rounded-lg border border-clay-200 bg-clay-50 p-4" role="group" aria-label="Confirm cancellation">
            <p className="text-sm text-ink">
                {paid ? <>Cancel and refund <span className="font-semibold num">{formatINR(booking.price)}</span> to your original payment method? Banks usually take 3–5 working days.</> : 'Release this hold? The dates become available to other guests.'}
            </p>
            {error && <p role="alert" className="mt-2 text-sm text-clay-700">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-primary bg-clay-700 hover:bg-clay-800" onClick={run} disabled={step === 'working'}>{step === 'working' ? 'Cancelling…' : paid ? 'Cancel and refund' : 'Release hold'}</button>
                <button type="button" className="btn-secondary" onClick={() => setStep('idle')} disabled={step === 'working'}>Keep it</button>
            </div>
        </div>
    );
}

