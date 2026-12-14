import { useEffect, useState } from 'react';
import { FiFileText } from 'react-icons/fi';
import { API_URL } from '../config';

/** Pieces shared by the guest's pre check-in page, the host's review page and Trips. */
export const ID_TYPES = [
    ['aadhaar_masked', 'Aadhaar (masked)'],
    ['passport', 'Passport'],
    ['driving_licence', 'Driving licence'],
    ['voter_id', 'Voter ID'],
];
export const idLabel = (t) => Object.fromEntries(ID_TYPES)[t] || 'ID';

export const CHECKIN_STATE = {
    not_started: { label: 'Not started', tone: 'muted' },
    submitted: { label: 'Waiting for host', tone: 'wait' },
    approved: { label: 'Approved', tone: 'ok' },
    changes_requested: { label: 'New photo needed', tone: 'warn' },
};

export function StatusChip({ status, host = false }) {
    const s = CHECKIN_STATE[status] || CHECKIN_STATE.not_started;
    const label = host && status === 'submitted' ? 'IDs to review' : host && status === 'not_started' ? 'No IDs yet' : host && status === 'changes_requested' ? 'Asked for a new photo' : s.label;
    const cls = { muted: 'bg-sand-100 text-ink-soft', wait: 'bg-clay-50 text-clay-800 ring-1 ring-clay-200', ok: 'bg-forest-50 text-forest-800 ring-1 ring-forest-200', warn: 'bg-clay-50 text-clay-800 ring-1 ring-clay-200' }[s.tone];
    return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium ${cls}`}>{label}</span>;
}

/**
 * An ID image from the API. Fetched with the session token and shown from a
 * local blob, so no link to the file exists outside this page.
 */
export function SecureImage({ path, alt, className = '' }) {
    const [state, setState] = useState({ url: '', type: '', error: '' });
    useEffect(() => {
        let url = '';
        let live = true;
        fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
            .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not load'); return r.blob(); })
            .then((b) => { if (!live) return; url = URL.createObjectURL(b); setState({ url, type: b.type, error: '' }); })
            .catch((e) => live && setState({ url: '', type: '', error: e.message }));
        return () => { live = false; if (url) URL.revokeObjectURL(url); };
    }, [path]);
    if (state.error) return <div className={`grid place-items-center bg-sand-100 p-4 text-center text-sm text-ink-muted ${className}`}>{state.error}</div>;
    if (!state.url) return <div className={`animate-pulse bg-sand-100 ${className}`} />;
    if (state.type === 'application/pdf') {
        return (
            <a href={state.url} target="_blank" rel="noreferrer" className={`grid place-items-center gap-2 bg-sand-100 p-4 text-sm text-ink-soft hover:text-ink ${className}`}>
                <FiFileText size={28} /> Open PDF
            </a>
        );
    }
    return <img src={state.url} alt={alt} draggable={false} onContextMenu={(e) => e.preventDefault()} className={`select-none object-contain ${className}`} />;
}
