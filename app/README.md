# TradeLoom — Daily Trading Calendar (v2)

One desktop surface for planning and running day trades: month on the left, the trading day in the middle,
details on the right. Blueprint: `TRADELOOM_V2_BLUEPRINT_2026-12-20.md` (§4 layout, §4.6 plain-English copy).

- `npm run dev` — Vite on :5173, proxies `/api` to `API_PROXY_TARGET` (default http://127.0.0.1:3001)
- `npm test` — unit tests (Vitest + Testing Library)
- `npm run build && npm start` — production build served by `serve.mjs`

Code lives in `src/v2/`. Data comes only from `/api/auth/*` and `/api/v2/*`; nothing is mocked in the app.
