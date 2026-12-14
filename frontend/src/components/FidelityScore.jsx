import { useEffect, useId, useState } from 'react';
import { API_URL } from '../config';

/* Colour scale shared by every Fidelity visual: clay (broken promises) → amber → forest (kept). */
const STOPS = [[0, [226, 112, 58]], [50, [233, 185, 73]], [100, [66, 138, 99]]];
export function fidelityColor(v) {
    const x = Math.max(0, Math.min(100, v ?? 0));
    const i = x <= 50 ? 0 : 1;
    const [a, ca] = STOPS[i], [b, cb] = STOPS[i + 1];
    const t = (x - a) / (b - a);
    return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * t)).join(',')})`;
}
const GRADIENT = 'linear-gradient(90deg, rgb(226,112,58) 0%, rgb(233,185,73) 50%, rgb(66,138,99) 100%)';

const PILLAR_NOTES = {
    stay: 'Cleanliness, comfort and the host, against what the price led guests to expect',
    utilities: 'Wifi, power, water, AC: did what was listed actually work',
    location: 'The area, noise and getting around, as guests describe it',
    value: 'Whether guests felt it was worth what they paid',
    reliability: 'Completed stays, returning guests, host cancellations, serious problems',
};
const ORDER = ['stay', 'utilities', 'location', 'value', 'reliability'];

const guestsCount = (e = {}) => (e.review || 0) + (e.feedback || 0);
export const hasEvidence = (f) => f && !f.provisional && guestsCount(f.evidence) + (f.evidence?.completedStays || 0) > 0;

/** Small ring for cards and headers. */
export function FidelityBadge({ fidelity, size = 40, className = '' }) {
    if (!fidelity) return null;
    const known = !fidelity.provisional && (fidelity.confidence ?? 0) > 0;
    if (!known) {
        return <span className={`inline-flex items-center rounded-md bg-white/95 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink ${className}`}>New</span>;
    }
    const v = fidelity.score;
    return (
        <span className={`relative inline-grid place-items-center rounded-full bg-white ${className}`} style={{ width: size, height: size }} title={`Fidelity ${v} of 100`}>
            <span className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(${fidelityColor(v)} ${v * 3.6}deg, rgba(21,33,27,0.08) 0)` }} />
            <span className="absolute rounded-full bg-white" style={{ inset: Math.max(3, size * 0.09) }} />
            <span className="relative font-display font-medium num text-ink" style={{ fontSize: size * 0.36 }}>{v}</span>
        </span>
    );
}

/** 270° dial with the score arc and the 80% credible band drawn outside it. */
function Dial({ score, lower, upper, muted }) {
    const id = useId().replace(/:/g, '');
    const size = 220, c = size / 2, r = 86, R = 100;
    const start = 135, sweep = 270;
    const pt = (deg, rad) => [c + rad * Math.cos((deg * Math.PI) / 180), c + rad * Math.sin((deg * Math.PI) / 180)];
    const arc = (from, to, rad) => {
        const [x1, y1] = pt(start + (sweep * from) / 100, rad);
        const [x2, y2] = pt(start + (sweep * to) / 100, rad);
        const large = (sweep * (to - from)) / 100 > 180 ? 1 : 0;
        return `M ${x1} ${y1} A ${rad} ${rad} 0 ${large} 1 ${x2} ${y2}`;
    };
    return (
        <svg viewBox={`0 0 ${size} ${size}`} className="h-[220px] w-[220px]" role="img" aria-label={muted ? 'Not scored yet' : `Fidelity ${score} of 100, likely between ${Math.round(lower)} and ${Math.round(upper)}`}>
            <defs>
                <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0">
                    <stop offset="0%" stopColor="rgb(226,112,58)" />
                    <stop offset="55%" stopColor="rgb(233,185,73)" />
                    <stop offset="100%" stopColor="rgb(66,138,99)" />
                </linearGradient>
            </defs>
            {Array.from({ length: 11 }, (_, i) => {
                const [x1, y1] = pt(start + sweep * (i / 10), r - 15);
                const [x2, y2] = pt(start + sweep * (i / 10), r - (i % 5 === 0 ? 22 : 18));
                return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(21,33,27,0.22)" strokeWidth="1.2" />;
            })}
            <path d={arc(0, 100, r)} fill="none" stroke="rgba(21,33,27,0.08)" strokeWidth="12" strokeLinecap="round" />
            {!muted && (
                <>
                    <path d={arc(0, Math.max(1, score), r)} pathLength="1000" fill="none" stroke={`url(#g${id})`} strokeWidth="12" strokeLinecap="round" className="fidelity-arc" />
                    <path d={arc(Math.max(0, lower), Math.min(100, upper), R)} fill="none" stroke={fidelityColor(score)} strokeOpacity="0.45" strokeWidth="4" strokeLinecap="round" />
                </>
            )}
            <text x={c} y={c + 6} textAnchor="middle" className="fill-ink font-display" style={{ fontSize: 58, fontWeight: 500 }}>{muted ? '—' : score}</text>
            <text x={c} y={c + 32} textAnchor="middle" className="fill-ink-muted" style={{ fontSize: 11, letterSpacing: '0.14em' }}>OF 100</text>
        </svg>
    );
}

