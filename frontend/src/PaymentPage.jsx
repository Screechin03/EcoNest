import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FiArrowLeft, FiArrowRight, FiCheck, FiClock, FiLock, FiAlertCircle, FiMapPin, FiShield, FiRefreshCw, FiUserCheck, FiKey, FiCreditCard } from 'react-icons/fi';
import { API_URL } from './config';
import Seo from './components/Seo';
import { formatINR } from './services/aiService';

const auth = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` });
async function call(path, opts = {}) {
    const res = await fetch(`${API_URL}${path}`, { headers: auth(), ...opts });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
}
const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const place = (l = {}) => [l.area, l.city].filter(Boolean).join(', ') || l.location || '';

function useCountdown(until) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    if (!until) return null;
    const ms = Math.max(0, new Date(until).getTime() - now);
    return { ms, text: `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}` };
}

/**
 * Checkout for a held booking (from the property page, the booking agent, or
 * the "Review & pay" email). The order is priced and created on the server;
 * confirmation sends Razorpay's signature for server-side verification.
 */
export default function PaymentPage({ bookingId: propId }) {
    const params = useParams();
    const bookingId = propId || params.bookingId;
    const navigate = useNavigate();
    const [booking, setBooking] = useState(null);
    const [status, setStatus] = useState('loading'); // loading | ready | paying | open | simulate | done | error
    const [error, setError] = useState('');
    const [order, setOrder] = useState(null);
    const left = useCountdown(booking?.status === 'pending' ? booking.holdExpiresAt : null);

    useEffect(() => {
        call(`/bookings/${bookingId}`)
            .then((b) => { setBooking(b); setStatus(b.status === 'confirmed' ? 'done' : b.status === 'pending' ? 'ready' : 'error'); if (b.status === 'cancelled') setError('This booking was cancelled.'); })
            .catch((e) => { setError(e.message === 'Booking not found' ? 'This hold has expired or was released.' : e.message); setStatus('error'); });
    }, [bookingId]);

    const confirm = async (payload) => {
        try {
            const res = await call(`/bookings/${bookingId}/confirm-payment-order`, { method: 'POST', body: JSON.stringify(payload) });
            setBooking((b) => ({ ...b, ...res.bookings?.[0], listing: b.listing, status: 'confirmed', groupTotal: res.totalAmount, count: res.totalBookings }));
            setStatus('done');
        } catch (e) {
            setError(`Payment received but confirmation failed: ${e.message}. Contact support with booking ${bookingId}.`);
            setStatus('error');
        }
    };

    const pay = async () => {
        setStatus('paying'); setError('');
        try {
            const o = await call(`/bookings/${bookingId}/checkout`, { method: 'POST' });
            setOrder(o);
            if (o.simulated) { setStatus('simulate'); return; }
            if (!window.Razorpay) throw new Error('Payment window failed to load. Refresh and try again.');
            const user = JSON.parse(localStorage.getItem('user') || '{}');
            const rzp = new window.Razorpay({
                key: o.keyId, amount: o.amount, currency: o.currency, order_id: o.orderId,
                name: 'Boulevard', description: booking.listing?.title,
                prefill: { email: user.email, name: user.name }, theme: { color: '#1B3B2D' },
                handler: (r) => confirm({ paymentId: r.razorpay_payment_id, orderId: r.razorpay_order_id, signature: r.razorpay_signature }),
                modal: { ondismiss: () => setStatus('ready') }, // the hold stays: they can try again
            });
            rzp.on('payment.failed', (r) => { setError(r.error?.description || 'Payment failed. You can try again.'); setStatus('ready'); });
            rzp.open();
            setStatus('open');
        } catch (e) {
            setError(e.message); setStatus('ready');
        }
    };

    const release = async () => {
        await call(`/bookings/${bookingId}/payment-failed`, { method: 'POST' }).catch(() => {});
        navigate(booking?.listing?._id ? `/listing/${booking.listing._id}` : '/');
    };

    const details = useMemo(() => {
        if (!booking) return null;
        const nights = Math.max(1, Math.round((new Date(booking.endDate) - new Date(booking.startDate)) / 86400000));
        const held = booking.holdExpiresAt && booking.createdAt ? new Date(booking.holdExpiresAt) - new Date(booking.createdAt) : 15 * 60_000;
        return { nights, held, what: booking.type === 'room' ? `${booking.rooms} room${booking.rooms > 1 ? 's' : ''}, shared home` : 'Entire home' };
    }, [booking]);

    const steps = ['Dates chosen', 'Pay', 'Booked'];
    const at = status === 'done' ? 2 : 1;
    const expired = left && left.ms === 0;
    const l = booking?.listing || {};
    const host = l.owner?.name ? l.owner.name.split(' ')[0] : 'your host';
    const Host = host[0].toUpperCase() + host.slice(1);
    const perNight = booking ? Math.round(booking.price / details.nights) : 0;

    return (
        <main className="container-page max-w-6xl pb-24 pt-24 sm:pt-28">
            <Seo title="Checkout" noindex />
            {status === 'loading' && (
                <div aria-busy="true" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
                    <div className="skeleton h-96 rounded-2xl" /><div className="skeleton h-80 rounded-2xl" />
                </div>
            )}

            {status === 'error' && !booking?.listing && (
                <div className="mx-auto max-w-lg rounded-2xl border border-ink/10 bg-white p-8 text-center">
                    <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-sand-100 text-clay-700"><FiAlertCircle size={22} /></span>
                    <h1 className="mt-4 font-display text-2xl font-medium">{error}</h1>
                    <p className="mt-2 text-ink-soft">Nothing was charged. The dates may still be free.</p>
                    <div className="mt-6 flex justify-center gap-3">
                        <Link to="/bookings" className="btn-primary">Find a stay</Link>
                        <Link to="/my-bookings" className="btn-secondary">Your trips</Link>
                    </div>
                </div>
            )}

            {booking?.listing && (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <Link to={`/listing/${l._id}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink"><FiArrowLeft size={14} /> Back to the home</Link>
                        <ol className="flex items-center gap-2 text-[13px]" aria-label="Checkout steps">
                            {steps.map((t, i) => (
                                <li key={t} className="flex items-center gap-2">
                                    {i > 0 && <span aria-hidden className={`h-px w-5 sm:w-8 ${i <= at ? 'bg-forest-700' : 'bg-ink/15'}`} />}
                                    <span aria-current={i === at ? 'step' : undefined} className={`flex items-center gap-1.5 ${i <= at ? 'text-ink' : 'text-ink-muted'}`}>
                                        <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold ${i < at || status === 'done' ? 'bg-forest-800 text-white' : i === at ? 'border border-forest-800 text-forest-800' : 'border border-ink/20'}`}>
                                            {i < at || status === 'done' ? <FiCheck size={11} strokeWidth={3} /> : i + 1}
                                        </span>
                                        <span className={i === at ? 'font-medium' : 'hidden sm:inline'}>{t}</span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </div>

                    <h1 className="mt-8 font-display text-[2.2rem] font-medium leading-[1.05] tracking-tight sm:text-[3rem]">
                        {status === 'done' ? 'You’re booked.' : 'Confirm and pay'}
                    </h1>
                    {status === 'done' && <p className="mt-2 text-[16px] text-ink-soft">A confirmation email is on its way, and {l.owner?.name ? l.owner.name.split(' ')[0] : 'the host'} has been told you’re coming.</p>}

                    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12">
                        <section className="min-w-0 space-y-8">
                            {status === 'done' && (
                                <section aria-labelledby="next" className="overflow-hidden rounded-2xl border border-forest-200 bg-white">
                                    <div className="bg-forest-900 px-5 py-5 text-white sm:px-6">
                                        <p className="eyebrow text-forest-200">Next step · 2 minutes</p>
                                        <h2 id="next" className="mt-1.5 font-display text-[1.5rem] font-medium leading-tight sm:text-[1.75rem]">Skip the front desk</h2>
                                        <p className="mt-1.5 max-w-xl text-[15px] text-white/80">Send {host} a photo of each adult’s ID now. {Host} checks them before you arrive{l.selfCheckIn?.enabled ? ', and you let yourself in.' : ', so check-in takes a minute.'}</p>
                                    </div>
                                    <ol className="divide-y divide-ink/10">
                                        {[
                                            [<FiCreditCard key="1" />, 'Upload your IDs', 'Masked Aadhaar, passport, driving licence or voter ID. A phone photo is fine.', 'now'],
                                            [<FiUserCheck key="2" />, `${Host} verifies them`, 'You get an email when they’re approved, or if a photo needs redoing.', 'before you arrive'],
                                            [<FiKey key="3" />, l.selfCheckIn?.enabled ? 'Let yourself in' : 'Walk straight in', l.selfCheckIn?.enabled ? 'Your trip page shows how to get in from the morning of check-in.' : `${Host} already knows who’s coming. Bring the same IDs.`, fmt(booking.startDate)],
                                        ].map(([icon, t, d, when], i) => (
                                            <li key={t} className="flex gap-4 px-5 py-4 sm:px-6">
                                                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${i === 0 ? 'bg-clay-600 text-white' : 'bg-sand-100 text-forest-800'}`}>{icon}</span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-medium">{t}<span className="text-[12px] font-normal uppercase tracking-wide text-ink-muted">{when}</span></p>
                                                    <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">{d}</p>
                                                </div>
                                            </li>
                                        ))}
                                    </ol>
                                    <div className="flex flex-col gap-2 border-t border-ink/10 bg-sand-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                                        <p className="flex items-center gap-1.5 text-[13px] text-ink-muted"><FiLock size={12} /> Only {host} sees them. Deleted 30 days after checkout.</p>
                                        <Link to={`/booking/${booking._id}/check-in`} className="btn-accent">Start pre check-in <FiArrowRight /></Link>
                                    </div>
                                </section>
                            )}
                            <div className="overflow-hidden rounded-2xl border border-ink/10 bg-white">
                                <div className="grid sm:grid-cols-[220px_minmax(0,1fr)]">
                                    <div className="aspect-[16/10] bg-sand-100 sm:aspect-auto sm:h-full">
                                        {l.images?.[0] && <img src={l.images[0]} alt="" className="h-full w-full object-cover" />}
                                    </div>
                                    <div className="p-5 sm:p-6">
                                        <p className="eyebrow text-forest-700">{status === 'done' ? 'Confirmed' : 'Held for you'}</p>
                                        <h2 className="mt-1.5 font-display text-[1.5rem] font-medium leading-tight">{l.title}</h2>
                                        <p className="mt-1 flex items-start gap-1.5 text-sm text-ink-muted"><FiMapPin size={13} className="mt-0.5 shrink-0" /> {place(l)}</p>
                                    </div>
                                </div>
                                <dl className="grid grid-cols-2 gap-px border-t border-ink/10 bg-ink/10 sm:grid-cols-3">
                                    {[
                                        ['Check-in', fmt(booking.startDate), 'after 2 pm'],
                                        ['Checkout', fmt(booking.endDate), 'by 11 am'],
                                        ['Stay', `${details.nights} night${details.nights > 1 ? 's' : ''}`, details.what],
                                    ].map(([k, v, sub]) => (
                                        <div key={k} className="bg-white p-4 last:col-span-2 sm:p-5 sm:last:col-span-1">
                                            <dt className="text-[13px] text-ink-muted">{k}</dt>
                                            <dd className="mt-1 font-medium num">{v}</dd>
                                            <dd className="text-[13px] text-ink-muted">{sub}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </div>

                            {booking.type === 'room' && (
                                <p className="rounded-xl border border-forest-200 bg-forest-50 p-4 text-sm leading-relaxed text-forest-900">
                                    You’re booking a private room. Other rooms may be booked by other guests for overlapping dates, and you’ll share the common areas.
                                </p>
                            )}

                            <section aria-labelledby="know">
                                <h2 id="know" className="font-display text-[1.35rem] font-medium">Good to know</h2>
                                <ul className="mt-4 grid gap-4 sm:grid-cols-3">
                                    {[
                                        [<FiRefreshCw key="r" />, 'Free cancellation', 'Cancel from Trips before check-in and the full amount goes back to you.'],
                                        [<FiShield key="s" />, 'Paid securely', 'Razorpay handles the payment. Boulevard never sees your card.'],
                                        [<FiClock key="c" />, 'Times', status === 'done' ? 'Check in after 2 pm, check out by 11 am. Bring the IDs you send.' : 'Check in after 2 pm, check out by 11 am. Bring a government ID.'],
                                    ].map(([icon, t, d]) => (
                                        <li key={t} className="rounded-xl border border-ink/10 bg-white p-4">
                                            <span className="grid h-8 w-8 place-items-center rounded-full bg-sand-100 text-forest-800">{icon}</span>
                                            <p className="mt-3 text-[15px] font-medium">{t}</p>
                                            <p className="mt-1 text-sm leading-relaxed text-ink-muted">{d}</p>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        </section>

                        <aside className="lg:sticky lg:top-24">
                            {status === 'done' ? (
                                <div className="rounded-2xl border border-forest-200 bg-forest-50 p-6">
                                    <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 text-white"><FiCheck size={22} /></span>
                                    <p className="mt-4 font-display text-2xl font-medium">Paid {formatINR(booking.groupTotal || booking.price)}</p>
                                    <p className="mt-1 text-sm text-forest-900">Booking ref <span className="font-mono">{String(booking._id).slice(-8).toUpperCase()}</span></p>
                                    <Link to={`/booking/${booking._id}/check-in`} className="btn-primary btn-lg mt-6 w-full">Start pre check-in</Link>
                                    <Link to={`/booking/${booking._id}`} className="btn-ghost mt-2 w-full">See your trip</Link>
                                    <p className="mt-3 text-center text-[12px] text-forest-900/70">You can also do it later from Trips. We’ll remind you 2 days before.</p>
                                </div>
                            ) : (
                                <div className="overflow-hidden rounded-2xl border border-ink/10 bg-white">
                                    {left && (
                                        <div className={`px-6 pb-4 pt-5 ${expired ? 'bg-clay-50' : 'bg-sand-50'}`}>
                                            <p className={`flex items-center justify-between text-sm ${expired ? 'text-clay-800' : 'text-ink-soft'}`}>
                                                <span className="flex items-center gap-2"><FiClock size={15} /> {expired ? 'Hold expired' : 'Dates held for you'}</span>
                                                {!expired && <span className="font-semibold text-ink num">{left.text}</span>}
                                            </p>
                                            <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink/10" aria-hidden>
                                                <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${left.ms < 120_000 ? 'bg-clay-600' : 'bg-forest-700'}`} style={{ width: `${Math.min(100, (left.ms / details.held) * 100)}%` }} />
                                            </div>
                                            {expired && <p className="mt-2 text-[13px] text-clay-800">You can still pay if nobody else has taken the dates.</p>}
                                        </div>
                                    )}
                                    <div className="p-6">
                                        <dl className="space-y-3 text-[15px]">
                                            <div className="flex justify-between gap-4"><dt className="text-ink-soft">{formatINR(perNight)} × {details.nights} night{details.nights > 1 ? 's' : ''}</dt><dd className="num">{formatINR(booking.price)}</dd></div>
                                            <div className="flex justify-between gap-4"><dt className="text-ink-soft">Service fee</dt><dd className="text-forest-800">None</dd></div>
                                            <div className="flex items-baseline justify-between gap-4 border-t border-ink/10 pt-4">
                                                <dt className="font-medium">Total <span className="text-sm font-normal text-ink-muted">(INR)</span></dt>
                                                <dd className="font-display text-[2rem] font-medium leading-none num">{formatINR(booking.price)}</dd>
                                            </div>
                                        </dl>

                                        {error && <p role="alert" className="mt-5 flex gap-2 rounded-lg border border-clay-200 bg-clay-50 px-4 py-3 text-sm text-clay-800"><FiAlertCircle className="mt-0.5 shrink-0" />{error}</p>}

                                        {status === 'simulate' ? (
                                            <div className="mt-6 rounded-xl border border-dashed border-clay-300 p-4">
                                                <p className="text-sm font-medium">Test mode</p>
                                                <p className="mt-1 text-xs text-ink-muted">PAYMENTS_MODE=simulate is on, so no money moves. Order {order?.orderId}.</p>
                                                <button className="btn-accent mt-4 w-full" onClick={() => confirm({ paymentId: `pay_sim_${Date.now()}`, orderId: order.orderId, signature: 'simulated' })}>
                                                    Simulate successful payment
                                                </button>
                                            </div>
                                        ) : (
                                            <button className="btn-primary btn-lg mt-6 w-full" onClick={pay} disabled={status === 'paying' || status === 'open'}>
                                                <FiLock size={15} /> {status === 'paying' ? 'Opening secure checkout…' : status === 'open' ? 'Finish in the Razorpay window' : `Pay ${formatINR(booking.price)}`}
                                            </button>
                                        )}
                                        <p className="mt-3 text-center text-[13px] text-ink-muted">UPI, cards and netbanking. You won’t be charged twice.</p>
                                    </div>
                                    <div className="border-t border-ink/10 px-6 py-4 text-center">
                                        <button onClick={release} className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline">Release these dates</button>
                                    </div>
                                </div>
                            )}
                        </aside>
                    </div>
                </>
            )}
        </main>
    );
}
