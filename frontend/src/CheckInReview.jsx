import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FiAlertTriangle, FiArrowLeft, FiCheck, FiClock, FiEye, FiMaximize2, FiX } from 'react-icons/fi';
import Seo from './components/Seo';
import { range, nights, useApi } from './components/trip';
import { idLabel, SecureImage, StatusChip } from './components/checkin';

const REASONS = ['The photo is blurry', 'The name doesn’t match the booking', 'Please add the back side', 'Please use the masked Aadhaar'];
const norm = (s = '') => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
/** Does the name on the ID plausibly belong to the person who booked? (shared first or last name) */
const nameMatches = (a, b) => { const x = new Set(norm(a)); return norm(b).some((w) => w.length > 1 && x.has(w)); };

function Viewer({ path, label, onClose }) {
    useEffect(() => {
        const k = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', k);
        return () => window.removeEventListener('keydown', k);
    }, [onClose]);
    return (
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[60] flex flex-col bg-black/90 p-4" onClick={onClose}>
            <div className="flex items-center justify-between text-sm text-white/80"><span>{label}</span><button type="button" className="rounded-full p-2 hover:bg-white/10" aria-label="Close"><FiX size={20} /></button></div>
            <div className="min-h-0 flex-1 p-2" onClick={(e) => e.stopPropagation()}><SecureImage path={path} alt={label} className="h-full w-full" /></div>
        </div>
    );
}

