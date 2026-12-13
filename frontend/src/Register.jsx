import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiUser, FiMail, FiLock, FiPhone, FiEye, FiEyeOff, FiArrowRight, FiAlertCircle, FiCompass, FiHome } from 'react-icons/fi';
import { isAuthenticated } from './utils/AuthUtils';
import { API_URL } from './config';
import AuthLayout from './components/AuthLayout';
import Seo from './components/Seo';

function passwordStrength(pw) {
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    const levels = [
        { label: 'Too short', color: 'bg-red-400' },
        { label: 'Weak', color: 'bg-red-400' },
        { label: 'Fair', color: 'bg-amber-400' },
        { label: 'Good', color: 'bg-forest-400' },
        { label: 'Strong', color: 'bg-forest-600' },
        { label: 'Excellent', color: 'bg-forest-700' },
    ];
    return { score: pw.length < 6 ? 0 : score, ...levels[pw.length < 6 ? 0 : score] };
}

const ROLES = [
    { value: 'viewer', title: 'I’m travelling', desc: 'Find and book stays', icon: FiCompass },
    { value: 'seller', title: 'I’m hosting', desc: 'List and manage places', icon: FiHome },
];

const Register = () => {
    const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', role: 'viewer' });
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();
    const strength = useMemo(() => passwordStrength(form.password), [form.password]);

    useEffect(() => {
        if (isAuthenticated()) navigate('/');
    }, [navigate]);

    const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        if (form.password.length < 6) {
            setError('Use at least 6 characters for your password.');
            return;
        }
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ ...form, email: form.email.trim().toLowerCase(), name: form.name.trim() }),
                mode: 'cors',
                credentials: 'omit',
            });
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) throw new Error(`Too many attempts. Try again in ${data.retryAfterSec ?? 'a few'} seconds.`);
            if (response.status === 503) throw new Error('Our servers are waking up. Please try again in a few seconds.');
            if (!response.ok) throw new Error(data.error || 'Registration failed');

            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            navigate(form.role === 'seller' ? '/createListing' : '/', { replace: true });
        } catch (err) {
            setError(err.message === 'Failed to fetch' ? 'Can’t reach the server. Check your connection and try again.' : err.message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthLayout
            image="/home3.jpg"
            eyebrow="Join 100% free"
            title="Create your account"
            subtitle="Travel lighter, or host guests who care about the places they stay."
            quote={{ text: 'Guests find hosts by what makes a place special. They can simply ask for ‘quiet, green, near the lake’.', by: 'Why hosts list with us' }}
        >
            <Seo title="Create an account" noindex />
            <form onSubmit={handleSubmit} className="space-y-5">
                <fieldset>
                    <legend className="label">How will you use Boulevard?</legend>
                    <div className="grid grid-cols-2 gap-3">
                        {ROLES.map(({ value, title, desc, icon: Icon }) => {
                            const active = form.role === value;
                            return (
                                <label
                                    key={value}
                                    className={`cursor-pointer rounded-2xl border p-4 transition ${active ? 'border-forest-600 bg-forest-50 ring-4 ring-forest-500/10' : 'border-ink/10 bg-white hover:border-ink/20'}`}
                                >
                                    <input type="radio" name="role" value={value} checked={active} onChange={handleChange} className="sr-only" />
                                    <Icon className={active ? 'text-forest-700' : 'text-ink-muted'} size={20} />
                                    <p className="mt-2 text-sm font-semibold text-ink">{title}</p>
                                    <p className="text-xs text-ink-muted">{desc}</p>
                                </label>
                            );
                        })}
                    </div>
                </fieldset>

                <div>
                    <label htmlFor="name" className="label">Full name</label>
                    <div className="relative">
                        <FiUser className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input id="name" name="name" autoComplete="name" placeholder="Priya Sharma" className="input input-icon" value={form.name} onChange={handleChange} required />
                    </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                        <label htmlFor="email" className="label">Email</label>
                        <div className="relative">
                            <FiMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                            <input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" className="input input-icon" value={form.email} onChange={handleChange} required />
                        </div>
                    </div>
                    <div>
                        <label htmlFor="phone" className="label">
                            Phone <span className="font-normal text-ink-muted">(optional)</span>
                        </label>
                        <div className="relative">
                            <FiPhone className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                            <input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" className="input input-icon" value={form.phone} onChange={handleChange} />
                        </div>
                    </div>
                </div>

                <div>
                    <label htmlFor="password" className="label">Password</label>
                    <div className="relative">
                        <FiLock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input
                            id="password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="At least 8 characters"
                            className="input input-icon pr-12"
                            value={form.password}
                            onChange={handleChange}
                            required
                            minLength={6}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-ink-muted hover:bg-ink/5 hover:text-ink"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword ? <FiEyeOff /> : <FiEye />}
                        </button>
                    </div>
                    {form.password && (
                        <div className="mt-2.5" aria-live="polite">
                            <div className="flex gap-1.5">
                                {[1, 2, 3, 4, 5].map((i) => (
                                    <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= strength.score ? strength.color : 'bg-ink/10'}`} />
                                ))}
                            </div>
                            <p className="mt-1.5 text-xs text-ink-muted">Password strength: <span className="font-medium text-ink-soft">{strength.label}</span></p>
                        </div>
                    )}
                </div>

                {error && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        <FiAlertCircle className="mt-0.5 shrink-0" /> {error}
                    </div>
                )}

                <button type="submit" className="btn-primary btn-lg w-full" disabled={loading}>
                    {loading ? (
                        <>
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Creating account…
                        </>
                    ) : (
                        <>
                            Create account <FiArrowRight />
                        </>
                    )}
                </button>
            </form>

            <p className="mt-6 text-center text-sm text-ink-soft">
                Rather not make a password?{' '}
                <Link to="/login" className="font-semibold text-forest-700 underline-offset-4 hover:underline">Sign up with an email code</Link>
            </p>

            <p className="mt-3 text-center text-sm text-ink-soft">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-forest-700 underline-offset-4 hover:underline">
                    Sign in
                </Link>
            </p>
        </AuthLayout>
    );
};

export default Register;
