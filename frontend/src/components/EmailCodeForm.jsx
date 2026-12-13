import { useEffect, useRef, useState } from 'react';
import { FiMail, FiArrowRight, FiAlertCircle, FiCheckCircle, FiEdit2 } from 'react-icons/fi';
import { API_URL } from '../config';

async function post(path, body) {
    const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503) throw new Error('Our servers are waking up. Please try again in a few seconds.');
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { data, status: res.status });
    return data;
}

/**
 * Passwordless sign-in: email -> 6-digit code -> signed in. New emails get an
 * account automatically, so this doubles as one-step sign-up.
 */
export default function EmailCodeForm({ onSignedIn, initialEmail = '', role }) {
    const [step, setStep] = useState('email');
    const [email, setEmail] = useState(initialEmail);
    const [code, setCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [cooldown, setCooldown] = useState(0);
    const codeRef = useRef(null);

    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
        return () => clearTimeout(t);
    }, [cooldown]);

    const send = async (e) => {
        e?.preventDefault();
        setLoading(true); setError('');
        try {
            const data = await post('/auth/otp/request', { email: email.trim() });
            setStep('code'); setCode(''); setCooldown(data.resendInSec || 60);
            setTimeout(() => codeRef.current?.focus(), 50);
        } catch (err) {
            if (err.data?.retryAfterSec) { setStep('code'); setCooldown(err.data.retryAfterSec); }
            setError(err.message === 'Failed to fetch' ? 'Can’t reach the server. Check your connection.' : err.message);
        } finally { setLoading(false); }
    };

    const verify = async (value = code) => {
        if (value.length !== 6 || loading) return;
        setLoading(true); setError('');
        try {
            const data = await post('/auth/otp/verify', { email: email.trim(), code: value, role });
            onSignedIn(data);
        } catch (err) {
            setError(err.message);
            if (err.data?.reason !== 'invalid') setCode('');
        } finally { setLoading(false); }
    };

    if (step === 'email') {
        return (
            <form onSubmit={send} className="space-y-5">
                <div>
                    <label htmlFor="otp-email" className="label">Email</label>
                    <div className="relative">
                        <FiMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" />
                        <input id="otp-email" type="email" autoComplete="email" placeholder="you@example.com" className="input input-icon"
                            value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
                    </div>
                    <p className="mt-2 text-xs text-ink-muted">We’ll email you a 6-digit code. No password needed, and new emails get an account automatically.</p>
                </div>
                {error && <Alert>{error}</Alert>}
                <button type="submit" className="btn-primary btn-lg w-full" disabled={loading}>
                    {loading ? <Spinner label="Sending code…" /> : <>Email me a code <FiArrowRight /></>}
                </button>
            </form>
        );
    }

    return (
        <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="space-y-5">
            <div className="flex items-start gap-3 rounded-2xl bg-forest-50 px-4 py-3 text-sm text-forest-900 ring-1 ring-forest-200">
                <FiCheckCircle className="mt-0.5 shrink-0" />
                <p>
                    We sent a code to <strong className="break-all">{email}</strong>. It expires in 10 minutes.{' '}
                    <button type="button" onClick={() => { setStep('email'); setError(''); }} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                        <FiEdit2 size={12} /> Change
                    </button>
                </p>
            </div>
            <div>
                <label htmlFor="otp-code" className="label">6-digit code</label>
                <input
                    id="otp-code" ref={codeRef} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
                    placeholder="••••••" className="input text-center font-mono text-2xl tracking-[0.6em]"
                    value={code}
                    onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setCode(v);
                        if (v.length === 6) verify(v);   // paste or last digit signs in straight away
                    }}
                    required
                />
            </div>
            {error && <Alert>{error}</Alert>}
            <button type="submit" className="btn-primary btn-lg w-full" disabled={loading || code.length !== 6}>
                {loading ? <Spinner label="Checking…" /> : <>Sign in <FiArrowRight /></>}
            </button>
            <p className="text-center text-sm text-ink-muted">
                Didn’t get it? Check spam, or{' '}
                {cooldown > 0 ? <span>resend in {cooldown}s</span> : (
                    <button type="button" onClick={send} className="font-medium text-forest-700 underline underline-offset-2">send a new code</button>
                )}
            </p>
        </form>
    );
}

const Alert = ({ children }) => (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <FiAlertCircle className="mt-0.5 shrink-0" /> {children}
    </div>
);
const Spinner = ({ label }) => (<><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> {label}</>);
