import { useState } from 'react';
import { HiSparkles } from 'react-icons/hi2';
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
                <a key={i} href={`#src-${m[1]}`} className="mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-md bg-forest-100 px-1 text-[11px] font-bold text-forest-800 hover:bg-forest-700 hover:text-white">
                    {m[1]}
                </a>
            );
        });

    return (
        <section className="card mb-6 p-6" aria-labelledby="ask-reviews-title">
            <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-clay-400 to-clay-600 text-white"><HiSparkles /></span>
                <div>
                    <h2 id="ask-reviews-title" className="font-display text-xl font-semibold">Ask the reviews</h2>
                    <p className="text-sm text-ink-muted">Answers come only from what past guests wrote, with sources.</p>
                </div>
            </div>

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    ask();
                }}
                className="mt-5 flex items-center gap-2 rounded-full border border-ink/10 bg-sand-50 p-1.5 focus-within:border-forest-400 focus-within:ring-4 focus-within:ring-forest-500/10"
            >
                <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="e.g. Is parking easy to find?"
                    maxLength={300}
                    aria-label="Ask a question about this stay"
                    className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm outline-none placeholder:text-ink-muted"
                />
                <button disabled={state.status === 'loading' || question.trim().length < 3} className="grid h-9 w-9 place-items-center rounded-full bg-forest-800 text-white disabled:bg-ink/15" aria-label="Ask">
                    {state.status === 'loading' ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <FiArrowUp />}
                </button>
            </form>

            <div className="mt-3 flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                    <button key={p} onClick={() => ask(p)} className="chip" disabled={state.status === 'loading'}>{p}</button>
                ))}
            </div>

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
                <div className="mt-5 animate-fade-up">
                    <p className="text-[15px] leading-relaxed text-ink">{renderAnswer(state.data.answer, state.data.sources)}</p>
                    {state.data.sources.length > 0 && (
                        <ol className="mt-4 space-y-2">
                            {state.data.sources.map((s) => (
                                <li key={s.n} id={`src-${s.n}`} className="flex gap-3 rounded-2xl bg-sand-50 p-3 text-sm target:ring-2 target:ring-forest-400">
                                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-white text-xs font-bold text-forest-800 ring-1 ring-ink/10">{s.n}</span>
                                    <div className="min-w-0">
                                        <p className="text-ink-soft">“{s.excerpt}”</p>
                                        <p className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                                            {s.author}
                                            {s.rating && <span className="flex items-center gap-0.5"><FiStar className="fill-current text-clay-500" size={10} /> {s.rating}</span>}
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
        </section>
    );
}
