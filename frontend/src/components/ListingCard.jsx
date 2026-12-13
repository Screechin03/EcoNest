import { Link } from 'react-router-dom';
import { FiStar, FiMapPin } from 'react-icons/fi';
import { FaLeaf } from 'react-icons/fa';
import { formatINR } from '../services/aiService';

export function EcoBadge({ score, className = '' }) {
    if (score === null || score === undefined) return null;
    const tone = score >= 80 ? 'bg-forest-700 text-white' : score >= 60 ? 'bg-forest-100 text-forest-800' : 'bg-sand-200 text-ink-soft';
    return (
        <span className={`badge ${tone} ${className}`} title="Guest-verified Eco Score">
            <FaLeaf size={10} /> {score}
        </span>
    );
}

export default function ListingCard({ listing, matchScore, reasons, snippet, index, onNavigateState }) {
    const img = listing.images?.[0] || '/listing1.png';
    return (
        <Link
            to={`/listing/${listing._id}`}
            state={onNavigateState}
            className="group block animate-fade-up"
            style={index !== undefined ? { animationDelay: `${index * 60}ms` } : undefined}
        >
            <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-sand-100">
                <img
                    src={img}
                    alt={listing.title}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />
                <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3">
                    {matchScore !== undefined ? (
                        <span className="badge bg-white/95 text-forest-800 shadow-soft">{matchScore}% match</span>
                    ) : <span />}
                    <EcoBadge score={listing.ecoScore} className="shadow-soft" />
                </div>
                {index !== undefined && matchScore !== undefined && (
                    <span className="absolute bottom-3 left-3 grid h-7 w-7 place-items-center rounded-full bg-forest-950/80 text-xs font-bold text-white backdrop-blur">
                        {index + 1}
                    </span>
                )}
            </div>
            <div className="px-1 pt-3.5">
                <div className="flex items-start justify-between gap-3">
                    <h3 className="line-clamp-1 font-semibold text-ink group-hover:text-forest-700">{listing.title}</h3>
                    {listing.rating ? (
                        <span className="flex shrink-0 items-center gap-1 text-sm text-ink">
                            <FiStar className="fill-current text-clay-500" size={13} /> {listing.rating}
                            <span className="text-ink-muted">({listing.reviewCount})</span>
                        </span>
                    ) : null}
                </div>
                <p className="mt-0.5 flex items-center gap-1 text-sm text-ink-muted">
                    <FiMapPin size={12} /> {listing.city}
                    {listing.state && listing.state !== listing.city ? `, ${listing.state}` : ''} · {listing.beds} bed{listing.beds === 1 ? '' : 's'}
                </p>
                <p className="mt-1.5 text-sm">
                    <span className="font-semibold text-ink">{formatINR(listing.price)}</span>
                    <span className="text-ink-muted"> / night</span>
                </p>
                {reasons?.length > 0 && (
                    <ul className="mt-3 flex flex-wrap gap-1.5">
                        {reasons.slice(0, 3).map((r) => (
                            <li key={r} className="rounded-full bg-forest-50 px-2.5 py-1 text-[11px] font-medium text-forest-800">{r}</li>
                        ))}
                    </ul>
                )}
                {snippet && <p className="mt-3 line-clamp-2 border-l-2 border-clay-300 pl-3 text-xs italic text-ink-soft">“{snippet}”</p>}
            </div>
        </Link>
    );
}

export function ListingCardSkeleton() {
    return (
        <div>
            <div className="skeleton aspect-[4/3] rounded-3xl" />
            <div className="skeleton mt-4 h-4 w-3/4" />
            <div className="skeleton mt-2 h-3 w-1/2" />
            <div className="skeleton mt-2 h-3 w-1/3" />
        </div>
    );
}
