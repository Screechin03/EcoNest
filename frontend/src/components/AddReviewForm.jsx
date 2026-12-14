import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCheck, FiChevronDown, FiStar } from 'react-icons/fi';
import { API_URL } from '../config';

const WORDS = ['', 'Poor', 'Below what was promised', 'Fine', 'Good', 'Excellent'];
const ECO = [
    ['energyEfficiency', 'Energy', 'Efficient appliances, LED lights, solar'],
    ['waterConservation', 'Water', 'Low-flow taps, rainwater harvesting'],
    ['wasteManagement', 'Waste', 'Recycling and compost, little single-use plastic'],
    ['carbonFootprint', 'Getting around', 'Walkable, near public transport'],
];
const MAX = 1000;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const stayLabel = (b) => `${day(b.startDate)} – ${day(b.endDate)} ${new Date(b.endDate).getFullYear()}`;

/** Five stars as a radio group: arrow keys move, one colour, a word for the value. */
function Stars({ value, onChange, size = 26, label }) {
    const [hover, setHover] = useState(0);
    const shown = hover || value;
    return (
        <div className="flex items-center gap-3">
            <div role="radiogroup" aria-label={label} className="flex" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map((n) => (
                    <button
                        key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`}
                        tabIndex={value ? (value === n ? 0 : -1) : n === 1 ? 0 : -1}
                        onClick={() => onChange(value === n ? 0 : n)} onMouseEnter={() => setHover(n)}
                        onKeyDown={(e) => {
                            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.min(5, (value || 0) + 1)); }
                            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(1, (value || 2) - 1)); }
                        }}
                        className="rounded p-0.5 text-forest-800 outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
                    >
                        <FiStar size={size} strokeWidth={1.5} fill={n <= shown ? 'currentColor' : 'none'} className={n <= shown ? '' : 'text-ink/25'} />
                    </button>
                ))}
            </div>
            <span className="text-sm text-ink-soft" aria-live="polite">{shown ? WORDS[shown] : ''}</span>
        </div>
    );
}

export default function AddReviewForm({ listingId, onReviewAdded, userBookings = [] }) {
    const now = Date.now();
    const [reviewed, setReviewed] = useState(() => new Set()); // bookings this guest has already reviewed
    const hasBookings = userBookings.length > 0;
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token || !hasBookings) return undefined;
        let live = true;
        fetch(`${API_URL}/reviews/user/my-reviews?limit=100`, { headers: { Authorization: `Bearer ${token}` } })
            .then((r) => (r.ok ? r.json() : { reviews: [] }))
            .then((d) => live && setReviewed(new Set((d.reviews || []).map((r) => String(r.bookingId)))))
            .catch(() => {});
        return () => { live = false; };
    }, [hasBookings]);
    const mine = userBookings.filter((b) => (b.listing?._id || b.listing) === listingId && b.status === 'confirmed');
    const eligible = mine.filter((b) => new Date(b.startDate) <= now && !reviewed.has(String(b._id))).sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    const upcoming = mine.filter((b) => new Date(b.startDate) > now).sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0];

    const [open, setOpen] = useState(false);
    const [picked, setBookingId] = useState('');
    const [rating, setRating] = useState(0);
    const [comment, setComment] = useState('');
    const [eco, setEco] = useState({ energyEfficiency: 0, waterConservation: 0, wasteManagement: 0, carbonFootprint: 0 });
    const [showEco, setShowEco] = useState(false);
    const [state, setState] = useState({ status: 'idle', error: '' });

    // Bookings load after the page, so default to the latest stay at render time, not at mount.
    const bookingId = eligible.some((b) => b._id === picked) ? picked : eligible[0]?._id;

    if (!eligible.length) {
        return (
            <p className="rounded-lg border border-ink/10 bg-white px-4 py-3 text-sm text-ink-soft">
                {mine.some((b) => reviewed.has(String(b._id)))
                    ? <>Thanks for reviewing your stay here. It counts toward this home’s Fidelity score.</>
                    : upcoming
                    ? <>You’re staying here from <span className="font-medium text-ink">{day(upcoming.startDate)}</span>. You can review it once your stay begins.</>
                    : <>Every review here comes from a guest who paid for a stay. <Link to="/my-bookings" className="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">Stayed here?</Link> You can review it from the day you check in.</>}
            </p>
        );
    }

    if (state.status === 'done') {
        return (
            <div role="status" className="flex items-start gap-3 rounded-lg border border-forest-200 bg-forest-50 px-4 py-3">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-forest-800 text-white"><FiCheck size={12} strokeWidth={3} /></span>
                <p className="text-sm text-forest-900">Thanks. Your review is live, and it counts toward this home’s Fidelity score at the next update.</p>
            </div>
        );
    }

    if (!open) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white px-4 py-3">
                <p className="text-sm text-ink-soft">You stayed here {stayLabel(eligible[0])}. How was it?</p>
                <button type="button" className="btn-secondary py-2" onClick={() => setOpen(true)}>Write a review</button>
            </div>
        );
    }

    const submit = async (e) => {
        e.preventDefault();
        if (!rating) return setState({ status: 'idle', error: 'Choose a rating from 1 to 5.' });
        if (comment.trim().length < 10) return setState({ status: 'idle', error: 'Write at least a sentence, so other guests know why.' });
        setState({ status: 'sending', error: '' });
        try {
            const res = await fetch(`${API_URL}/reviews`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
                body: JSON.stringify({ listingId, bookingId, rating, comment: comment.trim(), sustainability: eco }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || data.error || 'Could not send your review. Try again.');
            setState({ status: 'done', error: '' });
            onReviewAdded?.(data.review);
        } catch (err) {
            setState({ status: 'idle', error: err.message });
        }
    };

    return (
        <form onSubmit={submit} className="rounded-xl border border-ink/10 bg-white p-5 sm:p-6" aria-labelledby="review-title" noValidate>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="review-title" className="font-display text-[1.25rem] font-medium">Review your stay</h3>
                <p className="text-[13px] text-ink-muted">Shown publicly with your first name</p>
            </div>

            {eligible.length > 1 ? (
                <fieldset className="mt-4">
                    <legend className="text-sm font-medium text-ink">Which stay?</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                        {eligible.map((b) => (
                            <label key={b._id} className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm transition ${bookingId === b._id ? 'border-ink bg-ink text-white' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>
                                <input type="radio" name="stay" value={b._id} checked={bookingId === b._id} onChange={() => setBookingId(b._id)} className="sr-only" />
                                {stayLabel(b)}
                            </label>
                        ))}
                    </div>
                </fieldset>
            ) : (
                <p className="mt-1 text-sm text-ink-muted">Your stay, {stayLabel(eligible[0])}</p>
            )}

            <div className="mt-5">
                <p className="text-sm font-medium text-ink" id="overall">Overall</p>
                <div className="mt-1.5"><Stars value={rating} onChange={setRating} label="Overall rating" /></div>
            </div>

            <div className="mt-5">
                <div className="flex items-baseline justify-between">
                    <label htmlFor="review-text" className="text-sm font-medium text-ink">What should the next guest know?</label>
                    <span className={`text-[13px] num ${comment.length > MAX - 50 ? 'text-clay-700' : 'text-ink-muted'}`}>{comment.length}/{MAX}</span>
                </div>
                <textarea
                    id="review-text" rows={5} maxLength={MAX} value={comment} onChange={(e) => setComment(e.target.value)}
                    className="input mt-1.5 resize-y" placeholder="What matched the listing, what didn’t, and who it suits."
                />
            </div>

            <div className="mt-5 border-t border-ink/10 pt-4">
                <button type="button" onClick={() => setShowEco((v) => !v)} aria-expanded={showEco} className="flex w-full items-center justify-between gap-3 text-left">
                    <span>
                        <span className="text-sm font-medium text-ink">How green was it?</span>
                        <span className="ml-2 text-[13px] text-ink-muted">optional</span>
                    </span>
                    <FiChevronDown className={`shrink-0 text-ink-muted transition ${showEco ? 'rotate-180' : ''}`} />
                </button>
                {showEco && (
                    <ul className="mt-3 divide-y divide-ink/10">
                        {ECO.map(([key, name, hint]) => (
                            <li key={key} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6">
                                <div>
                                    <p className="text-sm font-medium text-ink">{name}</p>
                                    <p className="text-[13px] text-ink-muted">{hint}</p>
                                </div>
                                <Stars value={eco[key]} onChange={(v) => setEco((p) => ({ ...p, [key]: v }))} size={18} label={`${name} rating`} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {state.error && <p role="alert" className="mt-4 text-sm text-clay-700">{state.error}</p>}

            <div className="mt-5 flex flex-wrap items-center gap-3">
                <button type="submit" className="btn-primary" disabled={state.status === 'sending'}>{state.status === 'sending' ? 'Posting…' : 'Post review'}</button>
                <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setOpen(false)}>Not now</button>
            </div>
        </form>
    );
}
