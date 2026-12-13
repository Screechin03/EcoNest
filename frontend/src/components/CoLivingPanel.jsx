import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiUsers, FiCheck, FiMinus, FiPlus, FiAlertCircle, FiInfo } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import { API_URL } from '../config';
import { formatINR } from '../services/aiService';
import { RadarJoin } from './StayRadar';

export const VIBES = ['Early riser', 'Night owl', 'Works from home', 'Quiet evenings', 'Social', 'Cooks often', 'Vegetarian kitchen', 'Non-smoker', 'Pet lover', 'Fitness'];
const CLASHES = [['Early riser', 'Night owl'], ['Quiet evenings', 'Social']];
const toISO = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/**
 * Vibe match with the guests already booked: shared traits raise it, known
 * clashes (night owl vs early riser) lower it. Housemates stay anonymous.
 */
export function vibeMatch(mine, housemates) {
    const others = housemates.filter((h) => h.vibe?.length);
    if (!mine.length || !others.length) return null;
    const per = others.map((h) => {
        const shared = h.vibe.filter((v) => mine.includes(v)).length;
        const clashes = CLASHES.filter(([a, b]) => (mine.includes(a) && h.vibe.includes(b)) || (mine.includes(b) && h.vibe.includes(a))).length;
        return Math.max(0, Math.min(100, 60 + shared * 15 - clashes * 30));
    });
    return Math.round(per.reduce((a, b) => a + b, 0) / per.length);
}

