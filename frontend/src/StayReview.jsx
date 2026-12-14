import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { FiArrowLeft, FiCheck, FiLock, FiGlobe } from 'react-icons/fi';
import Seo from './components/Seo';
import { range, place, useApi, Photo } from './components/trip';

const WORDS = ['', 'Poor', 'Below par', 'Good', 'Great', 'Wonderful'];
const ASPECTS = [
    ['cleanliness', 'Cleanliness'], ['accuracy', 'Matched the listing'], ['checkIn', 'Check-in'], ['communication', 'Host communication'],
    ['location', 'Location'], ['utilities', 'Wifi, water, power'], ['value', 'Value for money'],
];
const ISSUES = [
    ['noise', 'Noise'], ['cleanliness', 'Not clean'], ['wifi', 'Wifi'], ['water', 'Water'], ['power', 'Power cuts'], ['ac', 'AC'],
    ['safety', 'Safety'], ['access', 'Getting in'], ['pests', 'Pests'], ['not_as_described', 'Not as described'], ['host', 'Host'], ['other', 'Other'],
];

function Star({ filled, size = 30 }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className={filled ? 'text-clay-600' : 'text-ink/15'}>
            <path fill="currentColor" d="M12 2.8l2.83 5.73 6.32.92-4.57 4.46 1.08 6.3L12 17.24l-5.66 2.97 1.08-6.3L2.85 9.45l6.32-.92L12 2.8z" />
        </svg>
    );
}

function Overall({ value, onChange }) {
    const [hover, setHover] = useState(0);
    const shown = hover || value;
    return (
        <div>
            <div role="radiogroup" aria-label="Overall rating" className="flex gap-1" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5, ${WORDS[n]}`}
                        onMouseEnter={() => setHover(n)} onClick={() => onChange(n)}
                        className="rounded-md p-1 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700/30">
                        <Star filled={n <= shown} size={40} />
                    </button>
                ))}
            </div>
            <p className="mt-1 h-5 text-sm font-medium text-ink-soft" aria-live="polite">{shown ? WORDS[shown] : 'Tap a star'}</p>
        </div>
    );
}

function Scale({ label, value, onChange }) {
    return (
        <div className="flex items-center justify-between gap-3 py-2">
            <span className="text-[14px] text-ink">{label}</span>
            <div className="flex shrink-0 overflow-hidden rounded-md border border-ink/15" role="radiogroup" aria-label={label}>
                {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`}
                        onClick={() => onChange(value === n ? undefined : n)}
                        className={`h-9 w-9 border-l border-ink/10 text-sm num transition first:border-l-0 ${value >= n ? 'bg-forest-900 text-white' : 'bg-white text-ink-soft hover:bg-sand-100'}`}>
                        {n}
                    </button>
                ))}
            </div>
        </div>
    );
}

function Block({ icon, title, hint, children }) {
    return (
        <section className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-7">
            <h2 className="flex items-center gap-2 font-display text-[1.35rem] font-medium">{icon}{title}</h2>
            {hint && <p className="mt-1 text-sm text-ink-muted">{hint}</p>}
            <div className="mt-5">{children}</div>
        </section>
    );
}

/**
 * Post-stay page, linked from the "How was your stay?" email and from Trips.
 * One overall rating, an optional public review, and private ratings that only
 * Boulevard sees (they feed the Fidelity scorer, weighted above public stars).
 */
