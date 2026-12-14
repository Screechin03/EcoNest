import { Link } from 'react-router-dom';
import { FaLeaf } from 'react-icons/fa';
import { formatINR } from '../services/aiService';
import { FidelityBadge } from './FidelityScore';

export function EcoBadge({ score, className = '' }) {
    if (score === null || score === undefined) return null;
    return (
        <span className={`inline-flex items-center gap-1 rounded-md bg-white/95 px-2 py-1 text-[11px] font-semibold text-forest-800 ${className}`} title="Guest-rated Eco Score">
            <FaLeaf size={9} /> {score}
        </span>
    );
}

/**
 * A stay in a grid. The Fidelity ring sits on the photo; price reads last,
 * and as a trip total when dates are known.
 */
export default function ListingCard({ listing, matchScore, reasons, snippet, index, onNavigateState, nights, onHover, active }) {
    const img = listing.images?.[0] || '/listing1.png';
    const alt = listing.images?.[1];
    const area = [listing.area, listing.city].filter(Boolean).join(', ') || listing.city;
    const co = listing.coLiving?.enabled && listing.beds > 1;
    return (
        <Link
            to={`/listing/${listing._id}`}
            state={onNavigateState}
            onMouseEnter={() => onHover?.(listing._id)}
            onMouseLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(listing._id)}
            className="group block animate-fade-up rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-forest-700 focus-visible:ring-offset-4"
            style={index !== undefined ? { animationDelay: `${Math.min(index, 8) * 45}ms` } : undefined}
        >
            <div className={`relative aspect-[4/3] overflow-hidden rounded-lg bg-sand-100 transition ${active ? 'ring-2 ring-ink ring-offset-2 ring-offset-sand-50' : ''}`}>
                <img src={img} alt={listing.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
                {alt && <img src={alt} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-0 transition duration-500 group-hover:opacity-100" />}
                <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3">
                    <FidelityBadge fidelity={listing.fidelity} size={42} className="shadow-[0_2px_8px_rgba(0,0,0,0.18)]" />
                    <div className="flex flex-col items-end gap-1.5">
                        {matchScore !== undefined && <span className="rounded-md bg-ink/85 px-2 py-1 text-[11px] font-semibold text-white">{matchScore}% match</span>}
                        <EcoBadge score={listing.ecoScore} />
                    </div>
                </div>
                {listing.isBooked && (
                    <span className="absolute inset-x-3 bottom-3 rounded-md bg-white/95 px-3 py-2 text-[13px] text-ink">
                        Taken on your dates · <span className="font-medium text-clay-700">join the waitlist</span>
                    </span>
                )}
            </div>
            <div className="pt-3">
                <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[13px] uppercase tracking-[0.08em] text-ink-muted">{area}</p>
                    {listing.rating ? <span className="shrink-0 text-[13px] text-ink-soft num">★ {listing.rating} <span className="text-ink-muted">({listing.reviewCount})</span></span> : null}
                </div>
                <h3 className="mt-1 line-clamp-1 font-display text-[1.15rem] font-medium leading-snug text-ink">{listing.title}</h3>
                <p className="mt-0.5 text-sm text-ink-muted">
                    {listing.beds || 1} bedroom{(listing.beds || 1) === 1 ? '' : 's'}{listing.baths ? ` · ${listing.baths} bath${listing.baths === 1 ? '' : 's'}` : ''}
                    {co && <span className="text-forest-700"> · rooms from {formatINR(Math.round(listing.price / listing.beds))}</span>}
                </p>
                <p className="mt-2 text-[15px]">
                    {nights > 0 ? (
                        <><span className="font-semibold text-ink num">{formatINR(listing.price * nights)}</span><span className="text-ink-muted"> for {nights} night{nights > 1 ? 's' : ''}</span></>
                    ) : (
                        <><span className="font-semibold text-ink num">{formatINR(listing.price)}</span><span className="text-ink-muted"> night</span></>
                    )}
                    {listing.newToBoulevard && <span className="ml-2 text-[12px] font-medium uppercase tracking-wider text-clay-700">New</span>}
                </p>
                {reasons?.length > 0 && <p className="mt-2 line-clamp-2 text-[13px] text-ink-soft">{reasons.slice(0, 2).join(' · ')}</p>}
                {snippet && <p className="mt-2 line-clamp-2 border-l-2 border-ink/15 pl-3 font-display text-[14px] italic text-ink-soft">“{snippet}”</p>}
            </div>
        </Link>
    );
}

export function ListingCardSkeleton() {
    return (
        <div>
            <div className="skeleton aspect-[4/3] rounded-lg" />
            <div className="skeleton mt-3 h-3 w-1/3" />
            <div className="skeleton mt-2 h-5 w-3/4" />
            <div className="skeleton mt-2 h-3 w-1/2" />
        </div>
    );
}
