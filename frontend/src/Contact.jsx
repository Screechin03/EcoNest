import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { FiArrowRight, FiCheck, FiChevronDown } from 'react-icons/fi';
import Seo from './components/Seo';
import { API_URL } from './config';

const TOPICS = [
    { id: 'booking', label: 'A stay I booked', hint: 'Changes, check-in, something not as described' },
    { id: 'payment', label: 'Payments and refunds', hint: 'Charges, refunds, a payment that did not confirm' },
    { id: 'hosting', label: 'Hosting', hint: 'Your listing, payouts, your Fidelity score' },
    { id: 'other', label: 'Something else', hint: 'Partnerships, press, feedback' },
];

const SHORTCUTS = [
    { to: '/my-bookings', title: 'Cancel or check a trip', body: 'Trips lists every booking, with cancellation and the refund it triggers.' },
    { to: '/concierge', title: 'Find a stay by describing it', body: 'Plan a trip searches, checks dates and holds a home for you.', ai: true },
    { to: '/radar', title: 'Wait for dates to free up', body: 'Join a home’s waitlist; we hold it for you if a booking falls through.' },
    { to: '/createListing', title: 'List your home', body: 'One page, with a preview of the promises guests will check.' },
];

const FAQ = [
    { q: 'How long is a stay held while I pay?', a: 'Fifteen minutes from the moment you reserve. Nothing is charged until you pay, and if the time runs out the dates are released for others.' },
    { q: 'I paid but my booking didn’t confirm.', a: 'If the payment went through but the page closed before confirming, we check with the payment provider within a few minutes and confirm it for you, and you get the confirmation email. If the dates were taken in the meantime, a full refund starts automatically and we email you.' },
    { q: 'What happens when I cancel?', a: 'Cancel from Trips. For a paid booking the full amount is refunded to your original payment method; banks usually take 3–5 working days.' },
    { q: 'What is the Fidelity score?', a: 'A 0–100 measure of how reliably a home delivers what its listing promises, built from guests’ reviews, private post-stay feedback and completed stays. It is shown with a range, because a home with few stays is scored with less certainty.' },
    { q: 'Can I book a single room?', a: 'In homes marked as co-living, yes. You get a private room and share the kitchen and living spaces; the house rules are on the listing.' },
];

const MAX = 4000;

