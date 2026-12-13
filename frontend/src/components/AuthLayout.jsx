import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCheck, FiPause, FiPlay, FiStar } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import Logo from './Logo';
import { API_URL } from '../config';

const SLIDE_MS = 4500;
let dailyCache = null; // one fetch per page load, shared by sign-in and sign-up

/**
 * Crossfading photo carousel. Starts with the page's own image (instant, no
 * layout shift) and adds the day's set from /api/media/auth-images: real
 * Boulevard stays, or Unsplash photos when the server has a key. Advances every
 * 4.5 s; a pause button lets anyone stop it, and with reduced motion the photos
 * swap without the zoom.
 */
function useDailyImages(fallback) {
    const [slides, setSlides] = useState([{ url: fallback, alt: '' }]);
    useEffect(() => {
        let live = true;
        dailyCache ??= fetch(`${API_URL}/media/auth-images`).then((r) => (r.ok ? r.json() : { images: [] })).catch(() => ({ images: [] }));
        dailyCache.then(({ images = [] }) => {
            if (live && images.length) setSlides([{ url: fallback, alt: '' }, ...images.filter((i) => i.url !== fallback)]);
        });
        return () => { live = false; };
    }, [fallback]);
    return slides;
}

function Carousel({ image }) {
    const slides = useDailyImages(image);
    const [i, setI] = useState(0);
    const [paused, setPaused] = useState(false);

    useEffect(() => {
        if (paused || slides.length < 2) return undefined;
        const t = setTimeout(() => setI((n) => (n + 1) % slides.length), SLIDE_MS);
        return () => clearTimeout(t);
    }, [i, paused, slides.length]);

    // Warm the next image so the crossfade never shows a half-loaded photo
    useEffect(() => {
        const next = slides[(i + 1) % slides.length];
        if (next) { const img = new Image(); img.src = next.url; }
    }, [i, slides]);

    const current = slides[i] || slides[0];
    return (
        <div className="absolute inset-0">
            {slides.map((s, idx) => (
                <img
                    key={s.url}
                    src={idx === 0 || Math.abs(idx - i) <= 1 || idx === (i + 1) % slides.length ? s.url : undefined}
                    alt={idx === i ? s.alt : ''}
                    aria-hidden={idx !== i}
                    className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-[1200ms] ease-out motion-reduce:scale-100 motion-reduce:duration-500 ${idx === i ? 'scale-100 opacity-100' : 'scale-105 opacity-0'}`}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/55 to-forest-950/20" />

            {slides.length > 1 && (
                <div className="absolute right-8 top-28 z-10 flex max-w-xs flex-col items-end gap-3">
                    {current.caption && (
                        <div key={current.url} className="animate-fade-up rounded-2xl bg-black/30 px-4 py-3 text-right text-white ring-1 ring-white/15 backdrop-blur-md">
                            <p className="text-[11px] uppercase tracking-widest text-white/60">{current.href ? 'Featured today' : 'Today’s view'}</p>
                            {current.href ? (
                                <Link to={current.href} className="mt-0.5 block font-medium hover:underline">{current.caption}</Link>
                            ) : (
                                <p className="mt-0.5 font-medium">{current.caption}</p>
                            )}
                            {(current.sub || current.rating) && (
                                <p className="mt-0.5 flex items-center justify-end gap-2 text-xs text-white/70">
                                    {current.sub}
                                    {current.rating && <span className="inline-flex items-center gap-1"><FiStar size={11} /> {current.rating}</span>}
                                </p>
                            )}
                            {current.credit && (
                                <p className="mt-1 text-[11px] text-white/60">
                                    Photo by <a className="underline" href={current.credit.href} target="_blank" rel="noreferrer">{current.credit.name}</a> on{' '}
                                    <a className="underline" href={current.credit.sourceHref} target="_blank" rel="noreferrer">{current.credit.source}</a>
                                </p>
                            )}
                        </div>
                    )}
                    <div className="flex items-center gap-3">
                        <div className="flex gap-1.5" role="tablist" aria-label="Choose photo">
                            {slides.map((s, idx) => (
                                <button
                                    key={s.url}
                                    type="button"
                                    role="tab"
                                    aria-selected={idx === i}
                                    aria-label={`Photo ${idx + 1} of ${slides.length}`}
                                    onClick={() => setI(idx)}
                                    className={`relative h-1.5 overflow-hidden rounded-full transition-all ${idx === i ? 'w-8 bg-white/35' : 'w-1.5 bg-white/45 hover:bg-white/70'}`}
                                >
                                    {idx === i && (
                                        <span
                                            key={`${i}-${paused}`}
                                            className="absolute inset-y-0 left-0 rounded-full bg-white"
                                            style={paused ? { width: '100%' } : { animation: `carousel-progress ${SLIDE_MS}ms linear forwards` }}
                                        />
                                    )}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => setPaused((p) => !p)}
                            aria-label={paused ? 'Play slideshow' : 'Pause slideshow'}
                            className="grid h-7 w-7 place-items-center rounded-full bg-black/25 text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/40"
                        >
                            {paused ? <FiPlay size={12} /> : <FiPause size={12} />}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

const perks = [
    'Ask our AI concierge for stays in plain words',
    'Guest-verified Eco Score on every listing',
    'Fair-price check before you book',
];

/** Split-screen layout shared by sign-in and sign-up. */
export default function AuthLayout({ image, eyebrow, title, subtitle, quote, children }) {
    return (
        <div className="min-h-screen bg-sand-50 pt-[72px] lg:pt-0">
            <div className="grid min-h-screen lg:grid-cols-2">
                {/* Visual panel */}
                <aside className="grain relative hidden overflow-hidden lg:sticky lg:top-0 lg:block lg:h-screen">
                    <Carousel image={image} />
                    <div className="pointer-events-none relative flex h-full flex-col justify-between p-12 text-white [&_a]:pointer-events-auto">
                        <div className="pt-16">
                            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium ring-1 ring-white/20 backdrop-blur">
                                <HiSparkles className="text-clay-300" /> {eyebrow}
                            </span>
                        </div>
                        <div className="max-w-md space-y-8">
                            <ul className="space-y-3">
                                {perks.map((p) => (
                                    <li key={p} className="flex items-center gap-3 text-sm text-white/85">
                                        <span className="grid h-6 w-6 place-items-center rounded-full bg-forest-400/25 text-forest-200 ring-1 ring-forest-300/30">
                                            <FiCheck size={14} />
                                        </span>
                                        {p}
                                    </li>
                                ))}
                            </ul>
                            {quote && (
                                <figure className="rounded-3xl bg-white/10 p-6 ring-1 ring-white/15 backdrop-blur-md">
                                    <blockquote className="font-display text-xl leading-snug">“{quote.text}”</blockquote>
                                    <figcaption className="mt-4 text-sm text-white/65">{quote.by}</figcaption>
                                </figure>
                            )}
                        </div>
                    </div>
                </aside>

                {/* Form panel */}
                <section className="flex items-center justify-center px-5 py-12 sm:px-10 lg:pt-28">
                    <div className="w-full max-w-md animate-fade-up">
                        <div className="mb-8 lg:hidden">
                            <Logo />
                        </div>
                        <h1 className="font-display text-4xl font-semibold leading-tight text-ink">{title}</h1>
                        {subtitle && <p className="mt-3 text-ink-soft">{subtitle}</p>}
                        <div className="mt-8">{children}</div>
                    </div>
                </section>
            </div>
        </div>
    );
}
