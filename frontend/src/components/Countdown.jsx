import { useEffect, useState } from 'react';

/** mm:ss until a moment, ticking every second. */
export default function Countdown({ until, expired = 'expired' }) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    const ms = new Date(until).getTime() - now;
    if (ms <= 0) return <span>{expired}</span>;
    return <span className="tabular-nums">{Math.floor(ms / 60000)}:{String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}</span>;
}
