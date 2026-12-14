import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DateRange } from 'react-date-range';
import 'react-date-range/dist/styles.css';
import 'react-date-range/dist/theme/default.css';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { FiSearch, FiMinus, FiPlus, FiMap, FiList, FiSliders, FiX } from 'react-icons/fi';
import ListingCard, { ListingCardSkeleton } from './components/ListingCard';
import Seo from './components/Seo';
import { API_URL } from './config';
import { formatINR } from './services/aiService';
import { coordsOf } from './utils/geo';

const iso = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const nightsBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 86_400_000)) : 0);

const SORTS = {
    recommended: { label: 'Recommended', hint: 'Ranked by Fidelity' },
    price_asc: { label: 'Price: low to high' },
    price_desc: { label: 'Price: high to low' },
    rating: { label: 'Guest rating' },
};

function usePopover() {
    const [open, setOpen] = useState(null);
    const ref = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const down = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(null); };
        const key = (e) => { if (e.key === 'Escape') setOpen(null); };
        document.addEventListener('mousedown', down);
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
    }, [open]);
    return { open, setOpen, ref };
}

/* ------------------------------------------------------------------ search bar */

function SearchConsole({ initial, onSearch }) {
    const titleCase = (v) => (v ? v.replace(/\b\w/g, (m) => m.toUpperCase()) : v);
    const [where, setWhere] = useState(titleCase(initial.where));
    const [expanded, setExpanded] = useState(false); // phones: a one-line summary until tapped
    const [range, setRange] = useState({ start: initial.checkIn, end: initial.checkOut });
    const [guests, setGuests] = useState(initial.guests);
    const [budget, setBudget] = useState({ min: initial.min, max: initial.max });
    const { open, setOpen, ref } = usePopover();

    useEffect(() => {
        setWhere(titleCase(initial.where));
        setRange({ start: initial.checkIn, end: initial.checkOut });
        setGuests(initial.guests);
        setBudget({ min: initial.min, max: initial.max });
    }, [initial.where, initial.checkIn, initial.checkOut, initial.guests, initial.min, initial.max]);

    const submit = (e) => {
        e?.preventDefault();
        setOpen(null);
        setExpanded(false);
        onSearch({ where: where.trim(), checkIn: range.start, checkOut: range.end, guests, min: budget.min, max: budget.max });
    };

    const seg = 'relative flex min-w-0 flex-1 flex-col justify-center rounded-md px-5 py-2.5 text-left transition hover:bg-sand-100';
    const lab = 'text-[10px] font-semibold uppercase tracking-[0.14em] text-ink';
    const val = (on) => `truncate text-[15px] ${on ? 'text-ink' : 'text-ink-muted'}`;
    const budgetText = budget.min || budget.max ? `${budget.min ? formatINR(budget.min) : '₹0'} – ${budget.max ? formatINR(budget.max) : 'any'}` : 'Any price';

    return (
        <form ref={ref} onSubmit={submit} className="relative" role="search">
            {!expanded && (
                <button type="button" onClick={() => setExpanded(true)} className="flex w-full items-center gap-3 rounded-xl border border-ink/10 bg-white px-4 py-3 text-left shadow-lift md:hidden" aria-label="Edit search">
                    <FiSearch className="shrink-0 text-ink" size={18} />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-ink">{where || 'Anywhere in India'}</span>
                        <span className="block truncate text-[13px] text-ink-muted">
                            {range.start && range.end ? `${shortDate(range.start)} – ${shortDate(range.end)}` : 'Any dates'} · {guests} guest{guests > 1 ? 's' : ''}{budget.min || budget.max ? ` · ${budgetText}` : ''}
                        </span>
                    </span>
                    <span className="shrink-0 rounded-md border border-ink/15 px-2.5 py-1 text-[13px] text-ink-soft">Edit</span>
                </button>
            )}
            <div className={`${expanded ? 'flex' : 'hidden'} flex-col gap-1 rounded-xl border border-ink/10 bg-white p-1.5 shadow-lift md:flex md:flex-row md:items-stretch md:gap-0`}>
                <label className={`${seg} md:basis-[32%]`}>
                    <span className={lab}>Where</span>
                    <input value={where} onChange={(e) => setWhere(e.target.value)} onFocus={() => setOpen(null)} placeholder="City or neighbourhood" className="w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-muted" />
                </label>
                <span className="hidden w-px self-stretch bg-ink/10 md:block" />
                <button type="button" className={seg} onClick={() => setOpen(open === 'dates' ? null : 'dates')} aria-expanded={open === 'dates'}>
                    <span className={lab}>When</span>
                    <span className={val(range.start)}>{range.start && range.end ? `${shortDate(range.start)} – ${shortDate(range.end)}` : 'Add dates'}</span>
                </button>
                <span className="hidden w-px self-stretch bg-ink/10 md:block" />
                <button type="button" className={seg} onClick={() => setOpen(open === 'guests' ? null : 'guests')} aria-expanded={open === 'guests'}>
                    <span className={lab}>Guests</span>
                    <span className={val(true)}>{guests} guest{guests > 1 ? 's' : ''}</span>
                </button>
                <span className="hidden w-px self-stretch bg-ink/10 md:block" />
                <button type="button" className={seg} onClick={() => setOpen(open === 'budget' ? null : 'budget')} aria-expanded={open === 'budget'}>
                    <span className={lab}>Budget a night</span>
                    <span className={val(budget.min || budget.max)}>{budgetText}</span>
                </button>
                <button type="submit" className="m-0.5 inline-flex items-center justify-center gap-2 rounded-lg bg-forest-900 px-6 py-3 text-[15px] font-medium text-white transition hover:bg-forest-800">
                    <FiSearch size={17} /> Search
                </button>
            </div>

            {open === 'dates' && (
                <div className="absolute left-1/2 top-full z-40 mt-2 max-w-[calc(100vw-2rem)] -translate-x-1/2 overflow-x-auto rounded-xl border border-ink/10 bg-white p-3 shadow-lift">
                    <DateRange
                        ranges={[{ startDate: range.start ? new Date(range.start) : new Date(), endDate: range.end ? new Date(range.end) : new Date(Date.now() + 86_400_000), key: 'selection' }]}
                        onChange={({ selection }) => setRange({ start: iso(selection.startDate), end: iso(selection.endDate) })}
                        minDate={new Date()}
                        months={window.innerWidth >= 768 ? 2 : 1}
                        direction="horizontal"
                        rangeColors={['#1B3B2D']}
                        showDateDisplay={false}
                        moveRangeOnFirstSelection={false}
                    />
                    <div className="flex items-center justify-between border-t border-ink/10 px-2 pt-3">
                        <button type="button" className="text-sm text-ink-soft underline underline-offset-4" onClick={() => setRange({ start: '', end: '' })}>Clear dates</button>
                        <button type="button" className="btn-primary py-2" onClick={() => setOpen(null)}>Done</button>
                    </div>
                </div>
            )}
            {open === 'guests' && (
                <div className="absolute inset-x-0 top-full z-40 mt-2 rounded-xl border border-ink/10 bg-white p-5 shadow-lift md:inset-x-auto md:right-40 md:w-72">
                    <div className="flex items-center justify-between">
                        <div><p className="font-medium">Guests</p><p className="text-sm text-ink-muted">Everyone staying</p></div>
                        <div className="flex items-center gap-3">
                            <button type="button" aria-label="Fewer guests" disabled={guests <= 1} onClick={() => setGuests((g) => g - 1)} className="grid h-9 w-9 place-items-center rounded-full border border-ink/20 disabled:opacity-30"><FiMinus /></button>
                            <span className="w-5 text-center num">{guests}</span>
                            <button type="button" aria-label="More guests" disabled={guests >= 16} onClick={() => setGuests((g) => g + 1)} className="grid h-9 w-9 place-items-center rounded-full border border-ink/20 disabled:opacity-30"><FiPlus /></button>
                        </div>
                    </div>
                </div>
            )}
            {open === 'budget' && (
                <div className="absolute inset-x-0 top-full z-40 mt-2 rounded-xl border border-ink/10 bg-white p-5 shadow-lift md:inset-x-auto md:right-24 md:w-80">
                    <p className="font-medium">Price a night</p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                        <label className="text-[12px] text-ink-muted">Minimum<input type="number" min="0" inputMode="numeric" value={budget.min} onChange={(e) => setBudget((b) => ({ ...b, min: e.target.value }))} placeholder="₹0" className="input mt-1" /></label>
                        <label className="text-[12px] text-ink-muted">Maximum<input type="number" min="0" inputMode="numeric" value={budget.max} onChange={(e) => setBudget((b) => ({ ...b, max: e.target.value }))} placeholder="Any" className="input mt-1" /></label>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {[3000, 5000, 8000].map((m) => (
                            <button key={m} type="button" onClick={() => setBudget({ min: '', max: String(m) })} className={`rounded-md border px-2.5 py-1 text-sm ${String(budget.max) === String(m) && !budget.min ? 'border-ink bg-ink text-white' : 'border-ink/15 text-ink-soft hover:border-ink/40'}`}>Under {formatINR(m)}</button>
                        ))}
                    </div>
                </div>
            )}
        </form>
    );
}

