import React from 'react';
import { Link } from 'react-router-dom';
import { FaInstagram, FaLinkedinIn, FaXTwitter, FaGithub } from 'react-icons/fa6';
import { HiSparkles } from 'react-icons/hi2';
import Logo from './Logo';

const columns = [
    {
        title: 'Explore',
        links: [
            { to: '/concierge', label: 'Ask Nest AI' },
            { to: '/bookings', label: 'All stays' },
            { to: '/cities', label: 'Cities' },
            { to: '/listing', label: 'Listings' },
        ],
    },
    {
        title: 'Hosting',
        links: [
            { to: '/createListing', label: 'List your place' },
            { to: '/owner-bookings', label: 'Manage properties' },
            { to: '/my-bookings', label: 'My trips' },
        ],
    },
    {
        title: 'Company',
        links: [
            { to: '/contact', label: 'Contact' },
            { to: '/contact', label: 'Help centre' },
        ],
    },
];

const Footer = () => (
    <footer className="relative mt-24 overflow-hidden bg-forest-950 text-white">
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-forest-700/30 blur-3xl" />
        <div className="container-page relative py-14">
            <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
                <div className="space-y-5">
                    <Logo light />
                    <p className="max-w-xs text-sm leading-relaxed text-white/60">
                        Stays that are kind to the places you visit. Every listing shows its guest-verified Eco Score, a fair-price check and its estimated footprint.
                    </p>
                    <Link to="/concierge" className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/15">
                        <HiSparkles className="text-clay-300" /> Try the AI concierge
                    </Link>
                </div>
                {columns.map((col) => (
                    <div key={col.title}>
                        <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-white/40">{col.title}</h3>
                        <ul className="space-y-2.5 text-sm">
                            {col.links.map((l) => (
                                <li key={l.label}>
                                    <Link to={l.to} className="text-white/70 transition hover:text-white">{l.label}</Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>

            <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/45 md:flex-row">
                <p>© {new Date().getFullYear()} Boulevard. Made for slower, greener travel.</p>
                <div className="flex items-center gap-4">
                    {[FaInstagram, FaXTwitter, FaLinkedinIn, FaGithub].map((Icon, i) => (
                        <span key={i} className="grid h-8 w-8 place-items-center rounded-full bg-white/5 text-white/60">
                            <Icon size={14} />
                        </span>
                    ))}
                </div>
            </div>
        </div>
    </footer>
);

export default Footer;
