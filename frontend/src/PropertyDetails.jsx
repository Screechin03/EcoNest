import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FiStar, FiX, FiChevronLeft, FiChevronRight, FiGrid } from 'react-icons/fi';
import { DateRange } from 'react-date-range';
import 'react-date-range/dist/styles.css';
import 'react-date-range/dist/theme/default.css';
import { MapContainer, TileLayer, Marker } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import CoLivingPanel from './components/CoLivingPanel';
import { RadarJoin } from './components/StayRadar';
import ReviewsModal from './components/ReviewsModal';
import AddReviewForm from './components/AddReviewForm';
import StayInsights from './components/StayInsights';
import FidelityScore from './components/FidelityScore';
import AskReviews from './components/AskReviews';
import Seo from './components/Seo';
import { API_URL, SITE_URL } from './config';
import { coordsOf, CITY_COORDS } from './utils/geo';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const iso = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const short = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const nightsBetween = (a, b) => Math.max(0, Math.round((new Date(iso(b)) - new Date(iso(a))) / 86_400_000));

function Gallery({ images = [], title, onOpen }) {
    if (!images.length) return <div className="h-[min(56vh,460px)] w-full rounded-lg bg-sand-100" />;
    if (images.length < 3) {
        return (
            <button type="button" onClick={() => onOpen(0)} className="block w-full overflow-hidden rounded-lg">
                <img src={images[0]} alt={title} className="h-[min(56vh,460px)] w-full object-cover" />
            </button>
        );
    }
    return (
        <div className="relative grid h-[min(56vh,460px)] grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-lg">
            {images.slice(0, 5).map((src, i) => (
                <button
                    key={src + i}
                    type="button"
                    onClick={() => onOpen(i)}
                    className={`group relative overflow-hidden ${i === 0 ? 'col-span-4 row-span-2 sm:col-span-2' : 'hidden sm:block'} ${images.length < 5 && i === 2 ? 'sm:row-span-1' : ''}`}
                >
                    <img src={src} alt={i === 0 ? title : ''} className="h-full w-full object-cover transition duration-300 group-hover:brightness-95" loading={i === 0 ? 'eager' : 'lazy'} />
                </button>
            ))}
            <button type="button" onClick={() => onOpen(0)} className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-md border border-ink/20 bg-white px-3 py-1.5 text-sm font-medium text-ink">
                <FiGrid size={14} /> All photos
            </button>
        </div>
    );
}

function Lightbox({ images, index, onClose, onIndex }) {
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowRight') onIndex((index + 1) % images.length);
            if (e.key === 'ArrowLeft') onIndex((index - 1 + images.length) % images.length);
        };
        document.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
    }, [index, images.length, onClose, onIndex]);
    return (
        <div className="fixed inset-0 z-[2000] flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Photos">
            <div className="flex items-center justify-between px-5 py-4 text-sm text-white/80">
                <span className="num">{index + 1} / {images.length}</span>
                <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center text-white" aria-label="Close"><FiX size={20} /></button>
            </div>
            <div className="relative flex flex-1 items-center justify-center px-14 pb-10">
                <img src={images[index]} alt="" className="max-h-full max-w-full object-contain" />
                <button type="button" onClick={() => onIndex((index - 1 + images.length) % images.length)} className="absolute left-3 grid h-10 w-10 place-items-center text-white/80 hover:text-white" aria-label="Previous"><FiChevronLeft size={26} /></button>
                <button type="button" onClick={() => onIndex((index + 1) % images.length)} className="absolute right-3 grid h-10 w-10 place-items-center text-white/80 hover:text-white" aria-label="Next"><FiChevronRight size={26} /></button>
            </div>
        </div>
    );
}

