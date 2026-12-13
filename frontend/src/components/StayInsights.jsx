import { useEffect, useState } from 'react';
import { FaLeaf, FaSolarPanel, FaWater, FaRecycle, FaCloud } from 'react-icons/fa';
import { FiInfo, FiTrendingDown, FiTrendingUp, FiMinus } from 'react-icons/fi';
import { aiService, formatINR } from '../services/aiService';

const DIMENSIONS = [
    { key: 'energyEfficiency', label: 'Energy', icon: FaSolarPanel, color: 'bg-amber-400' },
    { key: 'waterConservation', label: 'Water', icon: FaWater, color: 'bg-sky-500' },
    { key: 'wasteManagement', label: 'Waste', icon: FaRecycle, color: 'bg-forest-500' },
    { key: 'carbonFootprint', label: 'Carbon', icon: FaCloud, color: 'bg-forest-700' },
];

function Ring({ value }) {
    const r = 42;
    const c = 2 * Math.PI * r;
    const has = typeof value === 'number';
    return (
        <div className="relative grid h-28 w-28 shrink-0 place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
                <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-forest-100" />
                {has && (
                    <circle
                        cx="50" cy="50" r={r} fill="none" strokeWidth="9" strokeLinecap="round"
                        className="stroke-forest-600 transition-[stroke-dashoffset] duration-1000 ease-out"
                        strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)}
                    />
                )}
            </svg>
            <div className="text-center">
                <div className="font-display text-3xl font-semibold text-forest-800">{has ? value : '—'}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Eco Score</div>
            </div>
        </div>
    );
}

function Tip({ children }) {
    return (
        <span className="group relative inline-flex">
            <FiInfo className="text-ink-muted" size={13} tabIndex={0} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-64 -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-xs font-normal leading-relaxed text-white opacity-0 shadow-lift transition group-hover:opacity-100 group-focus-within:opacity-100">
                {children}
            </span>
        </span>
    );
}

