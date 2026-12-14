import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FiArrowLeft, FiArrowRight, FiCheck, FiClock, FiCopy, FiKey, FiPrinter } from 'react-icons/fi';
import { StatusChip } from './components/checkin';
import Seo from './components/Seo';
import { fmt, nights, what, place, useApi, useNow, Photo, CancelControl } from './components/trip';
import { formatINR } from './services/aiService';

const long = (d) => fmt(d, { weekday: 'short', year: 'numeric' });

/** The state of a booking in one line, in the brand's single accent. */
function statusOf(b, now) {
    if (b.status === 'cancelled') {
        const who = b.cancelledBy === 'host' ? 'by the host' : b.cancelledBy === 'system' ? 'automatically' : 'by you';
        return { label: `Cancelled ${who}`, tone: 'muted' };
    }
    if (b.status === 'pending') {
        const left = b.holdExpiresAt ? Math.max(0, new Date(b.holdExpiresAt) - now) : null;
        return { label: left === 0 ? 'Hold expired' : 'On hold, waiting for payment', tone: 'hold', left };
    }
    const end = new Date(b.endDate), start = new Date(b.startDate);
    if (end < now) return { label: 'Completed', tone: 'muted' };
    if (start <= now) return { label: 'Staying now', tone: 'live' };
    const days = Math.ceil((start - now) / 86_400_000);
    return { label: days <= 1 ? 'Confirmed · tomorrow' : `Confirmed · in ${days} days`, tone: 'live' };
}

/** What has happened and what comes next. One colour: filled = done, hollow = to come. */
function steps(b, now) {
    const at = (d) => new Date(d) <= now;
    const created = b.createdAt ? long(b.createdAt) : null;
    if (b.status === 'cancelled') {
        const out = [{ t: 'Booked', d: created, done: true }, { t: b.cancelledBy === 'host' ? 'Cancelled by the host' : b.cancelledBy === 'system' ? 'Cancelled automatically' : 'You cancelled', d: b.updatedAt ? long(b.updatedAt) : null, done: true }];
        if (b.refund?.status) out.push({ t: b.refund.status === 'done' ? `Refund of ${formatINR(b.refund.amount)} sent` : `Refund of ${formatINR(b.refund.amount)} in progress`, d: 'To your original payment method. Banks usually take 3–5 working days.', done: b.refund.status === 'done' });
        else out.push({ t: 'Nothing was charged', d: null, done: true });
        return out;
    }
    return [
        { t: 'Held for you', d: created, done: true },
        { t: b.status === 'confirmed' ? 'Paid and confirmed' : 'Pay to confirm', d: b.status === 'confirmed' ? 'Emails sent to you and the host.' : 'Dates are released if the hold runs out.', done: b.status === 'confirmed' },
        { t: 'Check in', d: `${long(b.startDate)}, after 2 pm`, done: b.status === 'confirmed' && at(b.startDate) },
        { t: 'Check out', d: `${long(b.endDate)}, by 11 am`, done: b.status === 'confirmed' && at(b.endDate) },
    ];
}

function Timeline({ items }) {
    return (
        <ol className="relative">
            {items.map((s, i) => (
                <li key={s.t} className="relative flex gap-4 pb-6 last:pb-0">
                    {i < items.length - 1 && <span aria-hidden className={`absolute left-[9px] top-6 h-[calc(100%-1.25rem)] w-px ${s.done && items[i + 1].done ? 'bg-forest-700' : 'bg-ink/15'}`} />}
                    <span aria-hidden className={`relative mt-0.5 grid h-[19px] w-[19px] shrink-0 place-items-center rounded-full border ${s.done ? 'border-forest-800 bg-forest-800 text-white' : 'border-ink/25 bg-white'}`}>
                        {s.done && <FiCheck size={11} strokeWidth={3} />}
                    </span>
                    <div className="min-w-0">
                        <p className={`text-[15px] font-medium ${s.done ? 'text-ink' : 'text-ink-soft'}`}>{s.t}<span className="sr-only">{s.done ? ' (done)' : ' (to come)'}</span></p>
                        {s.d && <p className="mt-0.5 text-sm text-ink-muted">{s.d}</p>}
                    </div>
                </li>
            ))}
        </ol>
    );
}

