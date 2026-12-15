import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiCheck, FiImage, FiMinus, FiPlus, FiX } from 'react-icons/fi';
import Seo from './components/Seo';
import ListingCard from './components/ListingCard';
import { API_URL } from './config';
import { formatINR } from './services/aiService';
import { CLAIMS, listingClaims } from './utils/claims';
import { AMENITY_GROUPS, SUGGESTED_AMENITIES, KITCHEN_ITEMS, hasKitchen, iconFor, promiseFor } from './components/amenities';

const ASPECT_LABEL = { utilities: 'Amenities', location: 'Location', cleanliness: 'The home', comfort: 'The home', host: 'Hosting' };
const MAX_PHOTOS = 12;

const percentileOf = (xs, v) => (xs.length ? xs.filter((x) => x < v).length / xs.length + xs.filter((x) => x === v).length / (2 * xs.length) : null);

function Section({ n, title, hint, done, children }) {
    return (
        <section className="grid gap-6 border-t border-ink/10 py-10 md:grid-cols-[180px_1fr]">
            <header>
                <p className="flex items-center gap-2 font-display text-sm text-ink-muted num">
                    {String(n).padStart(2, '0')}
                    {done && <span className="grid h-4 w-4 place-items-center rounded-full bg-forest-700 text-white" aria-label="complete"><FiCheck size={10} /></span>}
                </p>
                <h2 className="mt-1 font-display text-2xl font-medium leading-tight">{title}</h2>
                {hint && <p className="mt-2 text-sm leading-relaxed text-ink-muted">{hint}</p>}
            </header>
            <div className="min-w-0 space-y-5">{children}</div>
        </section>
    );
}

function Field({ label, error, children, aside }) {
    return (
        <label className="block">
            <span className="flex items-baseline justify-between text-[13px] font-medium text-ink-soft">{label}{aside && <span className="font-normal text-ink-muted">{aside}</span>}</span>
            <div className="mt-1.5">{children}</div>
            {error && <span className="mt-1.5 block text-[13px] text-clay-700">{error}</span>}
        </label>
    );
}

function Stepper({ label, value, onChange, min = 1, max = 20 }) {
    return (
        <div className="flex items-center justify-between rounded-lg border border-ink/15 bg-white px-4 py-3">
            <span className="text-[15px]">{label}</span>
            <div className="flex items-center gap-3">
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full border border-ink/20 text-ink-soft transition hover:border-ink disabled:opacity-30" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Fewer ${label.toLowerCase()}`}><FiMinus /></button>
                <span className="w-6 text-center font-display text-lg num" aria-live="polite">{value}</span>
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full border border-ink/20 text-ink-soft transition hover:border-ink disabled:opacity-30" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${label.toLowerCase()}`}><FiPlus /></button>
            </div>
        </div>
    );
}

