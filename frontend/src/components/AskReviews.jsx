import { useState } from 'react';
import { FiArrowUp, FiStar, FiAlertCircle } from 'react-icons/fi';
import { aiService } from '../services/aiService';

const PRESETS = ['Is it quiet at night?', 'How is the wifi for work?', 'Is it good for families?', 'How clean is it?'];

/** "Ask the reviews": grounded Q&A over this stay's guest reviews, with citations. */
export default function AskReviews({ listingId }) {
    const [question, setQuestion] = useState('');
    const [state, setState] = useState({ status: 'idle' });

    const ask = async (q) => {
        const text = (q ?? question).trim();
        if (text.length < 3) return;
        setQuestion(text);
        setState({ status: 'loading' });
        try {
            const data = await aiService.askReviews(listingId, text);
            setState({ status: 'done', data });
        } catch (err) {
            setState({ status: 'error', error: err.message });
        }
    };

    const renderAnswer = (text, sources) =>
        text.split(/(\[\d+\])/g).map((part, i) => {
            const m = part.match(/^\[(\d+)\]$/);
            if (!m || !sources[Number(m[1]) - 1]) return <span key={i}>{part}</span>;
            return (
                <a key={i} href={`#src-${m[1]}`} className="align-super text-[11px] font-semibold text-forest-800 hover:underline">
                    [{m[1]}]
                </a>
            );
        });

    return (
        <div aria-labelledby="ask-reviews-title">
            <h3 id="ask-reviews-title" className="text-[15px] font-medium">Ask past guests</h3>
            <p className="mt-0.5 text-sm text-ink-muted">Answers are pulled from what guests wrote, with the reviews quoted.</p>

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    ask();
                }}
                className="mt-3 flex gap-2"
            >
                <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Is parking easy to find?"
                    maxLength={300}
                    aria-label="Ask a question about this stay"
                    className="input min-w-0 flex-1"
                />
                <button disabled={state.status === 'loading' || question.trim().length < 3} className="btn-secondary shrink-0">
                    {state.status === 'loading' ? 'Searching…' : 'Ask'}
                </button>
            </form>

            <p className="mt-2 text-[13px] text-ink-muted">
                Try:{' '}
                {PRESETS.map((p, i) => (
                    <span key={p}>
                        <button type="button" onClick={() => ask(p)} disabled={state.status === 'loading'} className="underline decoration-ink/25 underline-offset-2 hover:text-ink hover:decoration-ink">{p}</button>
                        {i < PRESETS.length - 1 && ' · '}
                    </span>
                ))}
            </p>

            {state.status === 'loading' && (
                <div className="mt-5 space-y-2">
                    <div className="skeleton h-3.5 w-11/12" />
                    <div className="skeleton h-3.5 w-8/12" />
                </div>
            )}
            {state.status === 'error' && (
                <p role="alert" className="mt-5 flex items-center gap-2 text-sm text-red-700"><FiAlertCircle /> {state.error}</p>
            )}
            {state.status === 'done' && (
                <div className="mt-5 border-l-2 border-ink/15 pl-4">
                    <p className="text-[15px] leading-relaxed text-ink">{renderAnswer(state.data.answer, state.data.sources)}</p>
                    {state.data.sources.length > 0 && (
                        <ol className="mt-4 space-y-2">
                            {state.data.sources.map((s) => (
                                <li key={s.n} id={`src-${s.n}`} className="flex gap-3 text-sm target:bg-sand-100">
                                    <span className="w-5 shrink-0 text-xs font-semibold text-ink-muted num">[{s.n}]</span>
                                    <div className="min-w-0">
                                        <p className="text-ink-soft">“{s.excerpt}”</p>
                                        <p className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                                            {s.author}
                                            {s.rating && <span className="flex items-center gap-0.5"><FiStar className="fill-current" size={10} /> {s.rating}</span>}
                                            {s.date && <span>· {new Date(s.date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    )}
                    <p className="mt-3 text-[11px] text-ink-muted">
                        {state.data.mode === 'ai' ? 'Answer written by Claude from the sources above.' : 'Answer assembled directly from matching reviews.'} Searched {state.data.reviewsSearched} review{state.data.reviewsSearched === 1 ? '' : 's'} in {state.data.meta.timings.totalMs} ms.
                    </p>
                </div>
            )}
        </div>
    );
}
