# Boulevard frontend

React 19, Vite 6, Tailwind 3 and react-router 7.

```bash
npm install
npm run dev       # http://localhost:5173, expects the API on http://localhost:8000
npm run build     # writes dist/, including 404.html (the app itself) and sitemap.xml
npm run lint
```

- **Pages** are in `src/*.jsx`, with routes in `src/App.jsx`. Shared parts are in `src/components/`.
- **`src/utils/claims.js` is generated** from the scorer's list of promises. Don't edit it by hand; see [`scorer/README.md`](../scorer/README.md).
- **Build settings:** `VITE_API_BASE_URL` and `VITE_SITE_URL` (see `.env.example`).

Setup, routes and deployment are in the [main README](../README.md).
