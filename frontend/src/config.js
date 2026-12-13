// API base URL.
// Priority: VITE_API_BASE_URL (optional build-time override) > local dev > production default.
// Note: render.yaml sets VITE_API_URL to a different host than the live API, and older
// builds ignored it; a new variable name keeps production pointed at the same backend.
const PRODUCTION_API = 'https://econest-70qt.onrender.com/api';

const envUrl = import.meta.env?.VITE_API_BASE_URL;

export const API_URL = envUrl
    ? envUrl.replace(/\/$/, '')
    : import.meta.env?.DEV
        ? 'http://localhost:8000/api'
        : PRODUCTION_API;

// Public site URL used for canonical links and structured data.
export const SITE_URL = (import.meta.env?.VITE_SITE_URL || 'https://boulevard-frontend.onrender.com').replace(/\/$/, '');
export const SITE_NAME = 'Boulevard';
