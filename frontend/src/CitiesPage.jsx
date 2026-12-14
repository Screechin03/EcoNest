import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiSearch } from 'react-icons/fi';
import Seo from './components/Seo';
import { fidelityColor } from './components/FidelityScore';
import { API_URL } from './config';
import { formatINR } from './services/aiService';

const median = (xs) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const scored = (l) => l.fidelity && !l.fidelity.provisional && (l.fidelity.confidence ?? 0) > 0;

/** Every home in the city as a dot on the Fidelity scale. */
function FidelityStrip({ homes, height = 28 }) {
    const pts = homes.filter(scored).map((l) => ({ id: l._id, v: l.fidelity.score, title: l.title }));
    return (
        <div className="relative" style={{ height }} aria-label={pts.length ? `${pts.length} scored homes, Fidelity ${Math.min(...pts.map((p) => p.v))} to ${Math.max(...pts.map((p) => p.v))}` : 'No scored homes yet'}>
            <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(226,112,58), rgb(233,185,73) 50%, rgb(66,138,99))', opacity: 0.35 }} />
            {pts.map((p, i) => (
                <span
                    key={p.id}
                    title={`${p.title}: ${p.v}`}
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-white shadow-[0_1px_3px_rgba(0,0,0,0.25)]"
                    style={{ left: `${p.v}%`, background: fidelityColor(p.v), transform: `translate(-50%, calc(-50% + ${((i % 3) - 1) * 5}px))` }}
                />
            ))}
            {!pts.length && <span className="absolute inset-0 grid place-items-center"><span className="bg-sand-50 px-2 text-[11px] text-ink-muted">no guest scores yet</span></span>}
        </div>
    );
}

function Mosaic({ images, name, tall }) {
    const [a, b, c] = images;
    return (
        <div className={`grid h-full grid-cols-3 grid-rows-2 gap-1.5 overflow-hidden rounded-lg bg-sand-100 ${tall ? 'min-h-[420px]' : 'aspect-[4/3]'}`}>
            {a && <img src={a} alt={name} loading="lazy" className={`h-full w-full object-cover transition duration-500 group-hover:scale-[1.02] ${b ? 'col-span-2 row-span-2' : 'col-span-3 row-span-2'}`} />}
            {b && <img src={b} alt="" loading="lazy" className={`h-full w-full object-cover ${c ? '' : 'row-span-2'}`} />}
            {c && <img src={c} alt="" loading="lazy" className="h-full w-full object-cover" />}
        </div>
    );
}

function Facts({ city, big }) {
    return (
        <dl className={`grid grid-cols-3 gap-4 border-y border-ink/10 py-4 ${big ? 'mt-8' : 'mt-4'}`}>
            <div><dt className="text-[11px] uppercase tracking-[0.14em] text-ink-muted">Homes</dt><dd className={`mt-1 font-display num ${big ? 'text-3xl' : 'text-xl'}`}>{city.homes.length}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-[0.14em] text-ink-muted">From</dt><dd className={`mt-1 font-display num ${big ? 'text-3xl' : 'text-xl'}`}>{formatINR(city.from)}</dd></div>
            <div>
                <dt className="text-[11px] uppercase tracking-[0.14em] text-ink-muted">Fidelity</dt>
                <dd className={`mt-1 font-display num ${big ? 'text-3xl' : 'text-xl'}`} style={{ color: city.fidelity !== null ? fidelityColor(city.fidelity) : undefined }}>{city.fidelity ?? '—'}</dd>
            </div>
        </dl>
    );
}

