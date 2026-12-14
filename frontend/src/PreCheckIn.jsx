import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FiArrowLeft, FiCamera, FiCheck, FiEye, FiLock, FiMinus, FiPlus, FiTrash2, FiFileText } from 'react-icons/fi';
import Seo from './components/Seo';
import { range, place, useApi, Photo } from './components/trip';
import { ID_TYPES, SecureImage, StatusChip } from './components/checkin';
import { API_URL } from './config';

const ARRIVALS = ['2–4 pm', '4–6 pm', '6–8 pm', 'After 8 pm', 'Not sure yet'];
const MAX = 8 * 1024 * 1024;
const blank = (name = '') => ({ name, idType: 'aadhaar_masked', idLast4: '', foreign: false, nationality: '', front: null, back: null, keep: {} });

/** One side of an ID: a new file the guest picked, or the one already on file. */
function Upload({ label, hint, file, kept, bookingId, onPick, onClear, required }) {
    const input = useRef(null);
    const preview = useMemo(() => (file && file.type.startsWith('image/') && !/hei[cf]/i.test(file.type) ? URL.createObjectURL(file) : ''), [file]);
    useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
    const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); };
    return (
        <div>
            <p className="text-[13px] font-medium text-ink">{label}{required && <span className="text-clay-700"> *</span>}</p>
            <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" onChange={pick} aria-label={label} />
            {file || kept ? (
                <div className="relative mt-1.5 overflow-hidden rounded-xl border border-ink/10 bg-ink">
                    {file ? (
                        preview ? <img src={preview} alt="" className="h-40 w-full object-contain" /> : <div className="grid h-40 place-items-center gap-1 text-sm text-white/80"><FiFileText size={24} /><span className="max-w-[90%] truncate">{file.name}</span></div>
                    ) : <SecureImage path={`/checkin/${bookingId}/files/${kept}`} alt={label} className="h-40 w-full" />}
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6 text-[13px] text-white">
                        <span>{file ? 'Ready to send' : 'On file'}</span>
                        <span className="flex gap-3">
                            <button type="button" onClick={() => input.current?.click()} className="font-medium underline-offset-2 hover:underline">Replace</button>
                            {file && <button type="button" onClick={onClear} aria-label={`Remove ${label}`}><FiTrash2 /></button>}
                        </span>
                    </div>
                </div>
            ) : (
                <button type="button" onClick={() => input.current?.click()}
                    className="mt-1.5 flex h-40 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink/25 bg-sand-50 text-sm text-ink-soft transition hover:border-forest-700 hover:bg-forest-50 hover:text-forest-900">
                    <FiCamera size={22} />
                    <span className="font-medium">Take a photo or choose a file</span>
                    {hint && <span className="px-4 text-center text-[12px] text-ink-muted">{hint}</span>}
                </button>
            )}
        </div>
    );
}

function AdultCard({ i, g, total, bookingId, onChange, onError }) {
    const set = (patch) => onChange({ ...g, ...patch });
    const setFile = (side, f) => {
        if (f && f.size > MAX) { onError('Each file must be under 8 MB. A phone photo is usually 2 to 4 MB.'); return; }
        set({ [side]: f });
    };
    return (
        <fieldset className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-6">
            <legend className="sr-only">Adult {i + 1}</legend>
            <div className="flex items-baseline justify-between gap-3">
                <p className="font-display text-[1.25rem] font-medium">{i === 0 ? 'You' : `Adult ${i + 1}`}</p>
                {total > 1 && <p className="text-[13px] text-ink-muted num">{i + 1} of {total}</p>}
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
                <label className="block">
                    <span className="label">Full name, as on the ID</span>
                    <input className="input" value={g.name} maxLength={80} autoComplete={i === 0 ? 'name' : 'off'} onChange={(e) => set({ name: e.target.value })} />
                </label>
                <label className="block">
                    <span className="label">Last 4 of ID number</span>
                    <input className="input font-mono tracking-[0.2em] uppercase" value={g.idLast4} maxLength={4} inputMode={g.idType === 'passport' ? 'text' : 'numeric'} placeholder="1234"
                        onChange={(e) => set({ idLast4: e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() })} />
                </label>
            </div>

            <label className="mt-4 flex items-center gap-2.5 text-sm text-ink">
                <input type="checkbox" className="h-4 w-4 rounded border-ink/30 accent-forest-800" checked={g.foreign}
                    onChange={(e) => set({ foreign: e.target.checked, idType: e.target.checked ? 'passport' : g.idType })} />
                From outside India
            </label>

            {g.foreign ? (
                <label className="mt-3 block max-w-xs">
                    <span className="label">Nationality</span>
                    <input className="input" value={g.nationality} maxLength={40} onChange={(e) => set({ nationality: e.target.value })} placeholder="e.g. French" />
                </label>
            ) : (
                <div className="mt-4">
                    <p className="label">ID type</p>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="ID type">
                        {ID_TYPES.map(([k, label]) => (
                            <button key={k} type="button" role="radio" aria-checked={g.idType === k} onClick={() => set({ idType: k })}
                                className={`rounded-full border px-3.5 py-1.5 text-sm transition ${g.idType === k ? 'border-forest-900 bg-forest-900 text-white' : 'border-ink/15 bg-white text-ink-soft hover:border-ink/40'}`}>{label}</button>
                        ))}
                    </div>
                    {g.idType === 'aadhaar_masked' && (
                        <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
                            Use the <strong className="font-medium text-ink-soft">masked Aadhaar</strong>, which hides all but the last 4 digits. Download it from <a href="https://myaadhaar.uidai.gov.in/" target="_blank" rel="noreferrer" className="link">myaadhaar.uidai.gov.in</a> and choose “Masked Aadhaar”.
                        </p>
                    )}
                </div>
            )}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <Upload label={g.foreign || g.idType === 'passport' ? 'Photo page' : 'Front'} hint="JPG, PNG, HEIC or PDF, up to 8 MB" required file={g.front} kept={!g.front && g.keep.front} bookingId={bookingId}
                    onPick={(f) => setFile('front', f)} onClear={() => setFile('front', null)} />
                <Upload label={g.foreign ? 'Visa page' : 'Back'} hint={g.foreign ? 'Your Indian visa or e-visa' : g.idType === 'passport' ? 'Optional: the address page' : 'Optional, but hosts often need the address'}
                    file={g.back} kept={!g.back && g.keep.back} bookingId={bookingId} onPick={(f) => setFile('back', f)} onClear={() => setFile('back', null)} />
            </div>
        </fieldset>
    );
}

