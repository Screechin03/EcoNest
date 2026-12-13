import { Link } from 'react-router-dom';

export function LogoMark({ className = 'h-9 w-9' }) {
    return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
            <rect width="40" height="40" rx="12" className="fill-forest-800" />
            <path d="M12 27c0-8 6-14 16-15-1 10-7 16-15 16" className="fill-forest-300" />
            <path d="M12.5 27.5 22 18" stroke="#0D2119" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="28.5" cy="28" r="2.5" className="fill-clay-400" />
        </svg>
    );
}

export default function Logo({ light = false, className = '' }) {
    return (
        <Link to="/" className={`group flex items-center gap-2.5 ${className}`} aria-label="Boulevard home">
            <LogoMark className="h-9 w-9 transition-transform duration-300 group-hover:-rotate-6" />
            <span className={`font-display text-[1.35rem] font-semibold tracking-tight ${light ? 'text-white' : 'text-ink'}`}>
                Boulevard
            </span>
        </Link>
    );
}
