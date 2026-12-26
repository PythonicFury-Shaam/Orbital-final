# ORBITAL Production Deployment Guide

The previous production 404s on `/api/catalogue`, `/api/catalogue/summary`, `/api/catalogue/status`, `/api/socrates`, and `/api/ai/analyze` occurred because Vercel's **Root Directory** was set to `orbital-debris-site/`, which only contained the legacy `api/omm.js` and `api/tle.js` handlers (17 space stations) and did not deploy the root Express backend (`server.js` + `server/`).

## Option 1 — Recommended: Deploy from Repository Root on Vercel (Single Origin)

1. In **Vercel → Project Settings → General → Root Directory**, keep the **repository root** (`.`).
2. Keep Framework Preset as **Other** and leave **Output Directory** blank/default (so `vercel.json` sets `"outputDirectory": "orbital-debris-site"` cleanly). `vercel.json` routes `/api/*` to `/api/index.js` (wrapping `server.js` directly with zero duplicated logic) before serving static files from `orbital-debris-site/`.
   - **Important**: Do **not** leave a manual `Output Directory` override in the Vercel dashboard (for example `public` or `.`), otherwise Vercel may ignore `outputDirectory: "orbital-debris-site"` and return `404 NOT_FOUND` for `/` and `/visualiser/`.
3. In **Vercel → Project Settings → Environment Variables**, add:
   - `KEEPTRACK_API_KEY` — your KeepTrack API V4 key (server-side only; never commit to Git or prefix with `VITE_`).
   - `GEMINI_API_KEY` — your Gemini API key for the AI Orbital Analyst (server-side only).
   - `GEMINI_MODEL` (optional) — primary model alias if your key is rate-limited/unavailable on the default; `GEMINI_FALLBACK_MODEL` (optional) — single model tried on upstream HTTP 429 only; timeout env overrides `GEMINI_STREAM_TIMEOUT_MS` / `GEMINI_ANALYZE_TIMEOUT_MS` are bounded (48 s / 28 s defaults).
4. Redeploy from `main`.

> **Payload size note**: Raw `/api/catalogue` JSON is ~11.5 MB, which exceeds Vercel's 4.5 MB serverless response limit if uncompressed. `server/keeptrack.js` pre-gzips the cached payload once per refresh (~2.55 MB) and `server.js` streams it with `Content-Encoding: gzip` when `Accept-Encoding: gzip` is present (all modern browsers).
>
> **Health endpoint note**: `/api/health` is non-blocking and reports cached status without triggering an upstream fetch. On a cold serverless instance, it reports `source: "pending-keeptrack"` and `totalObjects: null` until the first request hits `/api/catalogue` or `/api/catalogue/summary`, after which it reports `source: "keeptrack"` and `totalObjects: 35951`.

## Option 2 — Separate Node.js Backend Host + Vercel Static Frontend

If you prefer a long-lived Express process (for warm in-memory hourly caching across requests) hosted on Render, Railway, Fly.io, or Cloud Run:

1. **Backend host**: Deploy the repository root with start command `node server.js` (Node `>=20`), setting environment variables:
   - `KEEPTRACK_API_KEY`
   - `GEMINI_API_KEY`
   - `ALLOWED_ORIGINS=https://orbital-final-gamma.vercel.app` (comma-separated list of allowed frontend origins; no trailing slash).
2. **Frontend pages**: On the three module pages (`visualiser/index.html`, `traffic-analysis/index.html`, `trajectory-lab/index.html`), set the optional meta tag before the module script:
   ```html
   <meta name="orbital-api-base" content="https://your-backend-host.example.com" />
   ```
   When omitted, the frontend uses same-origin `/api/*` paths.

## Post-Deploy Verification

Run against your production domain:

```bash
curl -sS https://orbital-final-gamma.vercel.app/api/health
curl -sS https://orbital-final-gamma.vercel.app/api/catalogue/status
curl -sS -D - -H "Accept-Encoding: gzip" -o /dev/null https://orbital-final-gamma.vercel.app/api/catalogue
curl -sS https://orbital-final-gamma.vercel.app/api/catalogue/summary | head -c 400
curl -sS https://orbital-final-gamma.vercel.app/api/socrates | head -c 400
curl -sS -X POST -H "Content-Type: application/json" \
  -d '{"mode":"visualiser","question":"Summarise current LEO population."}' \
  https://orbital-final-gamma.vercel.app/api/ai/analyze
```

Confirm:
- `/api/health` returns `ok: true`, `keepTrackConfigured: true`, and `geminiConfigured: true` (after setting secrets).
- `/api/catalogue` returns `HTTP 200`, `Content-Encoding: gzip`, `X-Orbital-Source: keeptrack`, and ~2.55 MB wire size (~35,951 usable objects).
- `/api/ai/analyze` returns `HTTP 200` with a grounded response (or `HTTP 503` if `GEMINI_API_KEY` is still unset).
