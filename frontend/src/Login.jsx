import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { FiMail, FiLock, FiEye, FiEyeOff, FiArrowRight, FiAlertCircle } from 'react-icons/fi';
import { isAuthenticated } from './utils/AuthUtils';
import { API_URL } from './config';
import AuthLayout from './components/AuthLayout';
import Seo from './components/Seo';
import EmailCodeForm from './components/EmailCodeForm';

const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const redirectTo = location.state?.from || '/';
    const [mode, setMode] = useState(searchParams.get('mode') === 'password' ? 'password' : 'code');

    const finishSignIn = (data) => {
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        window.dispatchEvent(new Event('auth-change'));
        navigate(redirectTo, { replace: true });
    };

    useEffect(() => {
        if (searchParams.get('error') === 'auth_failed') setError('Authentication failed. Please try again.');
    }, [searchParams]);

    useEffect(() => {
        if (isAuthenticated()) navigate('/');
    }, [navigate]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try {
            const response = await fetch(`${API_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
                mode: 'cors',
                credentials: 'omit',
            });
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) throw new Error(`Too many attempts. Try again in ${data.retryAfterSec ?? 'a few'} seconds.`);
            if (response.status === 503) throw new Error('Our servers are waking up. Please try again in a few seconds.');
            if (!response.ok) throw new Error(data.error === 'Invalid credentials' ? 'That email and password don’t match.' : data.error || 'Invalid credentials');
            if (!data.token) throw new Error('No authentication token received');

            finishSignIn(data);
        } catch (err) {
            setError(err.message === 'Failed to fetch' ? 'Can’t reach the server. Check your connection and try again.' : err.message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthLayout
            image="/login.jpg"
            eyebrow="Eco-conscious stays across India"
            title="Welcome back"
            subtitle="Sign in to pick up where you left off — your trips, saved searches and hosted stays."
            quote={{ text: 'Every Eco Score on Boulevard comes from guests who actually stayed, never from the host.', by: 'How we score stays' }}
        >
            <Seo title="Sign in" noindex />
            <div role="tablist" aria-label="Sign-in method" className="mb-6 grid grid-cols-2 rounded-full bg-sand-100 p-1 text-sm font-medium">
                {[['code', 'Email code'], ['password', 'Password']].map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => { setMode(key); setError(''); }}
                        className={`rounded-full px-4 py-2 transition ${mode === key ? 'bg-white text-ink shadow-soft' : 'text-ink-muted hover:text-ink'}`}>
                        {label}
                    </button>
                ))}
            </div>
            {mode === 'code' ? <EmailCodeForm onSignedIn={finishSignIn} initialEmail={email} /> : (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate={false}>
                <div>
                    <label htmlFor="email" className="label">Email</label>
                    <div className="relative">
                        <FiMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input
                            id="email"
                            type="email"
                            autoComplete="email"
                            placeholder="you@example.com"
                            className="input input-icon"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            autoFocus
                        />
                    </div>
                </div>

                <div>
                    <label htmlFor="password" className="label">Password</label>
                    <div className="relative">
                        <FiLock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            placeholder="Your password"
                            className="input input-icon pr-12"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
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
                </div>

                {error && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        <FiAlertCircle className="mt-0.5 shrink-0" /> {error}
                    </div>
                )}

                <button type="submit" className="btn-primary btn-lg w-full" disabled={loading}>
                    {loading ? (
                        <>
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Signing in…
                        </>
                    ) : (
                        <>
                            Sign in <FiArrowRight />
                        </>
                    )}
                </button>
            </form>
            )}

            <div className="my-8 flex items-center gap-4 text-xs uppercase tracking-widest text-ink-muted">
                <span className="h-px flex-1 bg-ink/10" /> New here <span className="h-px flex-1 bg-ink/10" />
            </div>

            <Link to="/register" className="btn-secondary btn-lg w-full">
                Create a free account
            </Link>

            <p className="mt-8 text-center text-xs leading-relaxed text-ink-muted">
                By continuing you agree to travel a little lighter. 🌱
            </p>
        </AuthLayout>
    );
};

export default Login;