/** Where this price sits among the city's homes, per bedroom: the expectation guests arrive with. */
function PriceContext({ city, peers, price, beds }) {
    if (!city) return <p className="text-sm text-ink-muted">Add the city to see how your price compares.</p>;
    if (peers.length < 2) return <p className="text-sm text-ink-muted">You would be one of the first homes in {city}. There is nothing to compare against yet.</p>;
    const per = peers.map((l) => l.price / Math.max(1, l.beds || 1));
    const mine = price > 0 ? price / beds : null;
    const lo = Math.min(...per, mine ?? Infinity), hi = Math.max(...per, mine ?? 0);
    const x = (v) => (hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100);
    const p = mine ? percentileOf(per, mine) : null;
    const band = p === null ? null : p < 0.34 ? 'below most' : p < 0.67 ? 'in the middle of' : 'above most';
    return (
        <div>
            <div className="relative mt-4 h-10 px-1" aria-hidden>
                <div className="absolute inset-x-0 top-1/2 h-px bg-ink/15" />
                {per.map((v, i) => <span key={i} className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/25" style={{ left: `${x(v)}%` }} />)}
                {mine && (
                    <span className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${x(mine)}%` }}>
                        <span className="-mt-4 text-[11px] font-medium text-clay-700">You</span>
                        <span className="h-10 w-0.5 bg-clay-500" />
                    </span>
                )}
            </div>
            <div className="mt-1 flex justify-between text-[12px] text-ink-muted num"><span>{formatINR(Math.round(lo))}</span><span>per bedroom, per night</span><span>{formatINR(Math.round(hi))}</span></div>
            {band && (
                <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
                    At <span className="text-ink num">{formatINR(Math.round(mine))}</span> a bedroom you are {band} {city}’s <span className="num">{peers.length}</span> homes.
                    {p >= 0.67 ? ' Guests will arrive expecting more, and your score is measured against that.' : p < 0.34 ? ' Guests will forgive more; meeting expectations is easier.' : ''}
                </p>
            )}
        </div>
    );
}

export default function Listings() {
    const navigate = useNavigate();
    const user = useMemo(() => { try { return JSON.parse(localStorage.getItem('user')) || {}; } catch { return {}; } }, []);
    const [form, setForm] = useState({
        title: '', description: '', city: '', state: '', area: '', landmark: '', location: '',
        price: '', beds: 1, baths: 1, coLiving: false, roomPrice: '', ownerEmail: user.email || '', ownerPhone: user.phone || '',
    });
    const [tags, setTags] = useState([]);
    const [kitchen, setKitchen] = useState([]);
    const [tagDraft, setTagDraft] = useState('');
    const [photos, setPhotos] = useState([]); // [{ file, url }]
    const [dragging, setDragging] = useState(false);
    const [errors, setErrors] = useState({});
    const [status, setStatus] = useState({ state: 'idle', message: '' });
    const [market, setMarket] = useState([]);
    const fileInput = useRef(null);

    useEffect(() => { fetch(`${API_URL}/listings`).then((r) => (r.ok ? r.json() : [])).then(setMarket).catch(() => {}); }, []);
    useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

    const set = (name) => (e) => { const v = e?.target ? e.target.value : e; setForm((f) => ({ ...f, [name]: v })); setErrors((er) => ({ ...er, [name]: '' })); };
    const cities = useMemo(() => [...new Set(market.map((l) => l.city).filter(Boolean))].sort(), [market]);
    const peers = useMemo(() => market.filter((l) => (l.city || '').toLowerCase() === form.city.trim().toLowerCase()), [market, form.city]);
    const claims = useMemo(() => listingClaims({ title: form.title, tags, description: form.description }), [form.title, form.description, tags]);
    const grouped = claims.reduce((g, id) => { const k = ASPECT_LABEL[CLAIMS[id].aspect]; (g[k] ||= []).push(CLAIMS[id].label); return g; }, {});
    const price = Number(form.price) || 0;
    const canShare = form.beds >= 2;
    const suggestedRoom = price && canShare ? Math.ceil(price / form.beds / 50) * 50 : null;

    const addPhotos = (files) => {
        const next = [...files].filter((f) => f.type.startsWith('image/')).slice(0, MAX_PHOTOS - photos.length).map((file) => ({ file, url: URL.createObjectURL(file) }));
        if (next.length) { setPhotos((p) => [...p, ...next]); setErrors((e) => ({ ...e, photos: '' })); }
    };
    const removePhoto = (i) => setPhotos((p) => { URL.revokeObjectURL(p[i].url); return p.filter((_, j) => j !== i); });
    const makeCover = (i) => setPhotos((p) => [p[i], ...p.filter((_, j) => j !== i)]);
    const toggleTag = (t) => setTags((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]));
    const addTag = () => { const t = tagDraft.trim().slice(0, 30); if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) setTags((ts) => [...ts, t]); setTagDraft(''); };

    const done = {
        home: form.title.trim().length >= 6 && form.description.trim().length >= 40,
        place: !!form.city.trim() && !!form.location.trim(),
        photos: photos.length > 0,
        offers: tags.length > 0,
        price: price > 0,
        contact: !!form.ownerEmail.trim(),
    };
    const remaining = Object.values(done).filter((d) => !d).length;

    const validate = () => {
        const e = {};
        if (form.title.trim().length < 6) e.title = 'Give the home a name of at least 6 characters.';
        if (form.description.trim().length < 40) e.description = 'A few sentences, at least 40 characters, so guests know what to expect.';
        if (!form.city.trim()) e.city = 'Which city is it in?';
        if (!form.location.trim()) e.location = 'Add the street address. Guests only see the area until they book.';
        if (!photos.length) e.photos = 'Add at least one photo.';
        if (!tags.length) e.tags = 'Pick at least one thing the home offers.';
        if (!(price > 0)) e.price = 'Set a nightly price.';
        if (!form.ownerEmail.trim()) e.ownerEmail = 'Guests and Boulevard need a way to reach you.';
        setErrors(e);
        if (Object.keys(e).length) document.querySelector(`[data-field="${Object.keys(e)[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return !Object.keys(e).length;
    };

    const submit = async (e) => {
        e.preventDefault();
        if (!validate()) return;
        setStatus({ state: 'saving', message: '' });
        const fd = new FormData();
        for (const k of ['title', 'description', 'city', 'state', 'area', 'landmark', 'location', 'ownerEmail', 'ownerPhone']) if (form[k].trim()) fd.append(k, form[k].trim());
        fd.append('price', String(Math.round(price)));
        fd.append('beds', String(form.beds));
        fd.append('baths', String(form.baths));
        if (form.coLiving && canShare) {
            fd.append('coLiving[enabled]', 'true');
            fd.append('coLiving[roomPrice]', String(Math.round(Number(form.roomPrice) || suggestedRoom)));
            fd.append('coLiving[houseRules][]', 'Quiet hours after 10pm');
            fd.append('coLiving[houseRules][]', 'Shared kitchen, clean as you go');
        }
        tags.forEach((t) => fd.append('tags[]', t));
        if (hasKitchen(tags)) kitchen.forEach((k) => fd.append('kitchen[]', k));
        photos.forEach((p) => fd.append('images', p.file));
        try {
            const res = await fetch(`${API_URL}/listings`, { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }, body: fd });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || data.errors?.map((x) => `${x.path}: ${x.msg}`).join(', ') || 'Could not publish the listing.');
            setStatus({ state: 'done', message: '' });
            setTimeout(() => navigate(data._id ? `/listing/${data._id}` : '/listing'), 900);
        } catch (err) {
            setStatus({ state: 'error', message: err.message });
        }
    };

    const preview = {
        _id: 'preview', title: form.title || 'Your home’s name', city: form.city || 'City', area: form.area, location: form.location,
        price: price || 0, beds: form.beds, baths: form.baths, images: photos.map((p) => p.url), tags,
        coLiving: form.coLiving && canShare ? { enabled: true, roomPrice: Number(form.roomPrice) || suggestedRoom } : undefined,
    };

    return (
        <>
            <Seo title="Host your home" description="List your home on Boulevard." />
            <main className="container-page pb-32 pt-28">
                <header className="max-w-3xl pb-10">
                    <p className="kicker">Host your home</p>
                    <h1 className="mt-3 font-display text-[2.6rem] font-medium leading-[1.05] tracking-tight sm:text-[3.4rem]">Describe it as it is</h1>
                    <p className="mt-4 text-[17px] leading-relaxed text-ink-soft">
                        Every promise in your listing is checked against what guests say after they stay. Homes that deliver what they describe rank higher, so the honest version of your home is also the one that does best here.
                    </p>
                </header>

                <form onSubmit={submit} noValidate className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] xl:gap-20">
                    <div>
                        <Section n={1} title="The home" hint="Name it after what makes it itself, not a list of features." done={done.home}>
                            <div data-field="title">
                                <Field label="Name" error={errors.title} aside={`${form.title.length}/70`}>
                                    <input className="input font-display text-xl" maxLength={70} value={form.title} onChange={set('title')} placeholder="e.g. Courtyard flat behind the old market" />
                                </Field>
                            </div>
                            <div data-field="description">
                                <Field label="Description" error={errors.description} aside={`${form.description.length}/1500`}>
                                    <textarea className="input min-h-[160px] resize-y leading-relaxed" maxLength={1500} value={form.description} onChange={set('description')} placeholder="The light in the morning, the walk to the market, the bed that guests mention. Say what is true; the review checks will." />
                                </Field>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Stepper label="Bedrooms" value={form.beds} onChange={set('beds')} />
                                <Stepper label="Bathrooms" value={form.baths} onChange={set('baths')} />
                            </div>
                        </Section>

                        <Section n={2} title="Where it is" hint="Guests see the neighbourhood. The full address is shared once they book." done={done.place}>
                            <div className="grid gap-5 sm:grid-cols-2">
                                <div data-field="city">
                                    <Field label="City" error={errors.city}>
                                        <input className="input" list="host-cities" value={form.city} onChange={set('city')} placeholder="Bangalore" autoComplete="address-level2" />
                                        <datalist id="host-cities">{cities.map((c) => <option key={c} value={c} />)}</datalist>
                                    </Field>
                                </div>
                                <Field label="State"><input className="input" value={form.state} onChange={set('state')} placeholder="Karnataka" autoComplete="address-level1" /></Field>
                                <Field label="Neighbourhood"><input className="input" value={form.area} onChange={set('area')} placeholder="Indiranagar" /></Field>
                                <Field label="Nearby landmark" aside="optional"><input className="input" value={form.landmark} onChange={set('landmark')} placeholder="100 Feet Road" /></Field>
                            </div>
                            <div data-field="location">
                                <Field label="Street address" error={errors.location}><input className="input" value={form.location} onChange={set('location')} placeholder="House number, street" autoComplete="street-address" /></Field>
                            </div>
                        </Section>

                        <Section n={3} title="Photos" hint="The first one is the cover. Daylight, wide, no filters." done={done.photos}>
                            <div data-field="photos">
                                <div
                                    onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                                    onDragLeave={() => setDragging(false)}
                                    onDrop={(e) => { e.preventDefault(); setDragging(false); addPhotos(e.dataTransfer.files); }}
                                    className={`rounded-xl border border-dashed transition ${dragging ? 'border-forest-700 bg-forest-50' : 'border-ink/25 bg-white'} ${photos.length ? 'p-3' : 'p-10'}`}
                                >
                                    {photos.length === 0 ? (
                                        <button type="button" onClick={() => fileInput.current?.click()} className="mx-auto flex flex-col items-center text-center">
                                            <FiImage className="text-ink-muted" size={28} />
                                            <span className="mt-3 text-[15px] font-medium text-ink">Drop photos here, or choose files</span>
                                            <span className="mt-1 text-sm text-ink-muted">Up to {MAX_PHOTOS}. JPG or PNG.</span>
                                        </button>
                                    ) : (
                                        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                            {photos.map((p, i) => (
                                                <li key={p.url} className={`group relative overflow-hidden rounded-lg ${i === 0 ? 'col-span-2 row-span-2' : ''}`}>
                                                    <img src={p.url} alt="" className="aspect-[4/3] h-full w-full object-cover" />
                                                    {i === 0 ? <span className="absolute left-2 top-2 rounded bg-white/95 px-2 py-0.5 text-[12px] font-medium">Cover</span>
                                                        : <button type="button" onClick={() => makeCover(i)} className="absolute left-2 top-2 rounded bg-white/95 px-2 py-0.5 text-[12px] opacity-0 transition focus:opacity-100 group-hover:opacity-100">Make cover</button>}
                                                    <button type="button" onClick={() => removePhoto(i)} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-white/95 text-ink opacity-0 transition focus:opacity-100 group-hover:opacity-100" aria-label={`Remove photo ${i + 1}`}><FiX /></button>
                                                </li>
                                            ))}
                                            {photos.length < MAX_PHOTOS && (
                                                <li><button type="button" onClick={() => fileInput.current?.click()} className="grid aspect-[4/3] w-full place-items-center rounded-lg border border-ink/15 text-sm text-ink-soft transition hover:border-ink">Add more</button></li>
                                            )}
                                        </ul>
                                    )}
                                    <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
                                </div>
                                {errors.photos && <p className="mt-1.5 text-[13px] text-clay-700">{errors.photos}</p>}
                            </div>
                        </Section>

                        <Section n={4} title="What it offers" hint="Only what works today. A listed amenity that fails costs more than one you left out." done={done.offers}>
                            <div data-field="tags" className="space-y-5">
                                {[...AMENITY_GROUPS.map(([g, xs]) => [g, xs.map(([name]) => name)]), ...(tags.some((t) => !SUGGESTED_AMENITIES.includes(t)) ? [['Your own', tags.filter((t) => !SUGGESTED_AMENITIES.includes(t))]] : [])].map(([g, names]) => (
                                    <div key={g}>
                                        <p className="mb-2 text-[13px] text-ink-muted">{g}</p>
                                        <div className="flex flex-wrap gap-2">
                                            {names.map((t) => {
                                                const on = tags.includes(t);
                                                const Icon = iconFor(t);
                                                const promise = promiseFor(t);
                                                return (
                                                    <button key={t} type="button" aria-pressed={on} onClick={() => toggleTag(t)} title={promise ? `Guests are asked about “${promise}” after their stay` : undefined}
                                                        className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition ${on ? 'border-ink bg-ink text-white' : 'border-ink/20 bg-white text-ink-soft hover:border-ink'}`}>
                                                        <Icon size={16} strokeWidth={1.75} aria-hidden /> {t}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            {hasKitchen(tags) && (
                                <div className="rounded-xl border border-ink/10 bg-sand-50 p-4">
                                    <p className="text-sm font-medium text-ink">What’s in the kitchen?</p>
                                    <p className="mt-0.5 text-[13px] text-ink-muted">Guests cook around what you tick, so tick only what’s there and working.</p>
                                    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kitchen items">
                                        {KITCHEN_ITEMS.map((item) => {
                                            const [id, label, Icon] = item;
                                            const on = kitchen.includes(id);
                                            return (
                                                <button key={id} type="button" aria-pressed={on} onClick={() => setKitchen((ks) => (on ? ks.filter((k) => k !== id) : [...ks, id]))}
                                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] transition ${on ? 'border-forest-800 bg-forest-800 text-white' : 'border-ink/15 bg-white text-ink-soft hover:border-ink/40'}`}>
                                                    <Icon size={15} strokeWidth={1.75} aria-hidden /> {label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            <div className="flex gap-2">
                                <input className="input" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} placeholder="Something else, e.g. Sea-facing study" maxLength={30} aria-label="Add your own" />
                                <button type="button" className="btn-secondary shrink-0" onClick={addTag} disabled={!tagDraft.trim()}>Add</button>
                            </div>
                            {errors.tags && <p className="text-[13px] text-clay-700">{errors.tags}</p>}
                        </Section>

                        <Section n={5} title="Price" hint="Per night for the whole home." done={done.price}>
                            <div data-field="price" className="max-w-xs">
                                <Field label="Nightly price" error={errors.price}>
                                    <div className="relative">
                                        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-display text-2xl text-ink-muted">₹</span>
                                        <input className="input pl-10 font-display text-2xl num" inputMode="numeric" value={form.price} onChange={(e) => set('price')(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} placeholder="4,500" />
                                    </div>
                                </Field>
                            </div>
                            <PriceContext city={form.city.trim()} peers={peers} price={price} beds={form.beds} />
                            <div className={`rounded-xl border border-ink/10 bg-white p-5 ${canShare ? '' : 'opacity-60'}`}>
                                <label className={`flex items-start gap-3 ${canShare ? 'cursor-pointer' : ''}`}>
                                    <input type="checkbox" className="mt-1 h-4 w-4 accent-forest-700" disabled={!canShare} checked={form.coLiving && canShare} onChange={(e) => set('coLiving')(e.target.checked)} />
                                    <span>
                                        <span className="block text-[15px] font-medium">Also rent rooms on their own</span>
                                        <span className="mt-0.5 block text-sm text-ink-muted">{canShare ? 'Solo travellers can book a single bedroom and share the common spaces. Whole-home bookings still block every room.' : 'Needs at least two bedrooms.'}</span>
                                    </span>
                                </label>
                                {form.coLiving && canShare && (
                                    <div className="mt-4 max-w-xs pl-7">
                                        <Field label="Room price per night" aside={suggestedRoom ? `suggested ${formatINR(suggestedRoom)}` : null}>
                                            <input className="input num" inputMode="numeric" value={form.roomPrice} onChange={(e) => set('roomPrice')(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} placeholder={suggestedRoom ? String(suggestedRoom) : ''} />
                                        </Field>
                                    </div>
                                )}
                            </div>
                        </Section>

                        <Section n={6} title="How to reach you" hint="Used for booking requests. Never shown on the listing." done={done.contact}>
                            <div className="grid gap-5 sm:grid-cols-2">
                                <div data-field="ownerEmail"><Field label="Email" error={errors.ownerEmail}><input className="input" type="email" value={form.ownerEmail} onChange={set('ownerEmail')} autoComplete="email" /></Field></div>
                                <Field label="Phone" aside="optional"><input className="input" type="tel" value={form.ownerPhone} onChange={set('ownerPhone')} autoComplete="tel" /></Field>
                            </div>
                        </Section>
                    </div>

                    <aside className="lg:sticky lg:top-24 lg:self-start">
                        <p className="kicker">Preview</p>
                        <div className="mt-4" inert="">
                            {photos.length ? <ListingCard listing={preview} /> : (
                                <div>
                                    <div className="grid aspect-[16/9] place-items-center rounded-lg border border-dashed border-ink/20 bg-sand-100 text-sm text-ink-muted">Cover photo</div>
                                    <p className="mt-3 text-[12px] uppercase tracking-[0.14em] text-ink-muted">{[form.area, form.city].filter(Boolean).join(', ') || 'Neighbourhood, City'}</p>
                                    <p className="mt-1 font-display text-xl">{preview.title}</p>
                                    <p className="mt-1 text-sm text-ink-muted num">{form.beds} bedroom{form.beds > 1 ? 's' : ''} · {form.baths} bath{form.baths > 1 ? 's' : ''}</p>
                                    <p className="mt-2 text-[15px]"><span className="font-semibold num">{price ? formatINR(price) : '₹—'}</span> <span className="text-ink-muted">night</span></p>
                                </div>
                            )}
                        </div>

                        <div className="mt-8 border-t border-ink/10 pt-6">
                            <h3 className="font-display text-lg">Promises guests will check</h3>
                            {claims.length ? (
                                <dl className="mt-3 space-y-3">
                                    {Object.entries(grouped).map(([k, labels]) => (
                                        <div key={k}>
                                            <dt className="text-[11px] uppercase tracking-[0.14em] text-ink-muted">{k}</dt>
                                            <dd className="mt-1 text-[15px] text-ink">{labels.join(', ')}</dd>
                                        </div>
                                    ))}
                                </dl>
                            ) : <p className="mt-2 text-sm text-ink-muted">None yet. As you describe the home, the promises it makes appear here.</p>}
                            <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">After each stay, guests’ words are read for these. A kept promise lifts your Fidelity score; a broken one lowers it more than a kept one lifts it.</p>
                        </div>

                        <div className="mt-8 border-t border-ink/10 pt-6">
                            {status.state === 'error' && <p role="alert" className="mb-4 text-sm text-clay-700">{status.message}</p>}
                            {Object.values(errors).some(Boolean) && status.state !== 'error' && <p role="alert" className="mb-4 text-sm text-clay-700">A few things still need attention.</p>}
                            <button type="submit" className="btn-primary btn-lg w-full" disabled={status.state === 'saving' || status.state === 'done'}>
                                {status.state === 'saving' ? 'Publishing…' : status.state === 'done' ? 'Published' : 'Publish listing'}
                            </button>
                            <p className="mt-3 text-center text-[13px] text-ink-muted">{remaining ? `${remaining} section${remaining > 1 ? 's' : ''} left` : 'Ready to publish'}</p>
                        </div>
                    </aside>
                </form>
            </main>
        </>
    );
}
