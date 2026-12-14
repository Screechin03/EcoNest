import React, { useState, useEffect, useRef } from 'react';
import { useLocation, Link, NavLink, useNavigate } from 'react-router-dom';
import { FiMenu, FiX, FiSearch, FiChevronDown } from 'react-icons/fi';
import Logo from './components/Logo';
import { isAuthenticated } from './utils/AuthUtils';

/** Small superscript marking a feature that is answered by an AI model. */
function AiMark({ light = false }) {
    return (
        <span
            aria-label="(AI)"
            className={`pointer-events-none absolute -right-[22px] -top-[7px] rounded-[4px] border px-[4px] text-[9px] font-semibold leading-[14px] tracking-[0.06em] ${light ? 'border-white/60 text-white' : 'border-clay-500/50 bg-clay-50 text-clay-700'}`}
        >
            AI
        </span>
    );
}

const NAV = [
    { to: '/bookings', label: 'Stays' },
    { to: '/cities', label: 'Cities' },
    { to: '/concierge', label: 'Plan a trip', ai: true },
    { to: '/createListing', label: 'Host your home' },
];

const ACCOUNT = [
    { to: '/my-bookings', label: 'Trips' },
    { to: '/radar', label: 'Waitlist' },
    { to: '/owner-bookings', label: 'Hosting' },
    { to: '/createListing', label: 'List a new place' },
];

function readUser() {
    try {
        return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
        return null;
    }
}