export default function StayInsights({ listingId }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let alive = true;
        setData(null);
        aiService.insights(listingId).then((d) => alive && setData(d)).catch(() => alive && setError(true));
        return () => {
            alive = false;
        };
    }, [listingId]);

    if (error) return null;
    if (!data) {
        return (
            <section className="card mb-6 p-6">
                <div className="skeleton h-6 w-48" />
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                    {[0, 1, 2].map((i) => <div key={i} className="skeleton h-36" />)}
                </div>
            </section>
        );
    }

    const { eco, fairPrice, footprint, reviewPulse } = data;
    const TrendIcon = fairPrice.deltaPct < -3 ? FiTrendingDown : fairPrice.deltaPct > 3 ? FiTrendingUp : FiMinus;

    return (
        <section className="card mb-6 overflow-hidden" aria-labelledby="insights-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/5 px-6 py-5">
                <div>
                    <h2 id="insights-title" className="font-display text-2xl font-semibold">Stay Insights</h2>
                    <p className="text-sm text-ink-muted">Computed from guest reviews and comparable stays, not set by the host.</p>
                </div>
                <span className="badge bg-forest-50 text-forest-800 ring-1 ring-forest-200"><FaLeaf size={10} /> Boulevard exclusive</span>
            </div>

            <div className="grid gap-px bg-ink/5 lg:grid-cols-3">
                {/* Eco score */}
                <div className="bg-white p-6">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                        Eco Score <Tip>Average of guests’ 1–5 ratings for energy, water, waste and carbon practices, scaled to 0–100. Hosts can’t edit it.</Tip>
                    </div>
                    <div className="mt-4 flex items-center gap-5">
                        <Ring value={eco.score} />
                        <div className="min-w-0 flex-1 space-y-2">
                            {eco.score === null ? (
                                <p className="text-sm text-ink-soft">No guest eco ratings yet. Stayed here? Rate its sustainability in your review.</p>
                            ) : (
                                DIMENSIONS.map(({ key, label, icon: Icon, color }) => (
                                    <div key={key}>
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="flex items-center gap-1.5 text-ink-soft"><Icon size={11} /> {label}</span>
                                            <span className="font-semibold">{eco.dimensions[key] ?? '–'}</span>
                                        </div>
                                        <div className="mt-1 h-1.5 rounded-full bg-sand-100">
                                            <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${eco.dimensions[key] ?? 0}%` }} />
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                    {eco.score !== null && (
                        <p className="mt-3 text-xs text-ink-muted">
                            Grade {eco.grade} · {eco.ratingsCount} guest rating{eco.ratingsCount === 1 ? '' : 's'} · {eco.confidence} confidence
                        </p>
                    )}
                    {eco.features?.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                            {eco.features.map((f) => <span key={f} className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-medium text-forest-800">{f}</span>)}
                        </div>
                    )}
                </div>

                {/* Fair price */}
                <div className="bg-white p-6">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                        Fair Price Index <Tip>Where this stay’s price per bedroom sits among comparable stays. 0 is the cheapest, 100 the most expensive.</Tip>
                    </div>
                    {fairPrice.available ? (
                        <>
                            <p className="mt-4 font-display text-3xl font-semibold text-ink">{fairPrice.label}</p>
                            <div className="relative mt-5 h-2.5 rounded-full bg-gradient-to-r from-forest-400 via-amber-300 to-clay-500">
                                <span
                                    className="absolute -top-1.5 h-5 w-5 -translate-x-1/2 rounded-full border-4 border-white bg-ink shadow transition-[left] duration-1000"
                                    style={{ left: `${Math.min(97, Math.max(3, fairPrice.percentile))}%` }}
                                />
                            </div>
                            <div className="mt-1.5 flex justify-between text-[11px] text-ink-muted"><span>Great value</span><span>Premium</span></div>
                            <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
                                <TrendIcon className={fairPrice.deltaPct < 0 ? 'text-forest-600' : 'text-clay-600'} />
                                {Math.abs(fairPrice.deltaPct)}% {fairPrice.deltaPct < 0 ? 'below' : 'above'} the median of {formatINR(fairPrice.medianPrice)}
                            </p>
                            <p className="mt-1 text-xs text-ink-muted">Compared with {fairPrice.comparables} {fairPrice.basis}</p>
                        </>
                    ) : (
                        <p className="mt-4 text-sm text-ink-soft">{fairPrice.reason}</p>
                    )}
                </div>

                {/* Footprint */}
                <div className="bg-white p-6">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                        Stay Footprint <Tip>Estimate: a home bedroom-night baseline of {footprint.assumptions.homeBedroomNightKg} kg CO₂e, reduced by up to {footprint.assumptions.maxPracticeReduction * 100}% for guest-rated energy and carbon practices, compared with {footprint.assumptions.hotelRoomNightKg} kg per conventional hotel room-night.</Tip>
                    </div>
                    <p className="mt-4 font-display text-3xl font-semibold text-ink">
                        {footprint.perNightKg} <span className="text-base font-sans font-medium text-ink-muted">kg CO₂e / night</span>
                    </p>
                    <div className="mt-4 space-y-2">
                        <div className="h-2 rounded-full bg-sand-100">
                            <div className="h-2 rounded-full bg-forest-600" style={{ width: `${Math.min(100, (footprint.perNightKg / footprint.hotelEquivalentKg) * 100)}%` }} />
                        </div>
                        <div className="h-2 rounded-full bg-ink/15" />
                        <div className="flex justify-between text-[11px] text-ink-muted"><span>This stay</span><span>Hotel equivalent · {footprint.hotelEquivalentKg} kg</span></div>
                    </div>
                    <p className="mt-4 text-sm text-ink-soft">
                        About <span className="font-semibold text-forest-700">{footprint.savingPct}% lower</span> than hotel rooms for the same group, or {footprint.savedPerWeekKg} kg saved over a week.
                    </p>
                    {!footprint.basedOnGuestData && <p className="mt-1 text-xs text-ink-muted">Baseline only; no guest energy ratings yet.</p>}
                </div>
            </div>

            {reviewPulse.length > 0 && (
                <div className="border-t border-ink/5 px-6 py-5">
                    <h3 className="text-sm font-semibold text-ink">Review Pulse <span className="font-normal text-ink-muted">· what {data.reviewCount} guest review{data.reviewCount === 1 ? '' : 's'} talk about</span></h3>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {reviewPulse.map((p) => (
                            <span
                                key={p.aspect}
                                className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ${p.sentiment === 'positive' ? 'bg-forest-50 text-forest-800 ring-forest-200' : p.sentiment === 'mixed' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-red-50 text-red-700 ring-red-200'
                                    }`}
                                title={`${p.mentions} mentions, ${p.avgRating}★ average among them`}
                            >
                                {p.aspect} · {p.avgRating}★ <span className="opacity-60">({p.mentions})</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
}
