import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HiSparkles } from 'react-icons/hi2';
import { FiArrowRight, FiArrowUpRight, FiMessageSquare, FiSearch, FiSliders, FiCheckCircle, FiMail } from 'react-icons/fi';
import { FaLeaf } from 'react-icons/fa';
import AskBar from './components/AskBar';
import ListingCard, { ListingCardSkeleton } from './components/ListingCard';
import Seo from './components/Seo';
import { aiService, formatINR } from './services/aiService';
import { API_URL, SITE_URL } from './config';

const FALLBACK_SUGGESTIONS = ['Quiet stay under ₹5,000', 'Eco-friendly place with great reviews', 'Somewhere with fast wifi for remote work', 'Sea view apartment'];

function useHomeData() {
    const [state, setState] = useState({ suggestions: FALLBACK_SUGGESTIONS, stats: null, listings: null, cities: null });
    useEffect(() => {
        let alive = true;
        const set = (patch) => alive && setState((s) => ({ ...s, ...patch }));
        aiService.suggestions().then((d) => set({ suggestions: d.suggestions })).catch(() => {});
        aiService.overview().then((d) => set({ stats: d })).catch(() => {});
        aiService.popularListings(6).then((d) => set({ listings: d.listings ?? [] })).catch(() => set({ listings: [] }));
        aiService.popularCities().then((d) => set({ cities: d })).catch(() => set({ cities: [] }));
        return () => {
            alive = false;
        };
    }, []);
    return state;
}