export default function StayReview() {
    const { bookingId } = useParams();
    const [search] = useSearchParams();
    const api = useApi(`/review/${bookingId}`);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [overall, setOverall] = useState(() => { const s = Number(search.get('stars')); return s >= 1 && s <= 5 ? s : 0; });
    const [comment, setComment] = useState('');
    const [ratings, setRatings] = useState({});
    const [wouldReturn, setWouldReturn] = useState(null);
    const [issues, setIssues] = useState([]);
    const [note, setNote] = useState('');
    const [state, setState] = useState({ status: 'idle', error: '' });

    useEffect(() => {
        api(`/feedback/stay/${bookingId}`).then((d) => {
            setData(d);
            const f = d.feedback;
            if (f) {
                const { overall: o, ...rest } = f.ratings || {};
                setOverall((cur) => cur || o || d.review?.rating || 0);
                setRatings(rest); setWouldReturn(f.wouldReturn ?? null); setIssues(f.issues || []); setNote(f.note || '');
            } else if (d.review) setOverall((cur) => cur || d.review.rating);
        }).catch((e) => setError(e.message));
    }, [api, bookingId]);

    const b = data?.booking;
    const l = b?.listing || {};
    const first = useMemo(() => (JSON.parse(localStorage.getItem('user') || '{}').name || '').split(' ')[0], []);
    const ended = b && new Date(b.endDate) <= new Date();

    const submit = async (e) => {
        e.preventDefault();
        if (!overall) { setState({ status: 'error', error: 'Choose an overall rating first.' }); return; }
        setState({ status: 'sending', error: '' });
        try {
            await api('/feedback', { method: 'POST', body: JSON.stringify({ booking: b._id, ratings: { ...ratings, overall }, wouldReturn: wouldReturn ?? undefined, issues, note: note.trim() || undefined }) });
            if (comment.trim() && !data.review) {
                await api('/reviews', { method: 'POST', body: JSON.stringify({ listingId: l._id, bookingId: b._id, rating: overall, comment: comment.trim() }) });
            }
            setState({ status: 'done', error: '', publicSent: Boolean(comment.trim() && !data.review) });
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) { setState({ status: 'error', error: err.message }); }
    };

    if (error) {
        return (
            <main className="container-page max-w-3xl pb-24 pt-28">
                <h1 className="font-display text-3xl">We couldn’t open this stay</h1>
                <p className="mt-2 text-ink-soft">{error === 'Stay not found' ? 'It may belong to a different account. Sign in with the email the booking was made with.' : error}</p>
                <Link to="/my-bookings" className="btn-secondary mt-6 inline-flex">Back to Trips</Link>
            </main>
        );
    }
    if (!data) {
        return (
            <main className="container-page max-w-3xl pb-24 pt-28" aria-busy="true">
                <div className="h-24 animate-pulse rounded-2xl bg-sand-100" />
                <div className="mt-6 h-64 animate-pulse rounded-2xl bg-sand-100" />
            </main>
        );
    }

    const header = (
        <header className="flex items-center gap-4 sm:gap-6">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl sm:h-28 sm:w-28"><Photo listing={l} /></div>
            <div className="min-w-0">
                <p className="eyebrow text-forest-700">Your stay · {range(b)}</p>
                <h1 className="mt-1.5 font-display text-[1.8rem] font-medium leading-[1.1] sm:text-[2.4rem]">
                    {state.status === 'done' ? `Thank you${first ? `, ${first}` : ''}.` : <>How was <span className="text-forest-800">{l.title}</span>?</>}
                </h1>
                <p className="mt-1 text-[15px] text-ink-muted">{place(l)}{l.owner?.name ? ` · hosted by ${l.owner.name}` : ''}</p>
            </div>
        </header>
    );

    return (
        <>
            <Seo title={`Review · ${l.title || 'your stay'}`} noindex />
            <main className="container-page max-w-3xl pb-24 pt-24 sm:pt-28">
                <Link to="/my-bookings" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"><FiArrowLeft size={14} /> Trips</Link>
                <div className="mt-6">{header}</div>

                {b.status !== 'confirmed' ? (
                    <p className="mt-10 rounded-xl border border-ink/10 bg-white p-5 text-ink-soft">This booking was {b.status === 'cancelled' ? 'cancelled' : 'never paid'}, so there’s nothing to review.</p>
                ) : !ended ? (
                    <p className="mt-10 rounded-xl border border-ink/10 bg-white p-5 text-ink-soft">You can review this stay after checkout. We’ll email you a link that day.</p>
                ) : state.status === 'done' ? (
                    <section className="mt-10 rounded-2xl border border-forest-200 bg-forest-50 p-6 sm:p-8">
                        <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 text-white"><FiCheck size={22} /></span>
                        <p className="mt-4 font-display text-2xl font-medium">Your {WORDS[overall].toLowerCase()} stay is on the record.</p>
                        <ul className="mt-4 space-y-2 text-[15px] text-forest-900">
                            {state.publicSent && <li className="flex gap-2"><FiGlobe className="mt-1 shrink-0" /> Your review is now live on the listing.</li>}
                            <li className="flex gap-2"><FiLock className="mt-1 shrink-0" /> Your private ratings go into tonight’s Fidelity score. The host never sees them.</li>
                        </ul>
                        <div className="mt-6 flex flex-wrap gap-3">
                            <Link to="/my-bookings" className="btn-primary">Back to Trips</Link>
                            <Link to={`/bookings?city=${encodeURIComponent(l.city || '')}`} className="btn-secondary">More stays in {l.city || 'this city'}</Link>
                        </div>
                    </section>
                ) : (
                    <form onSubmit={submit} className="mt-10 space-y-5">
                        {data.feedback && <p role="status" className="rounded-lg border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">You’ve sent this before. Change anything and send again to update it.</p>}

                        <Block title="Overall" hint="Your gut feeling about the whole stay.">
                            <Overall value={overall} onChange={setOverall} />
                        </Block>

                        <Block icon={<FiGlobe className="text-ink-muted" size={18} />} title="Public review" hint={data.review ? 'Already on the listing. Reviews can’t be edited.' : 'Optional. Shown on the listing with your first name.'}>
                            {data.review ? (
                                <blockquote className="rounded-xl bg-sand-50 p-4 text-[15px] leading-relaxed text-ink-soft">“{data.review.comment}”</blockquote>
                            ) : (
                                <label className="block">
                                    <span className="sr-only">Your review</span>
                                    <textarea className="input min-h-[130px] leading-relaxed" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)}
                                        placeholder="What did you love? What should the next guest know before booking?" />
                                    <span className="mt-1.5 block text-right text-[13px] text-ink-muted num">{comment.length}/1000</span>
                                </label>
                            )}
                        </Block>

                        <Block icon={<FiLock className="text-ink-muted" size={17} />} title="Just between us" hint="Only Boulevard sees this. It never reaches the host, and it counts more than public stars in the home’s Fidelity score.">
                            <div className="grid gap-x-10 md:grid-cols-2">
                                {ASPECTS.map(([k, label]) => <Scale key={k} label={label} value={ratings[k]} onChange={(v) => setRatings((r) => ({ ...r, [k]: v }))} />)}
                            </div>

                            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-ink/10 pt-5">
                                <span className="text-[14px] text-ink">Would you stay here again?</span>
                                {[[true, 'Yes'], [false, 'No']].map(([v, t]) => (
                                    <button key={t} type="button" aria-pressed={wouldReturn === v} onClick={() => setWouldReturn(wouldReturn === v ? null : v)}
                                        className={`rounded-full border px-4 py-1.5 text-sm transition ${wouldReturn === v ? 'border-forest-900 bg-forest-900 text-white' : 'border-ink/20 text-ink-soft hover:border-ink'}`}>{t}</button>
                                ))}
                            </div>

                            <div className="mt-5">
                                <p className="text-[14px] text-ink">Anything go wrong?</p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {ISSUES.map(([k, t]) => {
                                        const on = issues.includes(k);
                                        return <button key={k} type="button" aria-pressed={on} onClick={() => setIssues((xs) => (on ? xs.filter((x) => x !== k) : [...xs, k]))}
                                            className={`rounded-full border px-3 py-1 text-[13px] transition ${on ? 'border-clay-700 bg-clay-50 text-clay-800' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>{t}</button>;
                                    })}
                                </div>
                            </div>

                            <label className="mt-5 block">
                                <span className="flex justify-between text-[14px] text-ink">A private note <span className="text-[13px] text-ink-muted num">{note.length}/1000</span></span>
                                <textarea className="input mt-1.5 min-h-[90px]" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything you’d rather not say publicly." />
                            </label>
                        </Block>

                        {state.status === 'error' && <p role="alert" className="rounded-lg border border-clay-200 bg-clay-50 px-4 py-3 text-sm text-clay-800">{state.error}</p>}
                        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-sm text-ink-muted">Takes about two minutes. Only the overall rating is required.</p>
                            <button type="submit" className="btn-primary btn-lg" disabled={state.status === 'sending'}>{state.status === 'sending' ? 'Sending…' : data.feedback ? 'Update' : 'Send'}</button>
                        </div>
                    </form>
                )}
            </main>
        </>
    );
}