/** Sticky reservation panel: dates, guests, live availability, price, then Reserve or the waitlist. */
function BookingPanel({ property, stay, setStay, reviewStats, onBooked }) {
    const navigate = useNavigate();
    const [pickerOpen, setPickerOpen] = useState(false);
    const [avail, setAvail] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pickerRef = useRef(null);
    const nights = nightsBetween(stay.start, stay.end);
    const maxGuests = Math.max(2, (property.beds || 1) * 2);

    useEffect(() => {
        if (!nights) return undefined;
        let live = true;
        setAvail(null);
        fetch(`${API_URL}/bookings/availability/${property._id}?start=${iso(stay.start)}&end=${iso(stay.end)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => live && setAvail(d))
            .catch(() => {});
        return () => { live = false; };
    }, [property._id, stay.start, stay.end, nights]);

    useEffect(() => {
        if (!pickerOpen) return undefined;
        const onDown = (e) => { if (pickerRef.current && !pickerRef.current.contains(e.target)) setPickerOpen(false); };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [pickerOpen]);

    const taken = avail && !avail.entireAvailable;
    const total = avail?.quotes?.entire?.total ?? nights * property.price;

    const reserve = async () => {
        setError('');
        const token = localStorage.getItem('token');
        if (!token) return navigate('/login', { state: { from: `/listing/${property._id}` } });
        setBusy(true);
        try {
            const res = await fetch(`${API_URL}/bookings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ listing: property._id, startDate: iso(stay.start), endDate: iso(stay.end), guests: stay.guests }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (data.code === 'unavailable') setAvail((a) => ({ ...(a || {}), entireAvailable: false }));
                throw new Error(data.error || data.errors?.[0]?.msg || 'Could not reserve these dates');
            }
            onBooked?.();
            navigate(`/checkout/${data.booking._id}`);
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };

    return (
        <div className="rounded-xl border border-ink/10 bg-white p-6 shadow-lift">
            <div className="flex items-baseline justify-between">
                <p><span className="font-display text-[1.75rem] font-medium num">{inr(property.price)}</span> <span className="text-ink-muted">night</span></p>
                {reviewStats?.totalReviews > 0 && (
                    <p className="flex items-center gap-1 text-sm text-ink-soft"><FiStar size={13} className="fill-ink text-ink" /> {Number(reviewStats.averageRating).toFixed(1)}</p>
                )}
            </div>

            <div className="relative mt-5" ref={pickerRef}>
                <div className="grid grid-cols-2 rounded-lg border border-ink/20">
                    <button type="button" onClick={() => setPickerOpen((o) => !o)} className="border-r border-ink/20 px-3 py-2.5 text-left">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink">Check-in</span>
                        <span className="text-sm text-ink-soft">{short(stay.start)}</span>
                    </button>
                    <button type="button" onClick={() => setPickerOpen((o) => !o)} className="px-3 py-2.5 text-left">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink">Checkout</span>
                        <span className="text-sm text-ink-soft">{short(stay.end)}</span>
                    </button>
                    <label className="col-span-2 border-t border-ink/20 px-3 py-2.5">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink">Guests</span>
                        <select value={stay.guests} onChange={(e) => setStay((s) => ({ ...s, guests: Number(e.target.value) }))} className="w-full bg-transparent text-sm text-ink-soft outline-none">
                            {Array.from({ length: maxGuests }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} guest{n > 1 ? 's' : ''}</option>)}
                        </select>
                    </label>
                </div>
                {pickerOpen && (
                    <div className="absolute right-0 top-full z-30 mt-2 rounded-lg border border-ink/10 bg-white p-2 shadow-lift">
                        <DateRange
                            ranges={[{ startDate: stay.start, endDate: stay.end, key: 'selection' }]}
                            minDate={new Date()}
                            onChange={({ selection }) => setStay((s) => ({ ...s, start: selection.startDate, end: selection.endDate }))}
                            rangeColors={['#1B3B2D']}
                            showDateDisplay={false}
                            moveRangeOnFirstSelection={false}
                        />
                        <div className="flex justify-end border-t border-ink/10 px-2 pt-2">
                            <button type="button" onClick={() => setPickerOpen(false)} className="btn-ghost py-1.5">Done</button>
                        </div>
                    </div>
                )}
            </div>

            {!nights ? (
                <p className="mt-5 text-sm text-ink-soft">Choose a checkout date to see the price.</p>
            ) : taken ? (
                <div className="mt-5">
                    <p className="text-sm font-medium text-ink">Booked for these dates.</p>
                    {avail?.coLiving && avail.roomsFree > 0 && (
                        <p className="mt-1 text-sm text-ink-soft">
                            {avail.roomsFree} of {avail.totalRooms} rooms are still free. <a href="#coliving" className="link">Book a room instead</a>
                        </p>
                    )}
                    <RadarJoin listing={property} startDate={stay.start} endDate={stay.end} className="mt-4 border-t border-ink/10 pt-4" />
                </div>
            ) : (
                <>
                    <button type="button" onClick={reserve} disabled={busy || !avail} className="btn-primary btn-lg mt-5 w-full">
                        {busy ? 'Reserving…' : 'Reserve'}
                    </button>
                    <p className="mt-2 text-center text-[13px] text-ink-muted">You won’t be charged until checkout.</p>
                    <dl className="mt-5 space-y-2 text-[15px]">
                        <div className="flex justify-between text-ink-soft"><dt>{inr(property.price)} × {nights} night{nights > 1 ? 's' : ''}</dt><dd className="num">{inr(total)}</dd></div>
                        <div className="flex justify-between border-t border-ink/10 pt-3 font-semibold text-ink"><dt>Total</dt><dd className="num">{inr(total)}</dd></div>
                    </dl>
                </>
            )}
            {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
        </div>
    );
}