function Hero({ suggestions, stats, onAsk }) {
    return (
        <section className="grain relative isolate min-h-[92vh] overflow-hidden bg-forest-950">
            <img src="/home2.jpg" alt="" fetchPriority="high" className="absolute inset-0 -z-10 h-full w-full scale-105 object-cover opacity-70" />
            <div className="absolute inset-0 -z-10 bg-gradient-to-b from-forest-950/70 via-forest-950/40 to-forest-950" />
            <div className="absolute -left-40 top-1/3 -z-10 h-[32rem] w-[32rem] rounded-full bg-forest-500/20 blur-3xl" />

            <div className="container-page flex min-h-[92vh] flex-col justify-center pb-12 pt-28">
                <div className="max-w-3xl animate-fade-up">
                    <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/20 backdrop-blur">
                        <span className="rounded-full bg-clay-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">New</span>
                        Meet Nest, your AI stay concierge
                    </span>
                    <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.02] text-white sm:text-6xl lg:text-7xl">
                        Stay somewhere <br className="hidden sm:block" />
                        <span className="italic text-forest-200">that gives back.</span>
                    </h1>
                    <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/75">
                        Describe your trip in your own words. Nest finds stays that fit, then shows you what other platforms don’t: guest-verified Eco Scores, a fair-price check and each stay’s carbon footprint.
                    </p>
                </div>

                <div className="mt-8 max-w-2xl animate-fade-up [animation-delay:120ms]">
                    <AskBar onSubmit={onAsk} dark />
                    <div className="mt-4 flex flex-wrap gap-2">
                        {suggestions.slice(0, 4).map((s) => (
                            <button
                                key={s}
                                onClick={() => onAsk(s)}
                                className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/85 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 hover:text-white"
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                </div>

                <dl className="mt-10 grid max-w-2xl grid-cols-3 gap-3 animate-fade-up [animation-delay:240ms]">
                    {[
                        { label: 'Stays listed', value: stats?.totalListings },
                        { label: 'Cities', value: stats?.uniqueLocations },
                        { label: 'Avg. per night', value: stats?.priceRange ? formatINR(stats.priceRange.average) : undefined },
                    ].map((s) => (
                        <div key={s.label} className="rounded-2xl bg-white/[0.07] px-4 py-3 ring-1 ring-white/10 backdrop-blur">
                            <dt className="text-xs text-white/55">{s.label}</dt>
                            <dd className="mt-1 font-display text-2xl font-semibold text-white">{s.value ?? <span className="inline-block h-6 w-12 animate-pulse rounded bg-white/10" />}</dd>
                        </div>
                    ))}
                </dl>
            </div>
        </section>
    );
}

function EcoRingDemo({ value = 86 }) {
    const r = 34;
    const c = 2 * Math.PI * r;
    return (
        <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90">
            <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" className="stroke-forest-100" />
            <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-forest-600" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} />
        </svg>
    );
}

function Differentiators() {
    return (
        <section className="container-page py-24" aria-labelledby="diff-title">
            <div className="max-w-2xl">
                <span className="eyebrow"><HiSparkles /> Only on Boulevard</span>
                <h2 id="diff-title" className="section-title mt-3">Know a stay before you book it.</h2>
                <p className="mt-4 text-lg text-ink-soft">Most rental sites show photos and a star rating. We show the things that actually help you decide, and they all come from real guest data.</p>
            </div>

            <div className="mt-12 grid gap-5 md:grid-cols-6">
                {/* Concierge */}
                <article className="card relative overflow-hidden p-7 md:col-span-4 md:row-span-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-forest-700"><FiMessageSquare /> AI stay concierge</div>
                    <h3 className="mt-3 font-display text-2xl font-semibold">Ask for a stay like you’d ask a friend.</h3>
                    <p className="mt-2 max-w-md text-ink-soft">Nest understands budgets, bedrooms, cities and vibes, searches every listing and guest review, and explains its picks with citations you can check.</p>
                    <div className="mt-7 space-y-3 rounded-3xl bg-sand-100 p-5">
                        <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-forest-800 px-4 py-2.5 text-sm text-white">Peaceful family home in Delhi under ₹8k</div>
                        <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-white px-4 py-3 text-sm leading-relaxed text-ink shadow-soft">
                            <span className="font-semibold">Vasant Kunj Green Oasis</span> <span className="rounded bg-forest-100 px-1 text-xs font-semibold text-forest-800">[1]</span> fits best: guests call it “peaceful” and it’s ₹7,200/night with 3 bedrooms.
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-medium">
                            {['Parsed: Delhi · ≤ ₹8,000', 'BM25 + review search', '2 ms retrieval'].map((t) => (
                                <span key={t} className="rounded-full bg-white px-2.5 py-1 text-ink-soft ring-1 ring-ink/5">{t}</span>
                            ))}
                        </div>
                    </div>
                    <Link to="/concierge" className="btn-primary mt-6">Try it now <FiArrowRight /></Link>
                </article>

                {/* Eco score */}
                <article className="card flex items-center gap-5 p-7 md:col-span-2">
                    <div className="relative grid place-items-center">
                        <EcoRingDemo />
                        <span className="absolute font-display text-2xl font-semibold text-forest-800">86</span>
                    </div>
                    <div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-forest-700"><FaLeaf /> Eco Score</div>
                        <p className="mt-1.5 text-sm text-ink-soft">Rated by guests on energy, water, waste and carbon. Hosts can’t set it.</p>
                    </div>
                </article>

                {/* Fair price */}
                <article className="card p-7 md:col-span-2">
                    <div className="text-sm font-semibold text-forest-700">Fair Price Index</div>
                    <div className="relative mt-5 h-2.5 rounded-full bg-gradient-to-r from-forest-400 via-amber-300 to-clay-500">
                        <span className="absolute -top-1.5 left-[28%] h-5 w-5 rounded-full border-4 border-white bg-ink shadow" />
                    </div>
                    <div className="mt-2 flex justify-between text-[11px] text-ink-muted"><span>Great value</span><span>Premium</span></div>
                    <p className="mt-3 text-sm text-ink-soft">See how a price compares with similar stays in the same city before you pay.</p>
                </article>

                {/* Footprint */}
                <article className="card p-7 md:col-span-3">
                    <div className="text-sm font-semibold text-forest-700">Stay Footprint</div>
                    <div className="mt-4 space-y-2.5">
                        {[{ label: 'This stay', kg: 11, w: '37%', tone: 'bg-forest-600' }, { label: 'Typical hotel room', kg: 30, w: '100%', tone: 'bg-ink/20' }].map((b) => (
                            <div key={b.label}>
                                <div className="mb-1 flex justify-between text-xs text-ink-soft"><span>{b.label}</span><span className="font-semibold text-ink">{b.kg} kg CO₂e / night</span></div>
                                <div className="h-2 rounded-full bg-sand-100"><div className={`h-2 rounded-full ${b.tone}`} style={{ width: b.w }} /></div>
                            </div>
                        ))}
                    </div>
                    <p className="mt-3 text-xs text-ink-muted">An estimate based on bedroom count and guest-rated energy practices.</p>
                </article>

                {/* Ask reviews */}
                <article className="card p-7 md:col-span-3">
                    <div className="text-sm font-semibold text-forest-700">Ask the reviews</div>
                    <p className="mt-3 rounded-2xl bg-sand-100 px-4 py-2.5 text-sm text-ink">“Is the wifi good enough for calls?”</p>
                    <p className="mt-2 text-sm leading-relaxed text-ink-soft">2 guests mention wifi, with mixed experiences (4.0★): “the WiFi was a bit slow, but everything else was perfect.” <span className="rounded bg-forest-100 px-1 text-xs font-semibold text-forest-800">[1]</span></p>
                </article>
            </div>
        </section>
    );
}

function PopularStays({ listings }) {
    return (
        <section className="container-page py-12" aria-labelledby="popular-title">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <span className="eyebrow">Guest favourites</span>
                    <h2 id="popular-title" className="section-title mt-3">Popular right now</h2>
                </div>
                <Link to="/bookings" className="btn-secondary">View all stays <FiArrowUpRight /></Link>
            </div>
            <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {listings === null
                    ? Array.from({ length: 6 }, (_, i) => <ListingCardSkeleton key={i} />)
                    : listings.map((l, i) => <ListingCard key={l._id} listing={l} index={i} />)}
            </div>
            {listings?.length === 0 && <p className="mt-6 text-ink-muted">Stays are loading slowly. Our server may be waking up. Refresh in a moment.</p>}
        </section>
    );
}

function Cities({ cities }) {
    if (cities && cities.length === 0) return null;
    return (
        <section className="container-page py-20" aria-labelledby="cities-title">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <span className="eyebrow">Where to next</span>
                    <h2 id="cities-title" className="section-title mt-3">Explore by city</h2>
                </div>
                <Link to="/cities" className="btn-ghost">All cities <FiArrowRight /></Link>
            </div>
            <div className="mt-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
                {(cities ?? Array.from({ length: 4 }, () => null)).map((c, i) =>
                    c ? (
                        <Link key={c.name} to={`/bookings?location=${encodeURIComponent(c.searchTerm)}`} className="group relative aspect-[3/4] overflow-hidden rounded-3xl">
                            <img src={c.img} alt={`Stays in ${c.name}`} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                            <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-forest-950/10 to-transparent" />
                            <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                                <p className="text-xs text-white/70">{c.state}</p>
                                <h3 className="font-display text-2xl font-semibold">{c.name}</h3>
                                <p className="mt-1 text-sm text-white/80">{c.count} stay{c.count === 1 ? '' : 's'}</p>
                            </div>
                        </Link>
                    ) : (
                        <div key={i} className="skeleton aspect-[3/4] rounded-3xl" />
                    ),
                )}
            </div>
        </section>
    );
}

function HowItWorks() {
    const steps = [
        { icon: FiSliders, title: 'Understand', body: 'Your words become exact filters (city, budget, bedrooms, guests) plus soft preferences like “eco” or “best rated”.' },
        { icon: FiSearch, title: 'Retrieve', body: 'A BM25 index over every listing and guest review, with synonym expansion, finds stays that match what you mean.' },
        { icon: FaLeaf, title: 'Rank', body: 'Relevance is blended with guest rating, Eco Score and value. No match? Filters relax one by one, and we tell you which.' },
        { icon: FiCheckCircle, title: 'Answer', body: 'Claude writes a short recommendation grounded only in those results, with numbered citations. If AI is unavailable, search still works.' },
    ];
    return (
        <section className="bg-forest-950 py-24 text-white" aria-labelledby="how-title">
            <div className="container-page">
                <div className="max-w-2xl">
                    <span className="eyebrow text-forest-300">Under the hood</span>
                    <h2 id="how-title" className="mt-3 font-display text-3xl font-semibold sm:text-4xl lg:text-5xl">How Nest finds your stay</h2>
                    <p className="mt-4 text-lg text-white/65">Retrieval-augmented generation: the AI only answers from real listings and reviews, so it can’t make up a place.</p>
                </div>
                <ol className="mt-14 grid gap-5 md:grid-cols-4">
                    {steps.map(({ icon: Icon, title, body }, i) => (
                        <li key={title} className="relative rounded-3xl bg-white/[0.04] p-6 ring-1 ring-white/10">
                            <span className="absolute right-5 top-5 font-display text-4xl text-white/10">0{i + 1}</span>
                            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-forest-500/20 text-forest-200"><Icon /></span>
                            <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                            <p className="mt-2 text-sm leading-relaxed text-white/60">{body}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}

function Newsletter() {
    const [email, setEmail] = useState('');
    const [status, setStatus] = useState('idle');
    const submit = async (e) => {
        e.preventDefault();
        setStatus('loading');
        try {
            const res = await fetch(`${API_URL}/newsletter/subscribe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            setStatus(res.ok ? 'success' : 'error');
            if (res.ok) setEmail('');
        } catch {
            setStatus('error');
        }
    };
    return (
        <section className="container-page py-24">
            <div className="relative overflow-hidden rounded-4xl bg-gradient-to-br from-clay-500 to-clay-700 px-6 py-14 text-white sm:px-14">
                <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
                <div className="relative grid items-center gap-10 lg:grid-cols-2">
                    <div>
                        <h2 className="font-display text-3xl font-semibold sm:text-4xl">Greener stays, once a month.</h2>
                        <p className="mt-3 max-w-md text-white/80">New eco-certified listings, city guides and fair-price drops. No spam, unsubscribe anytime.</p>
                    </div>
                    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
                        <div className="relative flex-1">
                            <FiMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email address" className="input input-icon rounded-full border-0 py-3.5" />
                        </div>
                        <button className="btn btn-lg bg-forest-950 text-white hover:bg-black" disabled={status === 'loading'}>
                            {status === 'loading' ? 'Subscribing…' : 'Subscribe'}
                        </button>
                    </form>
                </div>
                <p className="relative mt-4 text-sm text-white/85" aria-live="polite">
                    {status === 'success' && 'You’re in. Check your inbox for a welcome note.'}
                    {status === 'error' && 'That didn’t work. You may already be subscribed, or try again shortly.'}
                </p>
            </div>
        </section>
    );
}

function HostCta() {
    return (
        <section className="container-page">
            <div className="grid items-center gap-10 overflow-hidden rounded-4xl bg-forest-100 lg:grid-cols-2">
                <div className="p-8 sm:p-14">
                    <span className="eyebrow">For hosts</span>
                    <h2 className="section-title mt-3">Your sustainability efforts, finally visible.</h2>
                    <p className="mt-4 text-ink-soft">Solar panels, composting, rainwater harvesting: guests rate them and your Eco Score shows it. Guests searching for “green” find you first.</p>
                    <Link to="/createListing" className="btn-primary btn-lg mt-8">List your place <FiArrowRight /></Link>
                </div>
                <img src="/garden.jpg" alt="" loading="lazy" className="h-full max-h-[420px] w-full object-cover" />
            </div>
        </section>
    );
}

const HomePage = () => {
    const navigate = useNavigate();
    const { suggestions, stats, listings, cities } = useHomeData();
    const onAsk = (q) => navigate(`/concierge?q=${encodeURIComponent(q)}`);

    return (
        <main>
            <Seo
                jsonLd={{
                    '@context': 'https://schema.org',
                    '@type': 'WebSite',
                    name: 'Boulevard',
                    url: SITE_URL,
                    potentialAction: {
                        '@type': 'SearchAction',
                        target: `${SITE_URL}/concierge?q={search_term_string}`,
                        'query-input': 'required name=search_term_string',
                    },
                }}
            />
            <Hero suggestions={suggestions} stats={stats} onAsk={onAsk} />
            <Differentiators />
            <PopularStays listings={listings} />
            <Cities cities={cities} />
            <HowItWorks />
            <div className="pt-24" />
            <HostCta />
            <Newsletter />
        </main>
    );
};

export default HomePage;
