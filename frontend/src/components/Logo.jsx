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
        <Link to="/" className={`flex items-baseline gap-1 ${className}`} aria-label="Boulevard home">
            <span className={`font-display text-[1.45rem] font-medium tracking-[-0.02em] ${light ? 'text-white' : 'text-ink'}`}>Boulevard</span>
            <span className={`h-1.5 w-1.5 rounded-full ${light ? 'bg-white/80' : 'bg-clay-500'}`} aria-hidden="true" />
        </Link>
    );
}