function PillarRow({ name, p }) {
    const col = fidelityColor(p.score);
    return (
        <li className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 py-3.5">
            <div>
                <p className="text-[15px] font-medium text-ink">{p.label}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-ink-muted">{PILLAR_NOTES[name]}</p>
            </div>
            <p className="font-display text-2xl leading-none num" style={{ color: col }}>{Math.round(p.score)}</p>
            <div className="relative col-span-2 mt-3 h-2 rounded-full" style={{ background: GRADIENT }}>
                <div className="absolute inset-0 rounded-full bg-white/75" />
                <div className="absolute top-0 h-2 rounded-full" style={{ left: `${p.lower}%`, width: `${Math.max(1.5, p.upper - p.lower)}%`, background: col, opacity: 0.55 }} />
                <div className="absolute -top-1 h-4 w-[3px] -translate-x-1/2 rounded-full bg-ink" style={{ left: `${p.score}%` }} />
            </div>
        </li>
    );
}

function Promise({ c }) {
    const seen = c.confirmed + c.contradicted;
    const pct = Math.round(c.kept * 100);
    const verdict = !seen ? 'Not checked yet' : c.contradicted === 0 ? `Confirmed by ${Math.round(c.confirmed)} guest${Math.round(c.confirmed) === 1 ? '' : 's'}` : `${Math.round(c.confirmed)} confirmed, ${Math.round(c.contradicted)} disputed`;
    return (
        <li className="flex items-center gap-3 py-2.5">
            <span className="relative h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: seen ? fidelityColor(pct) : 'rgba(21,33,27,0.15)' }} />
            <span className="min-w-0 flex-1">
                <span className="block text-[15px] text-ink">{c.label}</span>
                <span className="block text-[13px] text-ink-muted">{verdict}</span>
            </span>
            {seen > 0 && <span className="text-sm font-medium num" style={{ color: fidelityColor(pct) }}>{pct}%</span>}
        </li>
    );
}

const ago = (d) => {
    const m = Math.round((Date.now() - new Date(d)) / 60000);
    if (m < 60) return `${Math.max(1, m)} min ago`;
    if (m < 60 * 36) return `${Math.round(m / 60)} h ago`;
    return `${Math.round(m / 1440)} days ago`;
};

const modelName = (m) => {
    const e = m?.extractor || '';
    if (e.startsWith('mlx:') || e.startsWith('ollama:')) return `${e.split(/[:/]/).pop().replace(/-4bit$/i, '').replace(/:/, ' ')}, run locally`;
    return 'rule-based reader';
};