export default function CheckInReview() {
    const { bookingId } = useParams();
    const api = useApi(`/hosting/check-in/${bookingId}`);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [asking, setAsking] = useState(false);
    const [note, setNote] = useState('');
    const [state, setState] = useState({ status: 'idle', error: '' });
    const [open, setOpen] = useState(null);

    useEffect(() => { api(`/checkin/${bookingId}`).then(setData).catch((e) => setError(e.message)); }, [api, bookingId]);

    const decide = async (decision) => {
        setState({ status: 'sending', error: '' });
        try {
            const out = await api(`/checkin/${bookingId}/review`, { method: 'POST', body: JSON.stringify({ decision, note }) });
            setData(out); setAsking(false); setNote('');
            setState({ status: 'done', error: '' });
        } catch (e) { setState({ status: 'error', error: e.message }); }
    };

    if (error || data?.role === 'guest') {
        return (
            <main className="container-page max-w-3xl pb-24 pt-28">
                <h1 className="font-display text-3xl">We couldn’t open these IDs</h1>
                <p className="mt-2 text-ink-soft">{data?.role === 'guest' ? 'This page is for the host.' : error === 'Booking not found' ? 'This booking isn’t at one of your homes.' : error}</p>
                <Link to="/owner-bookings" className="btn-secondary mt-6 inline-flex">Back to Hosting</Link>
            </main>
        );
    }
    if (!data) return <main className="container-page max-w-5xl pb-24 pt-28" aria-busy="true"><div className="h-16 w-2/3 animate-pulse rounded bg-sand-100" /><div className="mt-8 h-96 animate-pulse rounded-2xl bg-sand-100" /></main>;

    const b = data.booking;
    const c = data.checkIn;
    const guest = (b.guestName || 'Guest').split(' ')[0];
    const foreign = c.guests.some((g) => g.foreign);
    const waiting = c.status === 'submitted';

    return (
        <>
            <Seo title="Review IDs" noindex />
            <main className="container-page max-w-6xl pb-24 pt-24 sm:pt-28">
                <Link to="/owner-bookings" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"><FiArrowLeft size={14} /> Hosting</Link>
                <header className="mt-6 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <p className="eyebrow text-ink-muted">Pre check-in · ref {b.ref}</p>
                        <h1 className="mt-2 font-display text-[2rem] font-medium leading-tight sm:text-[2.6rem]">{b.guestName || 'Guest'}{c.adults > 1 ? ` + ${c.adults - 1}` : ''}</h1>
                        <p className="mt-1 text-[15px] text-ink-muted">{b.listing.title} · {range(b)} · {nights(b)} night{nights(b) > 1 ? 's' : ''}{c.arrival ? ` · arriving ${c.arrival}` : ''}</p>
                    </div>
                    <StatusChip status={c.status} host />
                </header>

                {c.status === 'not_started' && (
                    <p className="mt-8 max-w-2xl rounded-2xl border border-ink/10 bg-white p-6 text-ink-soft">{guest} hasn’t sent IDs yet. We remind guests 48 hours before check-in, and you’ll get an email as soon as they arrive.</p>
                )}
                {c.purgedAt && <p className="mt-8 max-w-2xl rounded-2xl border border-ink/10 bg-white p-6 text-ink-soft">The ID images for this stay were deleted on {new Date(c.purgedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. The register below is kept.</p>}

                {c.guests.length > 0 && (
                    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
                        <div className="min-w-0 space-y-5">
                            {foreign && (
                                <p className="flex gap-3 rounded-xl border border-clay-200 bg-clay-50 p-4 text-sm text-clay-900">
                                    <FiAlertTriangle className="mt-0.5 shrink-0" />
                                    <span>A guest is from outside India. Submit <strong>Form C</strong> to the FRRO within 24 hours of their arrival, at indianfrro.gov.in.</span>
                                </p>
                            )}
                            {c.guests.map((g, i) => {
                                const match = i === 0 ? nameMatches(g.name, b.guestName) : null;
                                return (
                                    <section key={i} className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-6">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div>
                                                <p className="text-[13px] text-ink-muted">{i === 0 ? 'Booked by' : `Adult ${i + 1}`}</p>
                                                <p className="mt-0.5 font-display text-[1.35rem] font-medium">{g.name}</p>
                                                <p className="mt-0.5 text-sm text-ink-soft">{idLabel(g.idType)} ending <span className="font-mono">{g.idLast4}</span>{g.foreign ? ` · ${g.nationality || 'Foreign national'}` : ''}</p>
                                            </div>
                                            {match !== null && (
                                                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${match ? 'bg-forest-50 text-forest-800 ring-1 ring-forest-200' : 'bg-clay-50 text-clay-800 ring-1 ring-clay-200'}`}>
                                                    {match ? <><FiCheck size={12} /> Matches the booking name</> : <><FiAlertTriangle size={12} /> Booked as {b.guestName}</>}
                                                </span>
                                            )}
                                        </div>
                                        {!c.purgedAt && (
                                            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                                                {g.files.map((f) => {
                                                    const path = `/checkin/${b._id}/files/${f.id}`;
                                                    const label = `${g.name}, ${f.side === 'front' ? (g.idType === 'passport' ? 'photo page' : 'front') : g.foreign ? 'visa page' : 'back'}`;
                                                    return (
                                                        <figure key={f.id}>
                                                            <button type="button" onClick={() => setOpen({ path, label })} className="group relative block w-full overflow-hidden rounded-xl bg-ink" aria-label={`Enlarge ${label}`}>
                                                                <SecureImage path={path} alt={label} className="h-56 w-full" />
                                                                <span className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/50 text-white opacity-0 transition group-hover:opacity-100"><FiMaximize2 size={14} /></span>
                                                            </button>
                                                            <figcaption className="mt-1.5 text-[13px] capitalize text-ink-muted">{label.split(', ')[1]}</figcaption>
                                                        </figure>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </section>
                                );
                            })}
                        </div>

                        <aside className="space-y-4 lg:sticky lg:top-24">
                            <div className="rounded-2xl border border-ink/10 bg-white p-5">
                                {waiting ? (
                                    <>
                                        <p className="font-display text-lg font-medium">Your call</p>
                                        <ul className="mt-3 space-y-2 text-sm text-ink-soft">
                                            {['Each photo is clear and readable', 'Names match the people booked', 'Nothing looks edited or expired'].map((t) => <li key={t} className="flex gap-2"><FiCheck className="mt-0.5 shrink-0 text-forest-700" />{t}</li>)}
                                        </ul>
                                        {state.status === 'error' && <p role="alert" className="mt-4 text-sm text-clay-700">{state.error}</p>}
                                        {!asking ? (
                                            <div className="mt-5 space-y-2">
                                                <button type="button" className="btn-primary btn-lg w-full" disabled={state.status === 'sending'} onClick={() => decide('approve')}><FiCheck /> Approve check-in</button>
                                                <button type="button" className="btn-secondary w-full" onClick={() => setAsking(true)}>Ask for a new photo</button>
                                            </div>
                                        ) : (
                                            <div className="mt-5">
                                                <p className="text-sm font-medium">What should {guest} fix?</p>
                                                <div className="mt-2 flex flex-wrap gap-1.5">
                                                    {REASONS.map((r) => <button key={r} type="button" onClick={() => setNote(r)} className={`rounded-full border px-2.5 py-1 text-[12px] transition ${note === r ? 'border-ink bg-ink text-white' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>{r}</button>)}
                                                </div>
                                                <textarea className="input mt-3 min-h-[80px] text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`${guest} sees this in an email.`} />
                                                <div className="mt-3 flex gap-2">
                                                    <button type="button" className="btn-primary flex-1" disabled={state.status === 'sending' || note.trim().length < 3} onClick={() => decide('changes')}>Send to {guest}</button>
                                                    <button type="button" className="btn-ghost" onClick={() => setAsking(false)}>Back</button>
                                                </div>
                                            </div>
                                        )}
                                    </>
                                ) : c.status === 'approved' ? (
                                    <>
                                        <span className="grid h-10 w-10 place-items-center rounded-full bg-forest-900 text-white"><FiCheck /></span>
                                        <p className="mt-3 font-display text-lg font-medium">Approved{state.status === 'done' ? '. ' + guest + ' has been told.' : ''}</p>
                                        <p className="mt-1 text-sm text-ink-soft">{b.listing.selfCheckIn ? 'Your arrival instructions go to them on the morning of check-in.' : 'Add self check-in instructions on the Hosting page so guests can let themselves in.'}</p>
                                    </>
                                ) : c.status === 'changes_requested' ? (
                                    <>
                                        <p className="font-display text-lg font-medium">Waiting for {guest}</p>
                                        <p className="mt-1 text-sm text-ink-soft">You asked: “{c.reviewNote}”. You’ll get an email when new photos arrive.</p>
                                    </>
                                ) : <p className="text-sm text-ink-soft">Nothing to review yet.</p>}
                            </div>
                            <div className="rounded-2xl bg-sand-50 p-5 text-[13px] leading-relaxed text-ink-soft ring-1 ring-sand-200">
                                <p className="flex items-center gap-2 font-medium text-ink"><FiEye size={14} /> Handle with care</p>
                                <p className="mt-2">Images carry this booking’s reference, and every time you open one it’s logged. Don’t download or forward them.</p>
                                {c.purgeAt && !c.purgedAt && <p className="mt-2 flex items-center gap-1.5"><FiClock size={13} /> Deleted on {new Date(c.purgeAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
                            </div>
                        </aside>
                    </div>
                )}
            </main>
            {open && <Viewer {...open} onClose={() => setOpen(null)} />}
        </>
    );
}