export default function PreCheckIn() {
    const { id } = useParams();
    const api = useApi(`/booking/${id}/check-in`);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [adults, setAdults] = useState([blank()]);
    const [arrival, setArrival] = useState('');
    const [consent, setConsent] = useState(false);
    const [editing, setEditing] = useState(false);
    const [state, setState] = useState({ status: 'idle', error: '' });

    const load = (d) => {
        setData(d);
        const c = d.checkIn;
        if (c.guests?.length) {
            setAdults(c.guests.map((g) => ({
                ...blank(g.name), idType: g.idType, idLast4: g.idLast4 || '', foreign: g.foreign, nationality: g.foreign ? g.nationality : '',
                keep: Object.fromEntries((g.files || []).map((f) => [f.side, f.id])),
            })));
            setArrival(c.arrival || '');
        } else {
            const me = JSON.parse(localStorage.getItem('user') || '{}');
            setAdults([blank(me.name || '')]);
        }
    };
    useEffect(() => { api(`/checkin/${id}`).then(load).catch((e) => setError(e.message)); }, [api, id]);

    if (error) {
        return (
            <main className="container-page max-w-3xl pb-24 pt-28">
                <h1 className="font-display text-3xl">We couldn’t open pre check-in</h1>
                <p className="mt-2 text-ink-soft">{error === 'Booking not found' ? 'This booking belongs to a different account.' : error}</p>
                <Link to="/my-bookings" className="btn-secondary mt-6 inline-flex">Back to Trips</Link>
            </main>
        );
    }
    if (!data) return <main className="container-page max-w-5xl pb-24 pt-28" aria-busy="true"><div className="h-24 animate-pulse rounded-2xl bg-sand-100" /><div className="mt-6 h-96 animate-pulse rounded-2xl bg-sand-100" /></main>;

    const b = data.booking;
    const l = b.listing;
    const c = data.checkIn;
    const host = (l.hostName || 'your host').split(' ')[0];
    const max = Math.max(1, b.guests || 1);
    const locked = c.status === 'approved' || c.purgedAt || !data.open;
    const showForm = !locked && (c.status !== 'submitted' || editing);

    const resize = (n) => setAdults((xs) => (n > xs.length ? [...xs, ...Array.from({ length: n - xs.length }, () => blank())] : xs.slice(0, n)));
    const missing = adults.findIndex((g) => g.name.trim().length < 2 || g.idLast4.length !== 4 || (!g.front && !g.keep.front) || (g.foreign && !g.nationality.trim()));

    const send = async (e) => {
        e.preventDefault();
        if (missing >= 0) { setState({ status: 'error', error: `${adults.length > 1 ? (missing === 0 ? 'Your details: ' : `Adult ${missing + 1}: `) : ''}add the name, the last 4 characters and a photo of the ID.` }); return; }
        if (!consent) { setState({ status: 'error', error: `Tick the box to share these IDs with ${host}.` }); return; }
        setState({ status: 'sending', error: '' });
        const form = new FormData();
        form.append('data', JSON.stringify({
            adults: adults.length, arrival, consent: true,
            guests: adults.map((g) => ({ name: g.name, idType: g.foreign ? 'passport' : g.idType, idLast4: g.idLast4, foreign: g.foreign, nationality: g.nationality, keep: { front: g.front ? undefined : g.keep.front, back: g.back ? undefined : g.keep.back } })),
        }));
        adults.forEach((g, i) => { if (g.front) form.append(`g${i}_front`, g.front); if (g.back) form.append(`g${i}_back`, g.back); });
        try {
            const res = await fetch(`${API_URL}/checkin/${id}`, { method: 'POST', body: form, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
            const out = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(out.error || 'Upload failed. Please try again.');
            load({ ...out, uploads: data.uploads });
            setEditing(false); setConsent(false);
            setState({ status: 'done', error: '' });
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) { setState({ status: 'error', error: err.message }); }
    };

    return (
        <>
            <Seo title="Pre check-in" noindex />
            <main className="container-page max-w-5xl pb-24 pt-24 sm:pt-28">
                <Link to={`/booking/${b._id}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"><FiArrowLeft size={14} /> Trip details</Link>

                <header className="mt-6 flex items-center gap-4 sm:gap-6">
                    <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl sm:h-24 sm:w-24"><Photo listing={l} /></div>
                    <div className="min-w-0">
                        <p className="eyebrow text-forest-700">Pre check-in · {range(b)}</p>
                        <h1 className="mt-1.5 font-display text-[1.9rem] font-medium leading-[1.1] sm:text-[2.5rem]">{c.status === 'approved' ? 'You’re cleared to check in' : 'Skip the front desk'}</h1>
                        <p className="mt-1 text-[15px] text-ink-muted">{l.title} · {place(l)}</p>
                    </div>
                </header>

                <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12">
                    <div className="min-w-0 space-y-5">
                        {c.status === 'submitted' && !editing && (
                            <section className="rounded-2xl border border-ink/10 bg-white p-6">
                                <div className="flex flex-wrap items-center justify-between gap-3"><StatusChip status="submitted" /><span className="text-[13px] text-ink-muted">Sent {new Date(c.submittedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
                                <p className="mt-4 font-display text-[1.5rem] font-medium leading-snug">{state.status === 'done' ? 'Sent.' : 'With your host.'} {host} will check {c.adults > 1 ? `the ${c.adults} IDs` : 'your ID'} before you arrive.</p>
                                <p className="mt-2 text-[15px] text-ink-soft">You’ll get an email when it’s approved{l.selfCheckIn ? ', and the arrival instructions appear on your trip page on check-in day' : ''}.</p>
                                <ul className="mt-5 divide-y divide-ink/10 border-y border-ink/10">
                                    {c.guests.map((g, i) => <li key={i} className="flex items-center justify-between gap-3 py-3 text-sm"><span className="font-medium text-ink">{g.name}</span><span className="text-ink-muted">{ID_TYPES.find(([k]) => k === g.idType)?.[1]} ··{g.idLast4}</span></li>)}
                                </ul>
                                <button type="button" className="btn-secondary mt-5" onClick={() => setEditing(true)}>Change something</button>
                            </section>
                        )}

                        {c.status === 'approved' && (
                            <section className="rounded-2xl border border-forest-200 bg-forest-50 p-6">
                                <span className="grid h-11 w-11 place-items-center rounded-full bg-forest-900 text-white"><FiCheck size={20} /></span>
                                <p className="mt-4 font-display text-[1.5rem] font-medium">{host} approved your ID{c.adults > 1 ? 's' : ''}.</p>
                                <p className="mt-2 text-[15px] text-forest-900">{l.selfCheckIn ? 'Your arrival instructions appear on your trip page from the morning of check-in.' : `${host} will meet you or share arrival details.`} Bring the same ID{c.adults > 1 ? 's' : ''} with you.</p>
                                <Link to={`/booking/${b._id}`} className="btn-primary mt-5 inline-flex">Trip details</Link>
                            </section>
                        )}

                        {c.status === 'changes_requested' && (
                            <section role="status" className="rounded-2xl border border-clay-200 bg-clay-50 p-5">
                                <p className="font-medium text-clay-900">{host} asked for a new photo</p>
                                {c.reviewNote && <p className="mt-1.5 text-[15px] text-clay-900">“{c.reviewNote}”</p>}
                                <p className="mt-2 text-sm text-clay-800">Replace the photo below and send again. The others are kept.</p>
                            </section>
                        )}

                        {!data.open && c.status !== 'approved' && <p className="rounded-xl border border-ink/10 bg-white p-5 text-ink-soft">{b.status === 'confirmed' ? 'This stay has ended.' : 'Pre check-in opens once the booking is paid.'}</p>}
                        {c.purgedAt && <p className="rounded-xl border border-ink/10 bg-white p-5 text-ink-soft">The ID images for this stay have been deleted.</p>}
                        {!data.uploads && showForm && <p className="rounded-xl border border-clay-200 bg-clay-50 p-4 text-sm text-clay-800">ID upload isn’t switched on yet. Please bring your ID to check-in.</p>}

                        {showForm && data.uploads && (
                            <form onSubmit={send} className="space-y-5" noValidate>
                                {max > 1 && (
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white p-5">
                                        <div>
                                            <p className="font-medium">Adults staying</p>
                                            <p className="text-[13px] text-ink-muted">Everyone 18 or over needs an ID. Children don’t.</p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button type="button" className="grid h-9 w-9 place-items-center rounded-full border border-ink/20 disabled:opacity-30" disabled={adults.length <= 1} onClick={() => resize(adults.length - 1)} aria-label="One fewer adult"><FiMinus /></button>
                                            <span className="w-6 text-center text-lg font-medium num" aria-live="polite">{adults.length}</span>
                                            <button type="button" className="grid h-9 w-9 place-items-center rounded-full border border-ink/20 disabled:opacity-30" disabled={adults.length >= max} onClick={() => resize(adults.length + 1)} aria-label="One more adult"><FiPlus /></button>
                                        </div>
                                    </div>
                                )}

                                {adults.map((g, i) => <AdultCard key={i} i={i} g={g} total={adults.length} bookingId={b._id} onChange={(ng) => setAdults((xs) => xs.map((x, j) => (j === i ? ng : x)))} onError={(m) => setState({ status: 'error', error: m })} />)}

                                <div className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-6">
                                    <p className="font-medium">When do you expect to arrive?</p>
                                    <p className="text-[13px] text-ink-muted">Check-in is from 2 pm on {new Date(b.startDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}.</p>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {ARRIVALS.map((a) => (
                                            <button key={a} type="button" aria-pressed={arrival === a} onClick={() => setArrival(arrival === a ? '' : a)}
                                                className={`rounded-full border px-3.5 py-1.5 text-sm transition ${arrival === a ? 'border-forest-900 bg-forest-900 text-white' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>{a}</button>
                                        ))}
                                    </div>
                                </div>

                                <label className="flex items-start gap-3 rounded-2xl border border-ink/10 bg-white p-5 text-sm leading-relaxed text-ink-soft">
                                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink/30 accent-forest-800" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                                    <span>I agree to share these IDs with {host} for check-in at {l.title}. Boulevard deletes the images 30 days after checkout, keeping only names, ID types and the last 4 characters as the guest register.</span>
                                </label>

                                {state.status === 'error' && <p role="alert" className="rounded-lg border border-clay-200 bg-clay-50 px-4 py-3 text-sm text-clay-800">{state.error}</p>}
                                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    {editing ? <button type="button" className="btn-ghost" onClick={() => { setEditing(false); load(data); }}>Cancel</button> : <span />}
                                    <button type="submit" className="btn-primary btn-lg" disabled={state.status === 'sending'}>
                                        <FiLock size={15} /> {state.status === 'sending' ? 'Sending securely…' : `Send to ${host}`}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>

                    <aside className="space-y-4 lg:sticky lg:top-24">
                        <div className="rounded-2xl border border-ink/10 bg-white p-5">
                            <p className="font-display text-lg font-medium">How it works</p>
                            <ol className="mt-3 space-y-3 text-sm text-ink-soft">
                                {[`Add each adult’s ID. About two minutes.`, `${host} checks them before you arrive.`, l.selfCheckIn ? 'On check-in day, your trip page shows how to get in. No waiting for anyone.' : `${host} meets you, already knowing who’s coming.`].map((t, i) => (
                                    <li key={i} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-forest-900 text-[12px] font-semibold text-white">{i + 1}</span><span className="pt-0.5">{t}</span></li>
                                ))}
                            </ol>
                        </div>
                        <div className="rounded-2xl bg-sand-50 p-5 ring-1 ring-sand-200">
                            <p className="flex items-center gap-2 font-medium"><FiLock size={15} /> Your IDs stay private</p>
                            <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-ink-soft">
                                <li className="flex gap-2"><FiEye className="mt-0.5 shrink-0" /> Only {host} can see them, with your booking reference written across each image. Every view is logged.</li>
                                <li className="flex gap-2"><FiTrash2 className="mt-0.5 shrink-0" /> Deleted 30 days after checkout, or as soon as you cancel.</li>
                                <li className="flex gap-2"><FiCheck className="mt-0.5 shrink-0" /> Never public, never shared with anyone else.</li>
                            </ul>
                        </div>
                    </aside>
                </div>
            </main>
        </>
    );
}