const Navbar = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [menuOpen, setMenuOpen] = useState(false);
    const [userMenu, setUserMenu] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const [search, setSearch] = useState('');
    const [user, setUser] = useState(readUser);
    const userMenuRef = useRef(null);

    const loggedIn = isAuthenticated();
    const initial = (user?.name || user?.email || '?').trim()[0]?.toUpperCase();
    // The home hero is a photograph; the bar sits on it transparently until the user scrolls.
    const overHero = location.pathname === '/' && !scrolled;

    useEffect(() => {
        setUser(readUser());
        setMenuOpen(false);
        setUserMenu(false);
    }, [location.pathname]);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 24);
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        const onClick = (e) => {
            if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenu(false);
        };
        const onKey = (e) => e.key === 'Escape' && (setMenuOpen(false), setUserMenu(false));
        document.addEventListener('mousedown', onClick);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onClick);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

    useEffect(() => {
        document.body.style.overflow = menuOpen ? 'hidden' : '';
        return () => (document.body.style.overflow = '');
    }, [menuOpen]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
        navigate('/');
    };

    const handleSearch = (e) => {
        e.preventDefault();
        const q = search.trim();
        if (q) {
            navigate(`/concierge?q=${encodeURIComponent(q)}`);
            setSearch('');
            setMenuOpen(false);
        }
    };

    const tone = overHero ? 'text-white/80 hover:text-white' : 'text-ink-soft hover:text-ink';
    const navLink = ({ isActive }) =>
        `relative py-1 text-[14px] font-medium transition-colors focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:underline focus-visible:underline-offset-8 ${isActive ? (overHero ? 'text-white' : 'text-ink') : tone} ${isActive ? 'after:absolute after:inset-x-0 after:-bottom-[23px] after:h-[2px] ' + (overHero ? 'after:bg-white' : 'after:bg-ink') : ''}`;

    return (
        <>
            <header className={`fixed inset-x-0 top-0 z-[1000] transition-colors duration-200 ${overHero ? 'bg-transparent' : 'border-b border-ink/10 bg-sand-50/95 backdrop-blur'}`}>
                <nav className="container-page flex h-16 items-center gap-8" aria-label="Main">
                    <Logo light={overHero} />

                    <div className="hidden items-center gap-7 lg:flex">
                        {NAV.map((item) => (
                            <NavLink key={item.to} to={item.to} end className={(st) => `${navLink(st)}${item.ai ? ' mr-4' : ''}`}>
                                {item.label}
                                {item.ai && <AiMark light={overHero} />}
                            </NavLink>
                        ))}
                    </div>

                    <div className="ml-auto flex items-center gap-5">
                        <form onSubmit={handleSearch} className="relative hidden xl:block" role="search">
                            <FiSearch className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${overHero ? 'text-white/70' : 'text-ink-muted'}`} size={15} />
                            <input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search a city, or describe a stay"
                                aria-label="Search stays"
                                className={`w-72 rounded-lg py-2 pl-9 pr-3 text-sm outline-none transition ${overHero
                                    ? 'border border-white/30 bg-white/10 text-white placeholder:text-white/60 focus:border-white/60'
                                    : 'border border-ink/15 bg-white text-ink placeholder:text-ink-muted focus:border-forest-700'
                                    }`}
                            />
                        </form>

                        {loggedIn ? (
                            <div className="relative hidden md:block" ref={userMenuRef}>
                                <button
                                    onClick={() => setUserMenu((v) => !v)}
                                    aria-haspopup="menu"
                                    aria-expanded={userMenu}
                                    className={`flex items-center gap-2 text-sm font-medium ${overHero ? 'text-white' : 'text-ink'}`}
                                >
                                    <span className={`grid h-8 w-8 place-items-center rounded-full text-[13px] font-semibold ${overHero ? 'bg-white/15 text-white ring-1 ring-white/30' : 'bg-forest-900 text-white'}`}>
                                        {initial}
                                    </span>
                                    <FiChevronDown size={14} className={`transition-transform ${userMenu ? 'rotate-180' : ''}`} />
                                </button>
                                {userMenu && (
                                    <div role="menu" className="absolute right-0 mt-3 w-56 rounded-lg border border-ink/10 bg-white py-1.5 shadow-lift">
                                        <div className="px-4 py-2.5">
                                            <p className="truncate text-sm font-medium text-ink">{user?.name}</p>
                                            <p className="truncate text-xs text-ink-muted">{user?.email}</p>
                                        </div>
                                        <div className="my-1 border-t border-ink/10" />
                                        {ACCOUNT.map(({ to, label }) => (
                                            <Link key={label} to={to} role="menuitem" className="block px-4 py-2 text-sm text-ink-soft hover:bg-sand-50 hover:text-ink">
                                                {label}
                                            </Link>
                                        ))}
                                        <div className="my-1 border-t border-ink/10" />
                                        <button onClick={handleLogout} role="menuitem" className="block w-full px-4 py-2 text-left text-sm text-ink-soft hover:bg-sand-50 hover:text-ink">
                                            Sign out
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="hidden items-center gap-5 md:flex">
                                <Link to="/login" className={`text-sm font-medium ${tone}`}>Sign in</Link>
                                <Link to="/register" className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${overHero ? 'bg-white text-ink hover:bg-white/90' : 'bg-forest-900 text-white hover:bg-forest-950'}`}>
                                    Sign up
                                </Link>
                            </div>
                        )}

                        <button
                            onClick={() => setMenuOpen(true)}
                            className={`-mr-2 grid h-10 w-10 place-items-center lg:hidden ${overHero ? 'text-white' : 'text-ink'}`}
                            aria-label="Open menu"
                        >
                            <FiMenu size={20} />
                        </button>
                    </div>
                </nav>
            </header>

            {/* Mobile drawer */}
            <div className={`fixed inset-0 z-[1001] lg:hidden ${menuOpen ? '' : 'pointer-events-none'}`} aria-hidden={!menuOpen}>
                <div onClick={() => setMenuOpen(false)} className={`absolute inset-0 bg-ink/30 transition-opacity duration-200 ${menuOpen ? 'opacity-100' : 'opacity-0'}`} />
                <aside
                    className={`absolute right-0 top-0 flex h-full w-[86%] max-w-sm flex-col bg-sand-50 transition-transform duration-200 ease-out ${menuOpen ? 'translate-x-0' : 'translate-x-full'}`}
                    aria-label="Mobile menu"
                >
                    <div className="flex h-16 items-center justify-between border-b border-ink/10 px-5">
                        <Logo />
                        <button onClick={() => setMenuOpen(false)} className="-mr-2 grid h-10 w-10 place-items-center" aria-label="Close menu">
                            <FiX size={20} />
                        </button>
                    </div>

                    <form onSubmit={handleSearch} className="px-5 pt-5" role="search">
                        <div className="relative">
                            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" size={15} />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a city, or describe a stay" className="input input-icon" aria-label="Search stays" />
                        </div>
                    </form>

                    <div className="flex-1 overflow-y-auto px-5 py-4">
                        {[{ to: '/', label: 'Home' }, ...NAV, { to: '/listing', label: 'All listings' }, { to: '/contact', label: 'Contact' }].map(({ to, label, ai }) => (
                            <NavLink key={to + label} to={to} end className={({ isActive }) => `relative block border-b border-ink/5 py-3.5 text-[17px] ${isActive ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
                                <span className="relative">{label}{ai && <AiMark />}</span>
                            </NavLink>
                        ))}
                        {loggedIn && (
                            <>
                                <p className="kicker mt-6">Your account</p>
                                {ACCOUNT.slice(0, 3).map(({ to, label }) => (
                                    <NavLink key={to} to={to} className={({ isActive }) => `block border-b border-ink/5 py-3.5 text-[17px] ${isActive ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
                                        {label}
                                    </NavLink>
                                ))}
                            </>
                        )}
                    </div>

                    <div className="border-t border-ink/10 p-5">
                        {loggedIn ? (
                            <div className="flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{user?.name}</p>
                                    <p className="truncate text-xs text-ink-muted">{user?.email}</p>
                                </div>
                                <button onClick={handleLogout} className="btn-secondary">Sign out</button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-3">
                                <Link to="/login" className="btn-secondary">Sign in</Link>
                                <Link to="/register" className="btn-primary">Sign up</Link>
                            </div>
                        )}
                    </div>
                </aside>
            </div>
        </>
    );
};

export default Navbar;