/* ------------------------------------------------------------------ map */

function priceIcon(price, active) {
    return L.divIcon({
        className: '',
        html: `<span class="price-pin${active ? ' is-active' : ''}">${formatINR(price)}</span>`,
        iconSize: [0, 0],
    });
}

function FitBounds({ points }) {
    const map = useMap();
    const key = points.map((p) => p.join(',')).join('|');
    useEffect(() => {
        if (!points.length) return;
        if (points.length === 1) map.setView(points[0], 12);
        else map.fitBounds(points, { padding: [40, 40], maxZoom: 12 });
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}

function ResultsMap({ items, hovered, onSelect }) {
    const placed = items.map((l) => ({ l, at: coordsOf(l) })).filter((x) => x.at);
    return (
        <div className="map-quiet relative z-0 h-full overflow-hidden rounded-xl border border-ink/10">
            <MapContainer center={[20.6, 78.9]} zoom={5} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
                <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
                <FitBounds points={placed.map((p) => p.at)} />
                {placed.map(({ l, at }) => (
                    <Marker key={l._id} position={at} icon={priceIcon(l.price, hovered === l._id)} zIndexOffset={hovered === l._id ? 1000 : 0} eventHandlers={{ click: () => onSelect(l._id) }} />
                ))}
            </MapContainer>
            <p className="pointer-events-none absolute bottom-2 left-2 z-[400] rounded bg-white/90 px-2 py-0.5 text-[11px] text-ink-muted">Locations are approximate</p>
        </div>
    );
}

/* ------------------------------------------------------------------ page */

export default function BookingPage() {
    const [params, setParams] = useSearchParams();
    const navigate = useNavigate();
    const [listings, setListings] = useState(null);
    const [error, setError] = useState('');
    const [hovered, setHovered] = useState(null);
    const [showMap, setShowMap] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1280);
    const [drawer, setDrawer] = useState(false);
    const [tagQuery, setTagQuery] = useState('');

    const q = {
        where: params.get('city') || params.get('location') || '',
        checkIn: params.get('checkIn') || '',
        checkOut: params.get('checkOut') || '',
        guests: Number(params.get('guests')) || 1,
        min: params.get('minPrice') || '',
        max: params.get('maxPrice') || '',
    };
    const sort = params.get('sort') || 'recommended';
    const tags = useMemo(() => (params.get('tags') ? params.get('tags').split(',') : []), [params]);
    const coLivingOnly = params.get('coliving') === '1';
    const nights = nightsBetween(q.checkIn, q.checkOut);

    const setParam = (patch) => {
        const next = new URLSearchParams(params);
        Object.entries(patch).forEach(([k, v]) => (v === '' || v === null || v === undefined || v === false ? next.delete(k) : next.set(k, v)));
        setParams(next, { replace: false });
    };

    useEffect(() => {
        let live = true;
        setListings(null);
        setError('');
        const sp = new URLSearchParams();
        if (q.where) sp.set('location', q.where);
        if (q.min) sp.set('minPrice', q.min);
        if (q.max) sp.set('maxPrice', q.max);
        if (q.checkIn && q.checkOut) { sp.set('startDate', q.checkIn); sp.set('endDate', q.checkOut); }
        sp.set('sort', 'recommended');
        fetch(`${API_URL}/listings/availability?${sp}`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Could not load stays'))))
            .then((d) => live && setListings(Array.isArray(d) ? d : []))
            .catch((e) => live && setError(e.message));
        return () => { live = false; };
    }, [q.where, q.min, q.max, q.checkIn, q.checkOut]);

    const popularTags = useMemo(() => {
        const counts = {};
        (listings || []).forEach((l) => (l.tags || []).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
        return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t]) => t);
    }, [listings]);

    const shown = useMemo(() => {
        let rows = [...(listings || [])];
        if (tags.length) rows = rows.filter((l) => tags.every((t) => (l.tags || []).includes(t)));
        if (coLivingOnly) rows = rows.filter((l) => l.coLiving?.enabled && l.beds > 1);
        if (q.guests > 1) rows = rows.filter((l) => (l.beds || 1) * 2 >= q.guests);
        if (sort === 'price_asc') rows.sort((a, b) => a.price - b.price);
        if (sort === 'price_desc') rows.sort((a, b) => b.price - a.price);
        if (sort === 'rating') rows.sort((a, b) => (b.rating || 0) - (a.rating || 0) || b.reviewCount - a.reviewCount);
        rows.sort((a, b) => Number(Boolean(a.isBooked)) - Number(Boolean(b.isBooked))); // free on your dates first, order kept otherwise
        return rows;
    }, [listings, tags, coLivingOnly, q.guests, sort]);

    const onSearch = (s) => setParam({ city: s.where, location: '', checkIn: s.checkIn && s.checkOut ? s.checkIn : '', checkOut: s.checkIn && s.checkOut ? s.checkOut : '', guests: s.guests > 1 ? s.guests : '', minPrice: s.min, maxPrice: s.max });
    const toggleTag = (t) => setParam({ tags: (tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t]).join(',') });
    const selectFromMap = (id) => {
        setHovered(id);
        document.getElementById(`stay-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    const place = q.where ? q.where.replace(/\b\w/g, (m) => m.toUpperCase()) : null; // display only
    const activeFilters = tags.length + (coLivingOnly ? 1 : 0) + (q.min || q.max ? 1 : 0);
    const free = shown.filter((l) => !l.isBooked).length;

    return (
        <>
            <Seo title={place ? `Stays in ${place}` : 'Stays across India'} description={`Homes${place ? ` in ${place}` : ''} ranked by how reliably they deliver what they promise.`} />
            <main className="pb-24 pt-16">
                <div className="border-b border-ink/10 bg-sand-50">
                    <div className="container-page py-6">
                        <SearchConsole initial={q} onSearch={onSearch} />
                    </div>
                    <div className="container-page flex items-center gap-2 overflow-x-auto pb-4 [scrollbar-width:none]">
                        <button type="button" onClick={() => setDrawer(true)} className="inline-flex shrink-0 items-center gap-2 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-sm text-ink hover:border-ink/40">
                            <FiSliders size={14} /> Filters{activeFilters ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] text-white">{activeFilters}</span> : null}
                        </button>
                        <span className="mx-1 h-5 w-px shrink-0 bg-ink/15" />
                        <button type="button" onClick={() => setParam({ coliving: coLivingOnly ? '' : '1' })} aria-pressed={coLivingOnly} className={`shrink-0 rounded-md border px-3 py-1.5 text-sm transition ${coLivingOnly ? 'border-ink bg-ink text-white' : 'border-ink/15 bg-white text-ink-soft hover:border-ink/40'}`}>Book a room</button>
                        {popularTags.slice(0, 7).map((t) => (
                            <button key={t} type="button" onClick={() => toggleTag(t)} aria-pressed={tags.includes(t)} className={`shrink-0 rounded-md border px-3 py-1.5 text-sm capitalize transition ${tags.includes(t) ? 'border-ink bg-ink text-white' : 'border-ink/15 bg-white text-ink-soft hover:border-ink/40'}`}>{t}</button>
                        ))}
                    </div>
                </div>

                <div className="container-page">
                    <div className="flex flex-wrap items-end justify-between gap-4 pb-5 pt-8">
                        <div>
                            <h1 className="font-display text-[2rem] font-medium leading-tight sm:text-[2.4rem]">{place ? `Stays in ${place}` : 'Stays across India'}</h1>
                            <p className="mt-1 text-[15px] text-ink-soft">
                                {listings === null ? 'Looking…' : (
                                    <>
                                        <span className="num">{shown.length}</span> home{shown.length === 1 ? '' : 's'}
                                        {nights > 0 && <> · <span className="num">{free}</span> free {shortDate(q.checkIn)} – {shortDate(q.checkOut)}</>}
                                        {sort === 'recommended' && <> · ranked by <a href="#fidelity-note" className="underline decoration-ink/25 underline-offset-4 hover:decoration-ink">Fidelity</a></>}
                                    </>
                                )}
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 text-sm text-ink-soft">
                                Sort
                                <select value={sort} onChange={(e) => setParam({ sort: e.target.value === 'recommended' ? '' : e.target.value })} className="rounded-md border border-ink/15 bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-ink/40">
                                    {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                                </select>
                            </label>
                            <button type="button" onClick={() => setShowMap((m) => !m)} className="hidden items-center gap-2 rounded-md border border-ink/15 bg-white px-3 py-1.5 text-sm text-ink hover:border-ink/40 lg:inline-flex">
                                {showMap ? <><FiList size={14} /> Hide map</> : <><FiMap size={14} /> Show map</>}
                            </button>
                        </div>
                    </div>

                    <div className={`grid gap-8 ${showMap ? 'lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]' : ''}`}>
                        <div>
                            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
                            {listings === null ? (
                                <div className={`grid gap-x-6 gap-y-10 sm:grid-cols-2 ${showMap ? '' : 'lg:grid-cols-3'}`}>{Array.from({ length: 6 }, (_, i) => <ListingCardSkeleton key={i} />)}</div>
                            ) : shown.length === 0 ? (
                                <div className="border-t border-ink/10 py-16">
                                    <p className="font-display text-2xl">Nothing matches that yet.</p>
                                    <p className="mt-2 max-w-md text-ink-soft">Try fewer filters, a wider budget, or describe what you want and let the trip planner look for you.</p>
                                    <div className="mt-6 flex gap-3">
                                        <button type="button" className="btn-secondary" onClick={() => setParams(new URLSearchParams())}>Clear everything</button>
                                        <button type="button" className="btn-ghost" onClick={() => navigate('/concierge')}>Plan a trip</button>
                                    </div>
                                </div>
                            ) : (
                                <ul className={`grid gap-x-6 gap-y-10 sm:grid-cols-2 ${showMap ? '' : 'lg:grid-cols-3'}`}>
                                    {shown.map((l, i) => (
                                        <li key={l._id} id={`stay-${l._id}`}>
                                            <ListingCard listing={l} index={i} nights={nights} onHover={setHovered} active={hovered === l._id} />
                                        </li>
                                    ))}
                                </ul>
                            )}

                            <aside id="fidelity-note" className="mt-16 grid gap-6 border-t border-ink/10 pt-8 text-sm text-ink-soft sm:grid-cols-[180px_1fr]">
                                <p className="kicker pt-1">About the ranking</p>
                                <p className="max-w-2xl leading-relaxed">
                                    The ring on each photo is the home’s <span className="font-medium text-ink">Fidelity</span>: how reliably it delivers what its listing and price promise.
                                    A language model checks each claim against what guests wrote, private feedback counts more than public stars, and letdowns weigh more than pleasant surprises.
                                    Homes rank on the cautious end of their likely range, and one place in six goes to a newer home so it can be discovered.
                                </p>
                            </aside>
                        </div>

                        {showMap && (
                            <div className="hidden lg:block">
                                <div className="sticky top-20 h-[calc(100vh-6.5rem)]">
                                    <ResultsMap items={shown} hovered={hovered} onSelect={selectFromMap} />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </main>

            {drawer && (
                <div className="fixed inset-0 z-[1500] flex justify-end bg-ink/30" onMouseDown={(e) => e.target === e.currentTarget && setDrawer(false)}>
                    <div className="flex h-full w-full max-w-md flex-col bg-white shadow-lift" role="dialog" aria-modal="true" aria-label="Filters">
                        <div className="flex items-center justify-between border-b border-ink/10 px-6 py-4">
                            <p className="font-display text-xl">Filters</p>
                            <button type="button" onClick={() => setDrawer(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-sand-100" aria-label="Close"><FiX size={18} /></button>
                        </div>
                        <div className="flex-1 overflow-y-auto px-6 py-6">
                            <p className="kicker">Way to stay</p>
                            <label className="mt-3 flex items-start gap-3">
                                <input type="checkbox" checked={coLivingOnly} onChange={() => setParam({ coliving: coLivingOnly ? '' : '1' })} className="mt-1 h-4 w-4 accent-forest-800" />
                                <span><span className="block text-[15px]">Book a single room</span><span className="block text-sm text-ink-muted">Homes that rent rooms separately. Other rooms go to other travellers.</span></span>
                            </label>
                            <p className="kicker mt-8">Features</p>
                            <input value={tagQuery} onChange={(e) => setTagQuery(e.target.value)} placeholder="Search features" className="input mt-3" />
                            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                                {popularTags.filter((t) => t.toLowerCase().includes(tagQuery.toLowerCase())).map((t) => (
                                    <li key={t}>
                                        <label className="flex items-center gap-2 text-[15px] capitalize">
                                            <input type="checkbox" checked={tags.includes(t)} onChange={() => toggleTag(t)} className="h-4 w-4 accent-forest-800" /> {t}
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="flex items-center justify-between border-t border-ink/10 px-6 py-4">
                            <button type="button" className="text-sm underline underline-offset-4" onClick={() => setParam({ tags: '', coliving: '', minPrice: '', maxPrice: '' })}>Clear all</button>
                            <button type="button" className="btn-primary" onClick={() => setDrawer(false)}>Show {shown.length} home{shown.length === 1 ? '' : 's'}</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
