import { useEffect, useRef, useState } from 'react';
import { HiSparkles } from 'react-icons/hi2';
import { FiArrowUp } from 'react-icons/fi';

const ROTATING = [
    'A quiet 2-bedroom in Bangalore under ₹6,000…',
    'Eco-friendly stay with great reviews…',
    'Sea view apartment in Chennai…',
    'Somewhere with fast wifi for remote work…',
];

/** Natural-language prompt box used by the home hero and the concierge page. */
export default function AskBar({ initial = '', onSubmit, loading = false, size = 'lg', autoFocus = false, dark = false }) {
    const [value, setValue] = useState(initial);
    const [placeholderIdx, setPlaceholderIdx] = useState(0);
    const inputRef = useRef(null);

    useEffect(() => setValue(initial), [initial]);
    useEffect(() => {
        const t = setInterval(() => setPlaceholderIdx((i) => (i + 1) % ROTATING.length), 3500);
        return () => clearInterval(t);
    }, []);

    const submit = (e) => {
        e.preventDefault();
        const q = value.trim();
        if (q.length >= 2 && !loading) onSubmit(q);
    };

    const big = size === 'lg';
    return (
        <form onSubmit={submit} role="search" className={`group relative flex items-center rounded-full ${dark ? 'bg-white/95 shadow-lift' : 'border border-ink/10 bg-white shadow-soft'} transition focus-within:ring-4 focus-within:ring-forest-500/15 ${big ? 'p-2' : 'p-1.5'}`}>
            <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-clay-400 to-clay-600 text-white ${big ? 'ml-1 h-10 w-10' : 'ml-0.5 h-8 w-8'}`}>
                <HiSparkles size={big ? 18 : 15} />
            </span>
            <input
                ref={inputRef}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={ROTATING[placeholderIdx]}
                aria-label="Describe the stay you're looking for"
                maxLength={300}
                autoFocus={autoFocus}
                className={`min-w-0 flex-1 bg-transparent px-4 text-ink outline-none focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-ink-muted ${big ? 'py-3 text-base sm:text-lg' : 'py-2 text-[15px]'}`}
            />
            <button
                type="submit"
                disabled={loading || value.trim().length < 2}
                className={`grid shrink-0 place-items-center rounded-full bg-forest-800 text-white transition hover:bg-forest-900 disabled:bg-ink/15 ${big ? 'h-12 w-12' : 'h-10 w-10'}`}
                aria-label="Ask"
            >
                {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <FiArrowUp size={big ? 20 : 18} />}
            </button>
        </form>
    );
}