export default function CitiesPage() {
    const [listings, setListings] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');

    useEffect(() => {
        fetch(`${API_URL}/listings`)
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Could not load cities'))))
            .then(setListings)
            .catch((e) => setError(e.message));
    }, []);

    const cities = useMemo(() => {
        const by = new Map();
        for (const l of listings || []) {
            const name = (l.city || '').trim();
            if (!name) continue;
            const key = name.toLowerCase();
            if (!by.has(key)) by.set(key, { name, state: l.state, homes: [] });
            by.get(key).homes.push(l);
        }
        return [...by.values()].map((c) => {
            const s = c.homes.filter(scored);
            const best = [...s].sort((a, b) => b.fidelity.rankKey - a.fidelity.rankKey)[0];
            return {
                ...c,
                from: Math.min(...c.homes.map((h) => h.price)),
                typical: median(c.homes.map((h) => h.price)),
                fidelity: s.length ? Math.round(s.reduce((t, h) => t + h.fidelity.score, 0) / s.length) : null,
                best,
                areas: [...new Set(c.homes.map((h) => h.area).filter(Boolean))],
                images: c.homes.flatMap((h) => h.images?.slice(0, 1) || []).slice(0, 3),
                coLiving: c.homes.filter((h) => h.coLiving?.enabled && h.beds > 1).length,
            };
        }).sort((a, b) => b.homes.length - a.homes.length || (b.fidelity ?? 0) - (a.fidelity ?? 0));
    }, [listings]);

    const shown = cities.filter((c) => `${c.name} ${c.state || ''} ${c.areas.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()));
    const [feature, ...rest] = shown;
    const total = listings?.length ?? 0;
    const from = listings?.length ? Math.min(...listings.map((l) => l.price)) : null;
    const to = (c) => `/bookings?city=${encodeURIComponent(c.name)}`;

    return (
        <>
            <Seo title="Cities" description="Every city with homes on Boulevard, with prices and how reliably each city's homes deliver what they promise." />
            <main className="container-page pb-24 pt-28">
                <header className="grid gap-8 border-b border-ink/10 pb-10 lg:grid-cols-[1fr_auto] lg:items-end">
                    <div>
                        <p className="kicker">Cities</p>
                        <h1 className="mt-3 max-w-3xl font-display text-[2.6rem] font-medium leading-[1.05] tracking-tight sm:text-[3.6rem]">Where to next</h1>
                        <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-ink-soft">
                            {listings ? <><span className="num">{total}</span> homes in <span className="num">{cities.length}</span> cities, from <span className="num">{formatINR(from)}</span> a night. Each dot below is one home, placed by how well it keeps its promises.</> : 'Gathering every city we have homes in…'}
                        </p>
                    </div>
                    <label className="relative block w-full lg:w-80">
                        <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a city or area" className="input pl-10" aria-label="Find a city or area" />
                    </label>
                </header>

                {error && <p className="mt-8 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

                {!listings && !error && (
                    <div className="mt-10 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
                        <div className="skeleton min-h-[420px] rounded-lg" />
                        <div className="space-y-4"><div className="skeleton h-14 w-2/3" /><div className="skeleton h-24" /><div className="skeleton h-10 w-1/2" /></div>
                    </div>
                )}

                {listings && !shown.length && (
                    <div className="py-20">
                        <p className="font-display text-2xl">No city matches “{query}”.</p>
                        <button type="button" className="btn-secondary mt-6" onClick={() => setQuery('')}>Show all cities</button>
                    </div>
                )}

                {feature && (
                    <Link to={to(feature)} className="group mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-14">
                        <Mosaic images={feature.images} name={feature.name} tall />
                        <div className="flex flex-col justify-center">
                            <p className="font-display text-sm text-ink-muted num">01</p>
                            <h2 className="mt-2 font-display text-[3rem] font-medium leading-none tracking-tight sm:text-[4.2rem]">{feature.name}</h2>
                            {feature.state && <p className="mt-2 text-[15px] uppercase tracking-[0.12em] text-ink-muted">{feature.state}</p>}
                            <Facts city={feature} big />
                            <div className="mt-5">
                                <p className="mb-1 flex justify-between text-[11px] uppercase tracking-[0.14em] text-ink-muted"><span>Broken promises</span><span>Kept</span></p>
                                <FidelityStrip homes={feature.homes} height={34} />
                            </div>
                            {feature.areas.length > 0 && <p className="mt-5 text-[15px] text-ink-soft">{feature.areas.join(' · ')}</p>}
                            {feature.best && <p className="mt-2 text-[15px] text-ink-soft">Most reliable: <span className="text-ink">{feature.best.title}</span></p>}
                            <span className="mt-7 inline-flex items-center gap-2 text-[15px] font-medium text-ink">
                                See {feature.homes.length} stays in {feature.name} <FiArrowRight className="transition group-hover:translate-x-1" />
                            </span>
                        </div>
                    </Link>
                )}

                {rest.length > 0 && (
                    <ul className="mt-20 grid gap-x-8 gap-y-14 border-t border-ink/10 pt-12 sm:grid-cols-2 lg:grid-cols-3">
                        {rest.map((c, i) => (
                            <li key={c.name}>
                                <Link to={to(c)} className="group block">
                                    <Mosaic images={c.images} name={c.name} />
                                    <div className="mt-4 flex items-baseline justify-between gap-3">
                                        <h3 className="font-display text-[1.9rem] font-medium leading-none">{c.name}</h3>
                                        <span className="font-display text-sm text-ink-muted num">{String(i + 2).padStart(2, '0')}</span>
                                    </div>
                                    {c.state && <p className="mt-1 text-[13px] uppercase tracking-[0.12em] text-ink-muted">{c.state}</p>}
                                    <Facts city={c} />
                                    <div className="mt-3"><FidelityStrip homes={c.homes} /></div>
                                    <p className="mt-2 text-sm text-ink-soft">
                                        {c.areas.slice(0, 3).join(' · ')}{c.coLiving ? `${c.areas.length ? ' · ' : ''}${c.coLiving} with rooms to share` : ''}
                                    </p>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </main>
        </>
    );
}
