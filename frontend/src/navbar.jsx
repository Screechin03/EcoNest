import React, { useState, useEffect, useRef } from 'react';
import { useLocation, Link, NavLink, useNavigate } from 'react-router-dom';
import { FiMenu, FiX, FiSearch, FiPlus, FiLogOut, FiCalendar, FiHome, FiChevronDown, FiMessageCircle, FiMapPin, FiBell } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import Logo from './components/Logo';
import { isAuthenticated } from './utils/AuthUtils';

const NAV = [
    { to: '/bookings', label: 'Explore stays' },
    { to: '/cities', label: 'Cities' },
    { to: '/listing', label: 'Listings' },
    { to: '/contact', label: 'Contact' },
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
    const firstName = (user?.name || '').split(' ')[0];
    const initials = (user?.name || user?.email || '?').split(/[\s@]/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join('');
    // The home hero is dark imagery; render the bar transparent over it until the user scrolls.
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

    const linkBase = 'rounded-full px-3.5 py-2 text-sm font-medium transition-colors';
    const linkTone = overHero ? 'text-white/85 hover:text-white hover:bg-white/10' : 'text-ink-soft hover:text-ink hover:bg-ink/5';
    const activeTone = overHero ? 'text-white bg-white/15' : 'text-ink bg-ink/5';

    return (
        <>
            <header
                className={`fixed inset-x-0 top-0 z-[1000] transition-all duration-300 ${overHero ? 'bg-transparent' : 'glass border-x-0 border-t-0 border-b-ink/5 shadow-[0_1px_0_rgba(0,0,0,0.02)]'
                    }`}
            >
                <nav className="container-page flex h-[72px] items-center gap-4" aria-label="Main">
                    <Logo light={overHero} />

                    <div className="ml-6 hidden items-center gap-1 lg:flex">
                        {NAV.map((item) => (
                            <NavLink key={item.to} to={item.to} end className={({ isActive }) => `${linkBase} ${isActive ? activeTone : linkTone}`}>
                                {item.label}
                            </NavLink>
                        ))}
                    </div>

                    <div className="ml-auto flex items-center gap-2">
                        <form onSubmit={handleSearch} className="relative hidden xl:block" role="search">
                            <FiSearch className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${overHero ? 'text-white/70' : 'text-ink-muted'}`} />
                            <input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Ask: quiet stay in Goa under ₹4k"
                                aria-label="Ask the stay concierge"
                                className={`w-72 rounded-full py-2 pl-10 pr-4 text-sm outline-none transition focus:w-80 ${overHero
                                    ? 'border border-white/25 bg-white/10 text-white placeholder:text-white/60 focus:bg-white/20'
                                    : 'border border-ink/10 bg-white text-ink placeholder:text-ink-muted focus:border-forest-400 focus:ring-4 focus:ring-forest-500/10'
                                    }`}
                            />
                        </form>

                        <Link
                            to="/concierge"
                            className={`hidden items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition md:inline-flex ${overHero ? 'bg-white text-forest-900 hover:bg-forest-50' : 'bg-forest-800 text-white hover:bg-forest-900'
                                }`}
                        >
                            <HiSparkles className="text-clay-400" /> Ask Nest AI
                        </Link>

                        {loggedIn ? (
                            <div className="relative hidden md:block" ref={userMenuRef}>
                                <button
                                    onClick={() => setUserMenu((v) => !v)}
                                    aria-haspopup="menu"
                                    aria-expanded={userMenu}
                                    className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 transition ${overHero ? 'border-white/25 text-white hover:bg-white/10' : 'border-ink/10 bg-white text-ink hover:shadow-soft'
                                        }`}
                                >
                                    <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-forest-500 to-forest-800 text-xs font-bold text-white">
                                        {initials}
                                    </span>
                                    <span className="text-sm font-medium">{firstName || 'Account'}</span>
                                    <FiChevronDown className={`transition-transform ${userMenu ? 'rotate-180' : ''}`} />
                                </button>
                                {userMenu && (
                                    <div role="menu" className="card absolute right-0 mt-2 w-60 overflow-hidden p-1.5 animate-fade-up">
                                        <div className="px-3 py-2.5">
                                            <p className="text-sm font-semibold text-ink">{user?.name}</p>
                                            <p className="truncate text-xs text-ink-muted">{user?.email}</p>
                                        </div>
                                        <div className="my-1 h-px bg-ink/5" />
                                        {[
                                            { to: '/my-bookings', icon: FiCalendar, label: 'My trips' },
                                            { to: '/radar', icon: FiBell, label: 'Stay Radar' },
                                            { to: '/owner-bookings', icon: FiHome, label: 'Manage properties' },
                                            { to: '/createListing', icon: FiPlus, label: 'List your place' },
                                        ].map(({ to, icon: Icon, label }) => (
                                            <Link key={to} to={to} role="menuitem" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-soft hover:bg-sand-100 hover:text-ink">
                                                <Icon /> {label}
                                            </Link>
                                        ))}
                                        <div className="my-1 h-px bg-ink/5" />
                                        <button onClick={handleLogout} role="menuitem" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-red-600 hover:bg-red-50">
                                            <FiLogOut /> Sign out
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="hidden items-center gap-1 md:flex">
                                <Link to="/login" className={`${linkBase} ${linkTone}`}>Sign in</Link>
                                <Link
                                    to="/register"
                                    className={`rounded-full px-4 py-2 text-sm font-semibold transition ${overHero ? 'border border-white/40 text-white hover:bg-white/10' : 'border border-ink/15 text-ink hover:bg-ink/5'}`}
                                >
                                    Join
                                </Link>
                            </div>
                        )}

                        <button
                            onClick={() => setMenuOpen(true)}
                            className={`grid h-10 w-10 place-items-center rounded-full lg:hidden ${overHero ? 'text-white hover:bg-white/10' : 'text-ink hover:bg-ink/5'}`}
                            aria-label="Open menu"
                        >
                            <FiMenu size={22} />
                        </button>
                    </div>
                </nav>
            </header>

            {/* Mobile drawer */}
            <div className={`fixed inset-0 z-[1001] lg:hidden ${menuOpen ? '' : 'pointer-events-none'}`} aria-hidden={!menuOpen}>
                <div
                    onClick={() => setMenuOpen(false)}
                    className={`absolute inset-0 bg-forest-950/40 backdrop-blur-sm transition-opacity duration-300 ${menuOpen ? 'opacity-100' : 'opacity-0'}`}
                />
                <aside
                    className={`absolute right-0 top-0 flex h-full w-[86%] max-w-sm flex-col bg-sand-50 shadow-2xl transition-transform duration-300 ease-out ${menuOpen ? 'translate-x-0' : 'translate-x-full'}`}
                    aria-label="Mobile menu"
                >
                    <div className="flex items-center justify-between border-b border-ink/5 px-5 py-4">
                        <Logo />
                        <button onClick={() => setMenuOpen(false)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-ink/5" aria-label="Close menu">
                            <FiX size={22} />
                        </button>
                    </div>

                    <form onSubmit={handleSearch} className="px-5 pt-5" role="search">
                        <div className="relative">
                            <HiSparkles className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-clay-500" />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ask Nest AI anything…" className="input input-icon rounded-full" />
                        </div>
                    </form>

                    <div className="flex-1 overflow-y-auto px-3 py-4">
                        {[{ to: '/', label: 'Home', icon: FiHome }, { to: '/concierge', label: 'Ask Nest AI', icon: FiMessageCircle }, { to: '/bookings', label: 'Explore stays', icon: FiSearch }, { to: '/cities', label: 'Cities', icon: FiMapPin }, { to: '/listing', label: 'Listings', icon: FiHome }, { to: '/contact', label: 'Contact', icon: FiMessageCircle }]
                            .concat(loggedIn ? [{ to: '/my-bookings', label: 'My trips', icon: FiCalendar }, { to: '/radar', label: 'Stay Radar', icon: FiBell }, { to: '/owner-bookings', label: 'Manage properties', icon: FiHome }] : [])
                            .concat([{ to: '/createListing', label: 'List your place', icon: FiPlus }])
                            .map(({ to, label, icon: Icon }) => (
                                <NavLink
                                    key={to + label}
                                    to={to}
                                    end={to === '/'}
                                    className={({ isActive }) => `flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-medium transition ${isActive ? 'bg-forest-800 text-white' : 'text-ink-soft hover:bg-white hover:text-ink'}`}
                                >
                                    <Icon /> {label}
                                </NavLink>
                            ))}
                    </div>

                    <div className="border-t border-ink/5 p-5">
                        {loggedIn ? (
                            <div className="flex items-center justify-between">
                                <div className="min-w-0">
                                    <p className="truncate font-semibold">{user?.name}</p>
                                    <p className="truncate text-xs text-ink-muted">{user?.email}</p>
                                </div>
                                <button onClick={handleLogout} className="btn-secondary">
                                    <FiLogOut /> Sign out
                                </button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-3">
                                <Link to="/login" className="btn-secondary">Sign in</Link>
                                <Link to="/register" className="btn-primary">Create account</Link>
                            </div>
                        )}
                    </div>
                </aside>
            </div>
        </>
    );
};

export default Navbar;