export default function Contact() {
    const user = useMemo(() => { try { return JSON.parse(localStorage.getItem('user')) || {}; } catch { return {}; } }, []);
    const { hash } = useLocation();
    useEffect(() => { // /contact#faq from the footer
        if (!hash) return undefined;
        const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 60);
        return () => clearTimeout(t);
    }, [hash]);
    const [params] = useSearchParams(); // e.g. /contact?topic=booking&ref=<id> from a trip page
    const [topic, setTopic] = useState(() => (['booking', 'payment', 'hosting', 'other'].includes(params.get('topic')) ? params.get('topic') : 'booking'));
    const [form, setForm] = useState({ name: user.name || '', email: user.email || '', reference: (params.get('ref') || '').slice(0, 60), message: '' });
    const [state, setState] = useState({ status: 'idle', error: '', id: '' });
    const [open, setOpen] = useState(0);
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const current = TOPICS.find((t) => t.id === topic);

    const submit = async (e) => {
        e.preventDefault();
        if (!form.name.trim() || !form.email.trim() || form.message.trim().length < 10) {
            setState({ status: 'error', error: 'Add your name, email and a message of at least a sentence.', id: '' });
            return;
        }
        setState({ status: 'sending', error: '', id: '' });
        const subject = `${current.label}${form.reference.trim() ? ` · ${form.reference.trim()}` : ''}`;
        try {
            const res = await fetch(`${API_URL}/contact/submit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: form.name.trim(), email: form.email.trim(), subject, message: form.message.trim() }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 429) throw new Error('You have sent a few messages already. Please wait a few minutes and try again.');
            if (!res.ok) throw new Error(data.error || 'Your message could not be sent. Please try again.');
            setState({ status: 'sent', error: '', id: data.id });
        } catch (err) {
            setState({ status: 'error', error: err.message, id: '' });
        }
    };

    return (
        <>
            <Seo title="Contact" description="Questions about a stay, a payment or hosting on Boulevard. We reply within two working days." />
            <main className="container-page pb-24 pt-24 sm:pt-28">
                <header className="max-w-2xl">
                    <p className="kicker">Contact</p>
                    <h1 className="mt-3 font-display text-[2.4rem] font-medium leading-[1.05] tracking-tight sm:text-[3.4rem]">How can we help?</h1>
                    <p className="mt-4 text-[16px] leading-relaxed text-ink-soft sm:text-[17px]">A person reads every message and replies within two working days. Many things are quicker to do yourself, and the links on this page go straight there.</p>
                </header>

                <div className="mt-10 grid gap-12 border-t border-ink/10 pt-10 lg:mt-14 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16 xl:gap-24">
                    <section aria-labelledby="write">
                        <h2 id="write" className="font-display text-2xl font-medium">Write to us</h2>

                        {state.status === 'sent' ? (
                            <div className="mt-6 rounded-xl border border-forest-200 bg-forest-50 p-6 sm:p-8" role="status">
                                <span className="grid h-10 w-10 place-items-center rounded-full bg-forest-700 text-white"><FiCheck /></span>
                                <p className="mt-4 font-display text-xl">Thanks, {form.name.split(' ')[0]}. We have your message.</p>
                                <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">We’ll reply to {form.email} within two working days. A short acknowledgement is on its way there now.</p>
                                <p className="mt-4 text-sm text-ink-muted">Reference <span className="font-mono text-ink">{state.id}</span></p>
                                <button type="button" className="btn-secondary mt-6" onClick={() => { setForm((f) => ({ ...f, message: '', reference: '' })); setState({ status: 'idle', error: '', id: '' }); }}>Send another message</button>
                            </div>
                        ) : (
                            <form onSubmit={submit} noValidate className="mt-6 space-y-6">
                                <fieldset>
                                    <legend className="text-[13px] font-medium text-ink-soft">What is it about?</legend>
                                    <div className="mt-2 grid grid-cols-2 gap-2">
                                        {TOPICS.map((t) => (
                                            <label key={t.id} className={`cursor-pointer rounded-lg border px-3.5 py-3 transition sm:px-4 ${topic === t.id ? 'border-ink bg-white shadow-[0_0_0_1px_rgb(21,33,27)]' : 'border-ink/15 bg-white/60 hover:border-ink/40'}`}>
                                                <input type="radio" name="topic" value={t.id} checked={topic === t.id} onChange={() => setTopic(t.id)} className="sr-only" />
                                                <span className="block text-[15px] font-medium text-ink">{t.label}</span>
                                                <span className="mt-0.5 hidden text-[13px] leading-snug text-ink-muted sm:block">{t.hint}</span>
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>

                                <div className="grid gap-5 sm:grid-cols-2">
                                    <label className="block">
                                        <span className="text-[13px] font-medium text-ink-soft">Your name</span>
                                        <input className="input mt-1.5" value={form.name} onChange={set('name')} autoComplete="name" maxLength={100} required />
                                    </label>
                                    <label className="block">
                                        <span className="text-[13px] font-medium text-ink-soft">Email for the reply</span>
                                        <input className="input mt-1.5" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={200} required />
                                    </label>
                                </div>

                                {(topic === 'booking' || topic === 'payment') && (
                                    <label className="block">
                                        <span className="flex justify-between text-[13px] font-medium text-ink-soft">Booking or payment reference <span className="font-normal text-ink-muted">optional</span></span>
                                        <input className={`input mt-1.5 ${form.reference ? "font-mono text-sm" : ""}`} value={form.reference} onChange={set('reference')} maxLength={60} placeholder="From your confirmation email, or the Trips page" />
                                    </label>
                                )}

                                <label className="block">
                                    <span className="flex justify-between text-[13px] font-medium text-ink-soft">Message <span className="font-normal text-ink-muted num">{form.message.length}/{MAX}</span></span>
                                    <textarea className="input mt-1.5 min-h-[170px] resize-y leading-relaxed" value={form.message} onChange={set('message')} maxLength={MAX} required
                                        placeholder={topic === 'booking' ? 'Which stay, which dates, and what happened.' : topic === 'payment' ? 'When you paid, the amount, and what you see now.' : topic === 'hosting' ? 'Which listing, and what you need.' : 'Tell us what’s on your mind.'} />
                                </label>

                                {state.status === 'error' && <p role="alert" className="text-sm text-clay-700">{state.error}</p>}
                                <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <p className="text-[13px] text-ink-muted">We use your email only to reply.</p>
                                    <button type="submit" className="btn-primary btn-lg w-full sm:w-auto" disabled={state.status === 'sending'}>
                                        {state.status === 'sending' ? 'Sending…' : 'Send message'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </section>

                    <aside className="space-y-12">
                        <section aria-labelledby="quicker">
                            <h2 id="quicker" className="font-display text-2xl font-medium">Quicker to do yourself</h2>
                            <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
                                {SHORTCUTS.map((s) => (
                                    <li key={s.to}>
                                        <Link to={s.to} className="group flex items-start justify-between gap-4 py-4">
                                            <span>
                                                <span className="flex items-center gap-2 text-[15px] font-medium text-ink">
                                                    {s.title}
                                                    {s.ai && <span className="rounded-[4px] border border-clay-500/50 bg-clay-50 px-1 text-[9px] font-semibold leading-[14px] tracking-[0.06em] text-clay-700">AI</span>}
                                                </span>
                                                <span className="mt-0.5 block text-sm leading-snug text-ink-muted">{s.body}</span>
                                            </span>
                                            <FiArrowRight className="mt-1 shrink-0 text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>

                        <section aria-labelledby="faq">
                            <h2 id="faq" className="scroll-mt-24 font-display text-2xl font-medium">Common questions</h2>
                            <div className="mt-4 border-t border-ink/10">
                                {FAQ.map((f, i) => (
                                    <div key={f.q} className="border-b border-ink/10">
                                        <h3>
                                            <button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? -1 : i)}
                                                className="flex w-full items-center justify-between gap-4 py-4 text-left text-[15px] font-medium text-ink">
                                                {f.q}
                                                <FiChevronDown className={`shrink-0 text-ink-muted transition ${open === i ? 'rotate-180' : ''}`} />
                                            </button>
                                        </h3>
                                        <div id={`faq-${i}`} hidden={open !== i} className="pb-4 pr-6 text-[15px] leading-relaxed text-ink-soft">{f.a}</div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    </aside>
                </div>
            </main>
        </>
    );
}