const PropertyDetails = () => {
    const { id } = useParams();
    const [property, setProperty] = useState(null);
    const [hostProperties, setHostProperties] = useState([]);
    const [userBookings, setUserBookings] = useState([]);
    const [error, setError] = useState('');
    const [reviewStats, setReviewStats] = useState(null);
    const [showReviews, setShowReviews] = useState(false);
    const [photo, setPhoto] = useState(null);
    const [stay, setStay] = useState(() => {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const end = new Date(start); end.setDate(end.getDate() + 1);
        return { start, end, guests: 1 };
    });

    useEffect(() => {
        let live = true;
        setProperty(null);
        (async () => {
            try {
                const res = await fetch(`${API_URL}/listings/${id}`);
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'This stay could not be loaded');
                const listing = data.listing || data;
                if (!live) return;
                setProperty(listing);
                if (listing.owner?._id) {
                    const h = await fetch(`${API_URL}/listings/host/${listing.owner._id}?excludePropertyId=${id}`);
                    if (h.ok && live) setHostProperties(await h.json());
                }
            } catch (err) {
                if (live) setError(err.message);
            }
        })();
        fetch(`${API_URL}/reviews/listing/${id}?limit=1`).then((r) => (r.ok ? r.json() : null)).then((d) => live && d && setReviewStats(d.stats)).catch(() => {});
        const token = localStorage.getItem('token');
        if (token) {
            fetch(`${API_URL}/bookings`, { headers: { Authorization: `Bearer ${token}` } })
                .then((r) => (r.ok ? r.json() : []))
                .then((list) => live && setUserBookings((Array.isArray(list) ? list : []).filter((b) => b.listing?._id === id)))
                .catch(() => {});
        }
        return () => { live = false; };
    }, [id]);

    const coords = useMemo(() => (property && coordsOf(property)) || CITY_COORDS.mumbai, [property]);

    if (error) {
        return (
            <main className="container-page max-w-3xl pb-24 pt-28">
                <h1 className="page-title">We couldn’t open this stay</h1>
                <p className="page-lede">{error}</p>
                <Link to="/bookings" className="btn-secondary mt-6">Back to stays</Link>
            </main>
        );
    }

    if (!property) {
        return (
            <main className="container-page pb-24 pt-24" aria-busy="true">
                <div className="skeleton h-9 w-2/3 max-w-xl" />
                <div className="skeleton mt-3 h-4 w-60" />
                <div className="skeleton mt-6 h-[min(56vh,460px)] w-full" />
            </main>
        );
    }

    const images = property.images || [];
    const host = property.owner || {};
    const place = [property.area, property.city].filter(Boolean).join(', ') || property.location;
    const facts = [
        `${property.beds || 1} bedroom${(property.beds || 1) > 1 ? 's' : ''}`,
        `${property.baths || 1} bath${(property.baths || 1) > 1 ? 's' : ''}`,
        property.area_size,
    ].filter(Boolean);

    return (
        <>
            <Seo
                title={`${property.title}${property.city ? ` in ${property.city}` : ''}`}
                description={`${property.title}: ${property.beds ?? 1}-bedroom stay in ${property.location}. ₹${Number(property.price).toLocaleString('en-IN')}/night. ${(property.description || '').slice(0, 110)}`}
                image={images[0]?.startsWith('http') ? images[0] : `${SITE_URL}${images[0] || '/listing1.png'}`}
                type="product"
                jsonLd={{
                    '@context': 'https://schema.org',
                    '@type': 'VacationRental',
                    name: property.title,
                    description: property.description,
                    image: images,
                    address: { '@type': 'PostalAddress', streetAddress: property.location, addressLocality: property.city, addressRegion: property.state, postalCode: property.pincode, addressCountry: 'IN' },
                    containsPlace: { '@type': 'Accommodation', numberOfBedrooms: property.beds, numberOfBathroomsTotal: property.baths },
                    ...(reviewStats?.totalReviews ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(reviewStats.averageRating).toFixed(1), reviewCount: reviewStats.totalReviews } } : {}),
                    offers: { '@type': 'Offer', price: property.price, priceCurrency: 'INR', unitText: 'night' },
                }}
            />

            <main className="container-page pb-24 pt-24">
                <nav className="text-[13px] text-ink-muted" aria-label="Breadcrumb">
                    <Link to="/bookings" className="hover:text-ink">Stays</Link>
                    {property.city && <> <span className="mx-1.5">/</span><Link to={`/bookings?city=${encodeURIComponent(property.city)}`} className="hover:text-ink">{property.city}</Link></>}
                </nav>
                <h1 className="mt-2 font-display text-[2rem] font-medium leading-tight sm:text-[2.5rem]">{property.title}</h1>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[15px] text-ink-soft">
                    {reviewStats?.totalReviews > 0 && (
                        <>
                            <span className="inline-flex items-center gap-1 text-ink"><FiStar size={14} className="fill-ink" /> {Number(reviewStats.averageRating).toFixed(1)}</span>
                            <button type="button" onClick={() => setShowReviews(true)} className="underline decoration-ink/25 underline-offset-4 hover:decoration-ink">{reviewStats.totalReviews} review{reviewStats.totalReviews > 1 ? 's' : ''}</button>
                            <span aria-hidden="true">·</span>
                        </>
                    )}
                    <span>{place}</span>
                </p>

                <div className="mt-6"><Gallery images={images} title={property.title} onOpen={setPhoto} /></div>

                <div className="mt-12 grid gap-14 lg:grid-cols-[minmax(0,1fr)_380px]">
                    <div className="min-w-0">
                        <section className="flex items-center justify-between gap-6 border-b border-ink/10 pb-8">
                            <div>
                                <h2 className="text-[22px] font-semibold tracking-tight">Entire home hosted by {host.name || 'a local host'}</h2>
                                <p className="mt-1 text-ink-soft">{facts.join(' · ')}</p>
                            </div>
                            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-forest-900 text-lg font-medium text-white" aria-hidden="true">{(host.name || 'H')[0].toUpperCase()}</span>
                        </section>

                        {property.description && (
                            <section className="border-b border-ink/10 py-8">
                                <p className="max-w-prose whitespace-pre-line text-[16px] leading-relaxed text-ink">{property.description}</p>
                            </section>
                        )}

                        {property.tags?.length > 0 && (
                            <section className="border-b border-ink/10 py-8">
                                <h2 className="h-section">What this place is like</h2>
                                <ul className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2.5 text-[15px] text-ink-soft sm:grid-cols-3">
                                    {property.tags.map((t) => <li key={t} className="capitalize">{t}</li>)}
                                </ul>
                            </section>
                        )}

                        {property.coLiving?.enabled && property.beds > 1 && (
                            <section id="coliving" className="scroll-mt-24 border-b border-ink/10 py-8">
                                <CoLivingPanel listing={property} startDate={stay.start} endDate={stay.end} />
                            </section>
                        )}

                        <section id="fidelity" className="scroll-mt-24 border-b border-ink/10 py-8"><FidelityScore listingId={id} /></section>

                        <section className="border-b border-ink/10 py-8"><StayInsights listingId={id} /></section>

                        <section className="border-b border-ink/10 py-8">
                            <div className="flex flex-wrap items-baseline justify-between gap-3">
                                <h2 className="h-section">
                                    {reviewStats?.totalReviews
                                        ? <>Guest reviews <span className="font-normal text-ink-muted">· {Number(reviewStats.averageRating).toFixed(1)} from {reviewStats.totalReviews}</span></>
                                        : 'Guest reviews'}
                                </h2>
                                {reviewStats?.totalReviews > 0 && <button type="button" onClick={() => setShowReviews(true)} className="link text-sm">Read all reviews</button>}
                            </div>
                            <div className="mt-5"><AskReviews listingId={id} /></div>
                            <div className="mt-6">
                                <AddReviewForm listingId={property._id} userBookings={userBookings} onReviewAdded={() => setTimeout(() => window.location.reload(), 1800)} />
                            </div>
                        </section>

                        <section className="border-b border-ink/10 py-8">
                            <h2 className="h-section">Where you’ll be</h2>
                            <p className="mt-1 text-[15px] text-ink-soft">{property.location}</p>
                            <div className="map-quiet relative z-0 mt-5 h-80 overflow-hidden rounded-lg border border-ink/10">
                                <MapContainer center={coords} zoom={14} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
                                    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
                                    <Marker position={coords} />
                                </MapContainer>
                            </div>
                            <p className="mt-2 text-[13px] text-ink-muted">The map shows the neighbourhood. The exact address is shared after booking.</p>
                        </section>

                        <section className="py-8">
                            <h2 className="h-section">Your host</h2>
                            <div className="mt-4 flex items-center gap-4">
                                <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 text-lg font-medium text-white">{(host.name || 'H')[0].toUpperCase()}</span>
                                <div>
                                    <p className="font-medium">{host.name || 'Local host'}</p>
                                    <p className="text-sm text-ink-muted">
                                        Hosting since {new Date(host.createdAt || property.createdAt).getFullYear()} · {hostProperties.length + 1} place{hostProperties.length ? 's' : ''}
                                    </p>
                                </div>
                                {host.email && <a href={`mailto:${host.email}`} className="btn-secondary ml-auto">Message host</a>}
                            </div>
                            {hostProperties.length > 0 && (
                                <div className="mt-8">
                                    <p className="kicker">More from {host.name?.split(' ')[0] || 'this host'}</p>
                                    <ul className="mt-3 grid gap-5 sm:grid-cols-3">
                                        {hostProperties.slice(0, 3).map((h) => (
                                            <li key={h._id}>
                                                <Link to={`/listing/${h._id}`} className="group block">
                                                    {h.images?.[0] && <img src={h.images[0]} alt="" className="aspect-[4/3] w-full rounded-md object-cover transition group-hover:brightness-95" />}
                                                    <p className="mt-2 truncate text-sm font-medium">{h.title}</p>
                                                    <p className="text-sm text-ink-muted"><span className="num">{inr(h.price)}</span> night</p>
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </section>
                    </div>

                    <aside className="lg:pt-0">
                        <div className="lg:sticky lg:top-24">
                            <BookingPanel property={property} stay={stay} setStay={setStay} reviewStats={reviewStats} />
                        </div>
                    </aside>
                </div>
            </main>

            {photo !== null && <Lightbox images={images} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
            <ReviewsModal isOpen={showReviews} onClose={() => setShowReviews(false)} listingId={property._id} propertyTitle={property.title} />
        </>
    );
};

export default PropertyDetails;