export default function CoLivingPanel({ listing, startDate, endDate }) {
    const navigate = useNavigate();
    const [avail, setAvail] = useState(null);
    const [error, setError] = useState('');
    const [mine, setMine] = useState([]);
    const [rooms, setRooms] = useState(1);
    const [busy, setBusy] = useState(false);
    const start = toISO(startDate), end = toISO(endDate);

    useEffect(() => {
        if (!start || !end || start >= end) return undefined;
        const ctrl = new AbortController();
        setError('');
        fetch(`${API_URL}/bookings/availability/${listing._id}?start=${start}&end=${end}`, { signal: ctrl.signal })
            .then((r) => r.json().then((d) => (r.ok ? d : Promise.reject(new Error(d.error)))))
            .then((d) => { setAvail(d); setRooms((n) => Math.max(1, Math.min(n, d.roomsFree || 1))); })
            .catch((e) => { if (e.name !== 'AbortError') setError(e.message); });
        return () => ctrl.abort();
    }, [listing._id, start, end]);

    const match = useMemo(() => (avail ? vibeMatch(mine, avail.housemates) : null), [mine, avail]);
    const taken = avail ? avail.totalRooms - avail.roomsFree : 0;
    const nights = avail?.quotes?.room?.nights || 0;

    const book = async () => {
        const token = localStorage.getItem('token');
        if (!token) return navigate('/login', { state: { from: `/listing/${listing._id}` } });
        setBusy(true); setError('');
        try {
            const res = await fetch(`${API_URL}/bookings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ listing: listing._id, startDate: start, endDate: end, type: 'room', rooms, guests: rooms, vibe: mine }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || data.errors?.[0]?.msg || 'Could not hold the room');
            navigate(`/checkout/${data.booking._id}`);
        } catch (e) {
            setError(e.message); setBusy(false);
        }
    };

    return (
        <section aria-labelledby="coliving-title" className="card mb-8 overflow-hidden">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/5 p-6 sm:p-8">
                <div>
                    <h2 id="coliving-title" className="font-display text-2xl font-semibold sm:text-3xl">Co-live here</h2>
                    <p className="mt-1 text-ink-muted">Book just a room. The other rooms stay open to fellow travellers.</p>
                </div>
                <span className="badge bg-clay-50 text-clay-700 ring-1 ring-clay-200"><HiSparkles /> Only on Boulevard</span>
            </header>

            <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.1fr_1fr]">
                <div>
                    <p className="text-sm font-medium text-ink-soft">
                        {avail ? <>{avail.roomsFree} of {avail.totalRooms} rooms free · {start} → {end}</> : 'Pick dates above to see who’s staying'}
                    </p>
                    <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {Array.from({ length: listing.beds }).map((_, i) => {
                            const h = avail?.housemates?.flatMap((x) => Array(x.rooms).fill(x))[i];
                            const isTaken = avail && i < taken;
                            return (
                                <li key={i} className={`rounded-2xl p-4 ring-1 ${isTaken ? 'bg-sand-100 ring-ink/5' : 'bg-forest-50 ring-forest-200'}`}>
                                    <p className="flex items-center justify-between text-sm font-medium">
                                        Room {i + 1}
                                        {isTaken ? <FiUsers className="text-ink-muted" /> : <FiCheck className="text-forest-600" />}
                                    </p>
                                    <p className={`mt-1 text-xs ${isTaken ? 'text-ink-muted' : 'text-forest-700'}`}>{isTaken ? (h ? 'A housemate' : 'Booked') : 'Available'}</p>
                                    {isTaken && h?.vibe?.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1">
                                            {h.vibe.slice(0, 3).map((v) => <span key={v} className="rounded-full bg-white px-2 py-0.5 text-[11px] text-ink-soft ring-1 ring-ink/10">{v}</span>)}
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {avail?.houseRules?.length > 0 && (
                        <div className="mt-6">
                            <p className="text-sm font-medium">House rules</p>
                            <ul className="mt-2 space-y-1 text-sm text-ink-soft">
                                {avail.houseRules.map((r) => <li key={r} className="flex gap-2"><FiCheck className="mt-0.5 shrink-0 text-forest-600" /> {r}</li>)}
                            </ul>
                        </div>
                    )}
                </div>

                <div className="rounded-3xl bg-sand-50 p-6 ring-1 ring-ink/5">
                    <p className="text-sm font-medium">Your housemate vibe <span className="font-normal text-ink-muted">(optional, shown anonymously)</span></p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {VIBES.map((v) => {
                            const on = mine.includes(v);
                            return (
                                <button key={v} type="button" aria-pressed={on}
                                    onClick={() => setMine((m) => (on ? m.filter((x) => x !== v) : m.length < 6 ? [...m, v] : m))}
                                    className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition ${on ? 'bg-forest-700 text-white ring-forest-700' : 'bg-white text-ink-soft ring-ink/10 hover:ring-forest-300'}`}>
                                    {v}
                                </button>
                            );
                        })}
                    </div>
                    {match !== null && (
                        <div className="mt-5">
                            <div className="flex items-baseline justify-between text-sm">
                                <span className="font-medium">Vibe match with current housemates</span>
                                <span className={`font-display text-2xl font-semibold ${match >= 70 ? 'text-forest-700' : match >= 45 ? 'text-clay-600' : 'text-red-600'}`}>{match}%</span>
                            </div>
                            <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-forest-600 transition-all" style={{ width: `${match}%` }} /></div>
                        </div>
                    )}

                    {avail && (
                        <div className="mt-6 border-t border-ink/10 pt-5">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-display text-3xl font-semibold">{formatINR(avail.roomPrice * rooms)}<span className="text-base font-normal text-ink-muted"> / night</span></p>
                                    <p className="text-xs text-ink-muted">vs {formatINR(avail.entirePrice)} for the whole home{nights ? ` · ${formatINR(avail.roomPrice * rooms * nights)} for ${nights} night${nights > 1 ? 's' : ''}` : ''}</p>
                                </div>
                                {avail.roomsFree > 1 && (
                                    <div className="flex items-center gap-2 rounded-full bg-white p-1 ring-1 ring-ink/10">
                                        <button type="button" aria-label="Fewer rooms" className="grid h-8 w-8 place-items-center rounded-full hover:bg-ink/5" onClick={() => setRooms((n) => Math.max(1, n - 1))}><FiMinus /></button>
                                        <span className="w-5 text-center text-sm font-medium tabular-nums">{rooms}</span>
                                        <button type="button" aria-label="More rooms" className="grid h-8 w-8 place-items-center rounded-full hover:bg-ink/5" onClick={() => setRooms((n) => Math.min(avail.roomsFree, n + 1))}><FiPlus /></button>
                                    </div>
                                )}
                            </div>
                            {avail.roomsFree ? (
                                <button type="button" className="btn-primary btn-lg mt-5 w-full" onClick={book} disabled={busy || !avail.roomsFree}>
                                    {avail.roomsFree ? (busy ? 'Holding your room…' : `Book ${rooms} room${rooms > 1 ? 's' : ''}`) : 'No rooms left for these dates'}
                                </button>
                            ) : (
                                <RadarJoin listing={listing} startDate={start} endDate={end} type="room" rooms={1} className="mt-5" />
                            )}
                            <p className="mt-3 flex items-start gap-2 text-xs text-ink-muted"><FiInfo className="mt-0.5 shrink-0" /> We hold the room for 15 minutes while you pay. Nobody else can take it in that time.</p>
                        </div>
                    )}
                    {error && <p role="alert" className="mt-4 flex gap-2 text-sm text-red-700"><FiAlertCircle className="mt-0.5 shrink-0" /> {error}</p>}
                </div>
            </div>
        </section>
    );
}