export default function FidelityScore({ listingId }) {
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        let live = true;
        setData(null);
        fetch(`${API_URL}/scores/listing/${listingId}`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((d) => live && setData(d))
            .catch(() => live && setFailed(true));
        return () => { live = false; };
    }, [listingId]);

    if (failed) return null;
    if (!data) return <div className="skeleton h-[420px] w-full rounded-xl" aria-busy="true" />;

    const ev = data.evidence || {};
    const known = hasEvidence(data);
    const claims = (data.claims || []).slice(0, 8);
    const voices = guestsCount(ev);

    return (
        <section aria-labelledby="fidelity-title" className="overflow-hidden rounded-xl border border-ink/10 bg-white">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/10 px-6 py-5 sm:px-8">
                <div>
                    <p className="kicker">Fidelity score</p>
                    <h2 id="fidelity-title" className="mt-1 font-display text-[1.75rem] font-medium leading-tight">Does it keep its promises?</h2>
                </div>
                <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-sm text-ink-soft underline decoration-ink/25 underline-offset-4 hover:text-ink">
                    {open ? 'Hide method' : 'How this is scored'}
                </button>
            </header>

            {open && (
                <ol className="grid gap-x-10 gap-y-4 border-b border-ink/10 bg-sand-50 px-6 py-6 text-sm leading-relaxed text-ink-soft sm:grid-cols-2 sm:px-8">
                    {[
                        ['Expectations first', 'A ₹15,000 night has to deliver more than a ₹2,000 one. Each home is judged against what its price and its own listing led guests to expect.'],
                        ['Promises are checked', 'A local language model reads every review and marks each listing claim, like “fast wifi” or “quiet street”, as confirmed or disputed.'],
                        ['Letdowns weigh more', 'A broken promise counts about 2.25 times as much as a pleasant surprise, the asymmetry people show in study after study.'],
                        ['Inflated stars are discounted', 'What guests write outweighs the stars they tap. Generous reviewers are evened out, and private feedback that hosts never see counts most.'],
                        ['Silence is evidence', 'Stays that end without a review count a little, since guests who say nothing tend to be less happy.'],
                        ['Uncertainty is shown', 'Every number comes with a likely range. Homes rank on the cautious end of it, so two glowing reviews can’t beat forty very good ones.'],
                    ].map(([t, d], i) => (
                        <li key={t} className="flex gap-3">
                            <span className="font-display text-lg leading-none text-ink num">{i + 1}</span>
                            <span><span className="font-medium text-ink">{t}.</span> {d}</span>
                        </li>
                    ))}
                </ol>
            )}

            <div className="grid gap-8 px-6 py-7 sm:px-8 md:grid-cols-[240px_minmax(0,1fr)] md:gap-12">
                <div className="flex flex-col items-center text-center">
                    <Dial score={data.score} lower={data.lower} upper={data.upper} muted={!known} />
                    {known ? (
                        <>
                            <p className="-mt-3 text-sm text-ink-soft">Likely between <span className="num">{Math.round(data.lower)}</span> and <span className="num">{Math.round(data.upper)}</span></p>
                            <p className="mt-1 text-[13px] text-ink-muted">
                                {voices < 5 ? 'Early read' : voices < 15 ? 'Building' : 'Well established'} · {voices} guest{voices === 1 ? '' : 's'}{ev.completedStays ? `, ${ev.completedStays} stays` : ''}
                            </p>
                            {data.cityRank && data.cityCount > 1 && <p className="mt-3 rounded-md bg-sand-100 px-2.5 py-1 text-[13px] text-ink"><span className="num">#{data.cityRank}</span> of {data.cityCount} in {data.city?.replace(/\b\w/g, (m) => m.toUpperCase())}</p>}
                        </>
                    ) : (
                        <p className="-mt-3 max-w-[220px] text-sm text-ink-soft">New here. It gets a score once guests have stayed and said how it went.</p>
                    )}
                </div>

                <div className="min-w-0">
                    {data.blurb && known && <p className="font-display text-[1.3rem] leading-snug text-ink">“{data.blurb}”</p>}
                    {data.pillars && (
                        <ul className={`divide-y divide-ink/10 ${data.blurb && known ? 'mt-4' : ''} ${known ? '' : 'opacity-50'}`}>
                            {ORDER.filter((k) => data.pillars[k]).map((k) => <PillarRow key={k} name={k} p={data.pillars[k]} />)}
                        </ul>
                    )}
                </div>
            </div>

            {(claims.length > 0 || data.highlights?.length > 0) && (
                <div className="grid gap-8 border-t border-ink/10 px-6 py-7 sm:px-8 md:grid-cols-2 md:gap-12">
                    {claims.length > 0 && (
                        <div>
                            <h3 className="text-[15px] font-medium">What the listing promises</h3>
                            <ul className="mt-2 divide-y divide-ink/5">{claims.map((c) => <Promise key={c.id} c={c} />)}</ul>
                        </div>
                    )}
                    {data.highlights?.length > 0 && (
                        <div>
                            <h3 className="text-[15px] font-medium">In guests’ words</h3>
                            <ul className="mt-3 space-y-4">
                                {data.highlights.slice(0, 4).map((h) => (
                                    <li key={h.text} className="border-l-2 pl-4 font-display text-[1.05rem] italic leading-snug text-ink-soft" style={{ borderColor: fidelityColor(data.score) }}>
                                        {h.text}
                                    </li>
                                ))}
                            </ul>
                            {data.concerns?.length > 0 && (
                                <p className="mt-5 text-sm text-ink-soft"><span className="font-medium text-clay-700">Raised by more than one guest:</span> {data.concerns.join(', ')}.</p>
                            )}
                        </div>
                    )}
                </div>
            )}

            {data.model && (
                <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-ink/10 bg-sand-50 px-6 py-3 text-[12px] text-ink-muted sm:px-8">
                    <span>Method {data.model.method} {data.model.version}</span>
                    <span>Reviews read by {modelName(data.model)}</span>
                    {ev.feedback > 0 && <span>{ev.feedback} private survey{ev.feedback === 1 ? '' : 's'}</span>}
                    {ev.politeFiveStars > 0 && <span>{ev.politeFiveStars} five-star review{ev.politeFiveStars === 1 ? '' : 's'} discounted for lukewarm text</span>}
                    {data.computedAt && <span>Updated {ago(data.computedAt)}</span>}
                </footer>
            )}
        </section>
    );
}
