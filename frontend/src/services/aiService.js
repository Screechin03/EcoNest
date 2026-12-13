import { API_URL } from '../config';

async function request(path, { method = 'GET', body, signal } = {}) {
    const res = await fetch(`${API_URL}${path}`, {
        method,
        signal,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try {
        data = await res.json();
    } catch {
        /* non-JSON error page */
    }
    if (!res.ok) {
        const err = new Error(
            res.status === 429
                ? `You're asking quickly! Try again in ${data?.retryAfterSec ?? 'a few'} seconds.`
                : res.status === 503
                    ? 'Our servers are waking up — please try again in a few seconds.'
                    : data?.error || 'Something went wrong. Please try again.',
        );
        err.status = res.status;
        throw err;
    }
    return { data, cache: res.headers.get('X-Cache') };
}

export const aiService = {
    concierge: (query, opts) => request('/ai/concierge', { method: 'POST', body: { query }, ...opts }).then((r) => r.data),
    askReviews: (listingId, question, opts) =>
        request(`/ai/listings/${listingId}/ask`, { method: 'POST', body: { question }, ...opts }).then((r) => r.data),
    suggestions: () => request('/ai/suggestions').then((r) => r.data),
    insights: (listingId) => request(`/insights/listings/${listingId}`).then((r) => r.data),
    overview: () => request('/stats/overview').then((r) => r.data),
    popularCities: () => request('/stats/cities/popular').then((r) => r.data),
    popularListings: (limit = 6) => request(`/listings/popular?page=0&limit=${limit}`).then((r) => r.data),
};

export const formatINR = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
