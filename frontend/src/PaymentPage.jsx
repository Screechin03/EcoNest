import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FiCalendar, FiMapPin, FiClock, FiLock, FiCheckCircle, FiAlertCircle, FiUsers, FiHome } from 'react-icons/fi';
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

function useCountdown(until) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    if (!until) return null;
    const ms = new Date(until).getTime() - now;
    return ms > 0 ? `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}` : '0:00';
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
    const [status, setStatus] = useState('loading'); // loading | ready | paying | simulate | done | error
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
        return { nights, what: booking.type === 'room' ? `${booking.rooms} room${booking.rooms > 1 ? 's' : ''} · co-living` : 'Entire home' };
    }, [booking]);

    return (
        <div className="container-page max-w-5xl pb-20 pt-28">
            <Seo title="Checkout" noindex />
            {status === 'loading' && <div className="skeleton h-80 rounded-4xl" />}

            {status === 'error' && !booking?.listing && (
                <div className="card mx-auto max-w-lg p-8 text-center">
                    <FiAlertCircle className="mx-auto text-3xl text-clay-600" />
                    <h1 className="mt-3 font-display text-2xl">{error}</h1>
                    <Link to="/concierge" className="btn-primary mt-6">Find another stay</Link>
                </div>
            )}

            {booking?.listing && (
                <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
                    <section className="card overflow-hidden">
                        <img src={booking.listing.images?.[0]} alt="" className="h-56 w-full object-cover" />
                        <div className="p-7">
                            <p className="eyebrow">{status === 'done' ? 'Confirmed' : 'Your hold'}</p>
                            <h1 className="mt-2 font-display text-3xl font-semibold">{booking.listing.title}</h1>
                            <p className="mt-1 flex items-center gap-1.5 text-ink-muted"><FiMapPin /> {booking.listing.location}</p>
                            <dl className="mt-6 grid gap-4 sm:grid-cols-3">
                                <Fact icon={<FiCalendar />} label="Dates" value={`${fmt(booking.startDate)} → ${fmt(booking.endDate)}`} />
                                <Fact icon={<FiHome />} label="Booking" value={details.what} />
                                <Fact icon={<FiUsers />} label="Nights" value={details.nights} />
                            </dl>
                            {booking.type === 'room' && (
                                <p className="mt-6 rounded-2xl bg-forest-50 p-4 text-sm text-forest-900 ring-1 ring-forest-200">
                                    You’re booking a private room. Other rooms in this home may be booked by other guests for overlapping dates; you’ll share common areas.
                                </p>
                            )}
                        </div>
                    </section>

                    <aside className="card h-fit p-7">
                        {status === 'done' ? (
                            <div className="text-center">
                                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-forest-100 text-3xl text-forest-700"><FiCheckCircle /></span>
                                <h2 className="mt-4 font-display text-2xl font-semibold">You’re booked!</h2>
                                <p className="mt-2 text-ink-soft">A confirmation email is on its way, and the host has been notified.</p>
                                <Link to="/my-bookings" className="btn-primary btn-lg mt-6 w-full">View my trips</Link>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-baseline justify-between">
                                    <span className="text-ink-soft">Total</span>
                                    <span className="font-display text-4xl font-semibold">{formatINR(booking.price)}</span>
                                </div>
                                <p className="mt-1 text-right text-xs text-ink-muted">{formatINR(Math.round(booking.price / details.nights))} × {details.nights} night{details.nights > 1 ? 's' : ''}</p>
                                {left && (
                                    <p className={`mt-6 flex items-center gap-2 rounded-xl px-4 py-3 text-sm ${left === '0:00' ? 'bg-red-50 text-red-700' : 'bg-clay-50 text-clay-800'}`}>
                                        <FiClock /> {left === '0:00' ? 'Hold expired. You can still try to pay if the dates are free.' : <>Held for you for <strong className="tabular-nums">{left}</strong></>}
                                    </p>
                                )}
                                {error && <p role="alert" className="mt-4 flex gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700"><FiAlertCircle className="mt-0.5 shrink-0" />{error}</p>}

                                {status === 'simulate' ? (
                                    <div className="mt-6 rounded-2xl border border-dashed border-clay-300 p-4">
                                        <p className="text-sm font-medium">Test mode</p>
                                        <p className="mt-1 text-xs text-ink-muted">PAYMENTS_MODE=simulate is on, so no money moves. Order {order?.orderId}.</p>
                                        <button className="btn-accent mt-4 w-full" onClick={() => confirm({ paymentId: `pay_sim_${Date.now()}`, orderId: order.orderId, signature: 'simulated' })}>
                                            Simulate successful payment
                                        </button>
                                    </div>
                                ) : (
                                    <button className="btn-primary btn-lg mt-6 w-full" onClick={pay} disabled={status === 'paying'}>
                                        <FiLock /> {status === 'paying' ? 'Opening secure checkout…' : `Pay ${formatINR(booking.price)}`}
                                    </button>
                                )}
                                <button onClick={release} className="btn-ghost mt-2 w-full text-sm">Release this hold</button>
                                <p className="mt-4 text-center text-xs text-ink-muted">Secure payment by Razorpay. The amount is set by Boulevard’s servers.</p>
                            </>
                        )}
                    </aside>
                </div>
            )}
        </div>
    );
}

const Fact = ({ icon, label, value }) => (
    <div className="rounded-2xl bg-sand-100 p-4">
        <dt className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-ink-muted">{icon}{label}</dt>
        <dd className="mt-1 font-medium">{value}</dd>
    </div>
);