function Copy({ text }) {
    const [ok, setOk] = useState(false);
    return (
        <button type="button" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink print:hidden" onClick={() => navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>
            {ok ? <><FiCheck size={14} /> Copied</> : <><FiCopy size={14} /> Copy</>}
        </button>
    );
}

export default function BookingDetails() {
    const { id } = useParams();
    const api = useApi(`/booking/${id}`);
    const now = useNow(1000);
    const [booking, setBooking] = useState(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [checkin, setCheckin] = useState(null);

    useEffect(() => {
        let live = true;
        api(`/bookings/${id}`).then((b) => live && setBooking(b)).catch((e) => live && setError(e.message));
        api(`/checkin/${id}`).then((c) => live && setCheckin(c)).catch(() => {});
        return () => { live = false; };
    }, [api, id]);

    const reload = () => api(`/bookings/${id}`).then(setBooking).catch(() => {});
    const onCancelled = (_id, refunded, wasConfirmed) => {
        setNotice(refunded ? 'Cancelled. Your refund has started and a confirmation email is on its way.' : wasConfirmed ? 'Cancelled. A confirmation email is on its way.' : 'Hold released. Nothing was charged.');
        reload();
    };

    if (error) {
        return (
            <main className="container-page pb-24 pt-28">
                <h1 className="font-display text-3xl">We couldn’t open this trip</h1>
                <p className="mt-2 text-ink-soft">{error === 'Not authorized' ? 'This booking belongs to a different account.' : error}</p>
                <Link to="/my-bookings" className="btn-secondary mt-6 inline-flex">Back to Trips</Link>
            </main>
        );
    }
    if (!booking) {
        return (
            <main className="container-page pb-24 pt-28" aria-busy="true">
                <div className="h-4 w-24 animate-pulse rounded bg-sand-100" />
                <div className="mt-4 h-10 w-2/3 animate-pulse rounded bg-sand-100" />
                <div className="mt-8 aspect-[16/9] w-full animate-pulse rounded-xl bg-sand-100 lg:w-2/3" />
            </main>
        );
    }

    const l = booking.listing || {};
    const host = l.owner || {};
    const st = statusOf(booking, now);
    const n = nights(booking);
    const perNight = Math.round((booking.price || 0) / n);
    const refNo = String(booking._id).slice(-8).toUpperCase();
    const canCancel = booking.status === 'pending' || (booking.status === 'confirmed' && new Date(booking.endDate) > now);
    const mm = st.left != null ? `${Math.floor(st.left / 60000)}:${String(Math.floor((st.left % 60000) / 1000)).padStart(2, '0')}` : null;
    const tags = (l.tags || []).slice(0, 8);

    return (
        <>
            <Seo title={`${l.title || 'Trip'} · Trips`} />
            <main className="pb-24 pt-24 sm:pt-28">
                <div className="container-page">
                    <Link to="/my-bookings" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink print:hidden"><FiArrowLeft size={14} /> Trips</Link>

                    <header className="mt-5 max-w-3xl">
                        <p className={`eyebrow ${st.tone === 'live' ? 'text-forest-700' : st.tone === 'hold' ? 'text-clay-700' : 'text-ink-muted'}`}>{st.label}</p>
                        <h1 className="mt-2 font-display text-[2rem] font-medium leading-[1.1] sm:text-[2.6rem]">{l.title}</h1>
                        <p className="mt-2 text-[15px] text-ink-soft">{place(l)}</p>
                    </header>

                    {notice && <p role="status" className="mt-6 rounded-lg border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">{notice}</p>}

                    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
                        <div className="min-w-0 space-y-10">
                            {checkin?.role === 'guest' && checkin.instructions?.state === 'open' && (
                                <section aria-labelledby="arrive" className="rounded-xl border border-forest-200 bg-forest-50 p-5 sm:p-6">
                                    <h2 id="arrive" className="flex items-center gap-2 font-display text-[1.3rem] font-medium text-forest-900"><FiKey size={18} /> How to get in</h2>
                                    <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-forest-900">{checkin.instructions.text}</p>
                                    <p className="mt-4 text-[13px] text-forest-800">Only for you and your group. Please don’t share it.</p>
                                </section>
                            )}
                            <div className="aspect-[16/9] overflow-hidden rounded-xl bg-sand-100">
                                <Photo listing={l} />
                            </div>

                            {/* One panel, equal cells: the tiles can't drift out of line. */}
                            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 sm:grid-cols-4">
                                {[
                                    ['Check-in', fmt(booking.startDate, { weekday: 'short' }), 'after 2 pm'],
                                    ['Checkout', fmt(booking.endDate, { weekday: 'short' }), 'by 11 am'],
                                    ['Stay', `${n} night${n > 1 ? 's' : ''}`, what(booking)],
                                    [booking.status === 'confirmed' ? 'Paid' : booking.status === 'pending' ? 'To pay' : 'Total', formatINR(booking.price), `${formatINR(perNight)} a night`],
                                ].map(([k, v, sub]) => (
                                    <div key={k} className="bg-white p-4 sm:p-5">
                                        <dt className="text-[13px] text-ink-muted">{k}</dt>
                                        <dd className="mt-1 font-medium text-ink num">{v}</dd>
                                        <dd className="text-[13px] text-ink-muted">{sub}</dd>
                                    </div>
                                ))}
                            </dl>

                            <section aria-labelledby="timeline">
                                <h2 id="timeline" className="font-display text-[1.4rem] font-medium">{booking.status === 'cancelled' ? 'What happened' : 'Your trip, step by step'}</h2>
                                <div className="mt-5"><Timeline items={steps(booking, now)} /></div>
                            </section>

                            <section aria-labelledby="home" className="border-t border-ink/10 pt-10">
                                <h2 id="home" className="font-display text-[1.4rem] font-medium">The home</h2>
                                {l.description && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">{l.description}</p>}
                                {l.location && <p className="mt-4 text-sm text-ink-muted">{l.location}</p>}
                                {tags.length > 0 && (
                                    <ul className="mt-4 flex flex-wrap gap-2">
                                        {tags.map((t) => <li key={t} className="rounded-md border border-ink/15 bg-white px-2.5 py-1 text-[13px] capitalize text-ink-soft">{t}</li>)}
                                    </ul>
                                )}
                                <Link to={`/listing/${l._id}`} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-forest-800 underline-offset-4 hover:underline print:hidden">See the listing <FiArrowRight size={14} /></Link>
                            </section>
                        </div>

                        <aside className="space-y-4 lg:sticky lg:top-24">
                            {booking.status === 'pending' && st.left !== 0 && (
                                <div className="rounded-xl border border-clay-200 bg-clay-50 p-5 print:hidden">
                                    <p className="flex items-center gap-2 text-sm text-clay-800"><FiClock size={15} /> Held for <span className="font-semibold num">{mm}</span></p>
                                    <Link to={`/checkout/${booking._id}`} className="btn-primary mt-4 w-full justify-center">Pay {formatINR(booking.price)}</Link>
                                </div>
                            )}

                            {checkin?.role === 'guest' && booking.status === 'confirmed' && new Date(booking.endDate) > now && (
                                <div className={`rounded-xl border p-5 print:hidden ${checkin.checkIn.status === 'changes_requested' ? 'border-clay-200 bg-clay-50' : 'border-ink/10 bg-white'}`}>
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="font-medium">Pre check-in</p>
                                        <StatusChip status={checkin.checkIn.status} />
                                    </div>
                                    <p className="mt-2 text-sm text-ink-soft">
                                        {{
                                            approved: checkin.instructions?.state === 'later' ? 'Approved. How to get in appears here on the morning of check-in.' : 'Approved. Bring the same IDs with you.',
                                            submitted: 'Your host is checking your IDs. You’ll get an email when they’re approved.',
                                            changes_requested: `Your host asked: “${checkin.checkIn.reviewNote || 'Please send a new photo.'}”`,
                                        }[checkin.checkIn.status] || 'Add everyone’s ID now and your host can clear you before you arrive. Two minutes.'}
                                    </p>
                                    {checkin.checkIn.status !== 'approved' && (
                                        <Link to={`/booking/${booking._id}/check-in`} className={`mt-4 w-full justify-center ${checkin.checkIn.status === 'not_started' ? 'btn-primary' : checkin.checkIn.status === 'changes_requested' ? 'btn-accent' : 'btn-secondary'}`}>
                                            {{ submitted: 'See what you sent', changes_requested: 'Update your ID' }[checkin.checkIn.status] || 'Start pre check-in'}
                                        </Link>
                                    )}
                                </div>
                            )}

                            <div className="rounded-xl border border-ink/10 bg-white p-5">
                                <dl className="space-y-3 text-sm">
                                    <div className="flex items-baseline justify-between gap-4"><dt className="text-ink-muted">{formatINR(perNight)} × {n} night{n > 1 ? 's' : ''}</dt><dd className="num">{formatINR(booking.price)}</dd></div>
                                    <div className="flex items-baseline justify-between gap-4 border-t border-ink/10 pt-3 text-[15px] font-semibold"><dt>Total</dt><dd className="num">{formatINR(booking.price)}</dd></div>
                                    {booking.refund?.status && (
                                        <div className="flex items-baseline justify-between gap-4 text-forest-800"><dt>{booking.refund.status === 'done' ? 'Refunded' : 'Refund in progress'}</dt><dd className="num">{formatINR(booking.refund.amount)}</dd></div>
                                    )}
                                </dl>
                                <div className="mt-5 flex items-center justify-between gap-3 border-t border-ink/10 pt-4">
                                    <div>
                                        <p className="text-[13px] text-ink-muted">Booking ref</p>
                                        <p className="font-mono text-sm tracking-wide">{refNo}</p>
                                    </div>
                                    <Copy text={refNo} />
                                </div>
                            </div>

                            {host.name && (
                                <div className="rounded-xl border border-ink/10 bg-white p-5">
                                    <p className="text-[13px] text-ink-muted">Your host</p>
                                    <div className="mt-2 flex items-center gap-3">
                                        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest-900 font-medium text-white">{host.name[0]?.toUpperCase()}</span>
                                        <div className="min-w-0">
                                            <p className="font-medium">{host.name}</p>
                                            {host.email ? <a href={`mailto:${host.email}`} className="block truncate text-sm text-forest-800 hover:underline">{host.email}</a> : <p className="text-sm text-ink-muted">Contact details appear once you’ve paid.</p>}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="space-y-3 rounded-xl border border-ink/10 bg-white p-5 print:hidden">
                                <div className="flex flex-wrap gap-2">
                                    <Link to={`/listing/${l._id}`} className="btn-secondary flex-1 justify-center">View the home</Link>
                                    <button type="button" onClick={() => window.print()} className="btn-secondary justify-center" aria-label="Print trip details"><FiPrinter size={15} /></button>
                                </div>
                                {canCancel && <div className="pt-1"><CancelControl booking={booking} api={api} onCancelled={onCancelled} /></div>}
                            </div>

                            <p className="px-1 text-sm text-ink-muted print:hidden">
                                Something not right? <Link to={`/contact?topic=${booking.status === 'cancelled' || booking.refund ? 'payment' : 'booking'}&ref=${refNo}`} className="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">Write to us</Link> with this booking attached. A person replies within two working days.
                            </p>
                        </aside>
                    </div>
                </div>
            </main>
        </>
    );
}
