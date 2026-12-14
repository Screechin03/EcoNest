import { Link } from 'react-router-dom';
import Logo from './Logo';

const columns = [
    {
        title: 'Stay',
        links: [
            { to: '/bookings', label: 'All stays' },
            { to: '/cities', label: 'Cities' },
            { to: '/concierge', label: 'Plan a trip', ai: true },
            { to: '/radar', label: 'Waitlist' },
        ],
    },
    {
        title: 'Host',
        links: [
            { to: '/createListing', label: 'List your home' },
            { to: '/owner-bookings', label: 'Hosting' },
            { to: '/listing', label: 'Edit listings' },
        ],
    },
    {
        title: 'Help',
        links: [
            { to: '/my-bookings', label: 'Trips' },
            { to: '/contact#faq', label: 'Common questions' },
            { to: '/contact', label: 'Contact us' },
        ],
    },
];

export default function Footer() {
    return (
        <footer className="mt-24 bg-forest-950 text-white">
            <div className="container-page py-14">
                <div className="grid gap-10 sm:grid-cols-3 md:grid-cols-[1.4fr_repeat(3,1fr)]">
                    <div className="space-y-4 sm:col-span-3 md:col-span-1">
                        <Logo light />
                        <p className="max-w-xs text-sm leading-relaxed text-white/60">
                            Homes ranked by how reliably they deliver what they promise, scored from what guests say after real stays.
                        </p>
                    </div>
                    {columns.map((col) => (
                        <nav key={col.title} aria-label={col.title}>
                            <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/40">{col.title}</h3>
                            <ul className="space-y-2.5 text-sm">
                                {col.links.map((l) => (
                                    <li key={l.label}>
                                        <Link to={l.to} className="inline-flex items-center gap-2 text-white/70 transition hover:text-white">
                                            {l.label}
                                            {l.ai && <span className="rounded border border-clay-300/50 px-1 text-[9px] font-semibold leading-[14px] tracking-wide text-clay-200">AI</span>}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    ))}
                </div>

                <div className="mt-12 border-t border-white/10 pt-6 text-xs text-white/45">
                    <p>© {new Date().getFullYear()} Boulevard. Made for slower, greener travel.</p>
                </div>
            </div>
        </footer>
    );
}
