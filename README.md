# ORBITAL — The Space Around Us

ORBITAL is an interactive orbital intelligence, traffic analysis, and space sustainability web platform combining a cinematic orbital-debris narrative with a 3D SGP4/SDP4 visualiser, conjunction screening tools, a two-body trajectory laboratory, and a grounded AI Orbital Analyst.

---

## 1. The Problem

Low Earth Orbit (LEO) and surrounding regimes are increasingly shared between operational satellites, megaconstellations, spent rocket bodies, and tracked debris fragments. While raw tracking feeds and astrodynamics tools exist for specialists, accessible platforms that clearly distinguish **tracked catalogue estimates**, **provider-reported conjunction alerts**, and **idealised educational models** remain scarce.

## 2. What ORBITAL Does

ORBITAL transforms real orbital element catalogues into an interactive, transparent browser experience while keeping scientific boundaries explicit:

- Opens with a full-viewport muted looping cinematic video homepage that hands over on scroll through a depth-parallax portal into the real 3D Visualiser, backed by a shared cinematic transition system across all four modules.
- Visualises the tracked Earth-orbit population in 3D using live or cached SGP4/SDP4 propagation.
- Analyses altitude shell congestion, inclinations, constellation share, country-attributed debris/rocket bodies, SOCRATES conjunctions, and pairwise geometric closest approaches.
- Lets users test idealised two-body impulsive maneuvers, synthetic fragmentation clouds, and qualitative sustainability comparisons.
- Provides a server-side grounded AI Orbital Analyst that interprets only supplied catalogue/simulation data without fabricating orbital states or collision probabilities.

## 3. Core Features

- **Cinematic Homepage & Navigation System (`/`)**: Full-viewport muted looping MP4 video (`orbital-loop.mp4` / `orbital-loop-mobile.mp4`, cyclically cross-dissolved across a 0.9s wrap transition to eliminate hard cuts), matching opening poster (`orbital-poster-loop.jpg`), `SCROLL TO EXPLORE` cue, sticky scroll-driven 3D-perspective portal handover into the live 3D Visualiser (with Three.js camera entry flight), direct navigation links with distinct destination transitions (`Visualiser`, `Traffic Analysis`, `Trajectory Lab`, `AI Orbital Analyst`), skip/`Escape` interrupts, back-button/bfcache safety, `prefers-reduced-motion` static Earth mode, platform overview, and preserved chapter dialogs (*The Problem*, *How It Works*, *Interactive Lab*, *Why It Matters*).
- **3D Orbital Visualiser (`/visualiser`)**:
  - Progressive loading: fast 3,000-object preview (`/api/catalogue/preview`) paired with background full-catalogue hydration and 30-minute IndexedDB browser caching (`ETag`/`304`).
  - Time-sliced population rendering, category toggles, isolate buttons, altitude/inclination/eccentricity/regime/status filters, search by name or NORAD ID, and four trajectory display modes (`None`, `Selected`, `Category`, `Overview`).
  - Close-up spacecraft inspection mode (`Inspect 3D` / `Earth View`) using representative procedural PBR spacecraft models, velocity/nadir orientation, and catalogue dimensions where available.
  - Real-time/accelerated simulation clock with UTC/Local toggle, pause/step controls, live TEME axes gizmo, and full **Catalogue Accounting & Freshness** dialog.
- **Traffic Analysis (`/traffic-analysis`)**:
  - Key metrics KPIs, interactive LEO / all-orbit altitude histogram, inclination distribution, country-coded debris & rocket body breakdown, and clickable constellation donut chart linking into `/visualiser`.
  - Provider-reported **SOCRATES** conjunction feed (from KeepTrack API V4) with modal table and direct pair-loading into the 3D mini scene.
  - Local **SGP4 Closest Approach Analysis** using adaptive sampling and golden-section refinement across multiple local minima, plus separation-over-time scrubbing chart.
- **Trajectory Lab (`/trajectory-lab`)**:
  - Four tabs: *Orbital Change* (RSW/RTN impulsive Δv maneuvers), *Impulse* (classical element sliders), *Fragmentation* (deterministic seeded Fibonacci-jittered isotropic unit-sphere breakup visualization), and *Comparison* (illustrative post-mission disposal / ADR sensitivity indices).
- **AI Orbital Analyst**: Embedded on Visualiser, Traffic Analysis, and Trajectory Lab with 8 specialised modes (`visualiser`, `traffic`, `trajectory`, `object`, `conjunction`, `lab`, `sustainability`, `general`), SSE streaming, cancel/retry controls, and automatic non-streaming JSON fallback.

## 4. How It Works (End-to-End Flow)

1. The root Express server (`server.js`) fetches and normalises orbital records from KeepTrack API V4 (with automatic fallback to CelesTrak GP stations if `KEEPTRACK_API_KEY` is absent or upstream fails).
2. Records are deduplicated, validated for usable TLE/OMM elements, classified (`server/classify.js`), indexed for fast server-side lookup, and pre-gzipped in memory (~2.55 MB compressed vs ~11.5 MB raw).
3. The browser loads the compact preview first (or IndexedDB cache), then hydrates the full catalogue and propagates positions locally in WebGL/Three.js using `satellite.js` SGP4/SDP4 in TEME.
4. When a user asks a question in the AI Orbital Analyst, the frontend sends a bounded JSON request to `/api/ai/stream` (falling back to `/api/ai/analyze` if SSE transport fails). The backend validates mode/question/context, attaches authoritative server-side object records when IDs match the cached catalogue, and calls the Gemini Interactions API server-side.

## 5. Architecture

```text
/
├── server.js                      # Single-source-of-truth Express 5 server (static + /api/*)
├── api/index.js                   # Vercel serverless wrapper exporting server.js
├── vercel.json                    # Root Vercel routing & serverless function config
├── server/
│   ├── keeptrack.js               # KeepTrack V4 fetch, parallel enrichment, preview/full gzip cache, SOCRATES, objectIndex
│   ├── classify.js                # TLE/OMM parsing, country/type/constellation/regime classification, summary metrics
│   └── ai.js                      # Gemini Interactions API analyst (SSE + JSON), validation, context sanitization, error mapping
├── tests/
│   ├── orbital-core.test.mjs      # Numerical validation tests for orbital-core.js (TLE, SGP4, Kepler, Δv, CA)
│   └── ai-backend.test.mjs        # Classification, AI sanitization/validation, HTTP error handling & SSE disconnect tests
└── orbital-debris-site/           # Static frontend served at /
    ├── index.html, styles.css, app.js
    ├── modules.css                # Shared control-room design system for interactive modules
    ├── visualiser/index.html
    ├── traffic-analysis/index.html
    ├── trajectory-lab/index.html
    ├── api/omm.js, api/tle.js     # Legacy CelesTrak GP OMM/TLE handlers (mounted on Express)
    └── assets/
        ├── js/orbital-core.js     # Shared orbital math, SGP4/Kepler propagation, IndexedDB cache, SSE AI client
        ├── js/orbital-scene.js    # Three.js Earth, atmosphere, starfield, instanced catalogue & camera controller
        ├── js/spacecraft-models.js# Representative procedural PBR spacecraft geometry library
        ├── js/visualiser.js
        ├── js/traffic-analysis.js
        ├── js/trajectory-lab.js
        ├── js/ai-analyst.js       # Reusable accessible AI panel UI
        └── vendor/                # Local Three.js and satellite.js bundles + MIT license notices
```

## 6. Orbital Mechanics Methodology

- **Catalogued Objects**: Propagated using `satellite.js` **SGP4/SDP4** general-perturbation routines from TLE or OMM mean elements in the **TEME (True Equator, Mean Equinox)** frame with **UTC** timestamps and **GMST** Earth rotation. Mean elements are displayed as source parameters rather than osculating Keplerian elements.
- **Pairwise Closest Approach**: Uses adaptive grid sampling based on the faster object's orbital period, identifies multiple local separation minima, and refines candidate valleys via **golden-section search** (32 iterations per valley). Outputs geometric range and relative speed only.
- **Trajectory Lab & Synthetic Scenarios**: Uses idealised **two-body Keplerian propagation** ($\mu = 398{,}600.4418\ \text{km}^3/\text{s}^2$, $R_e = 6{,}378.137\ \text{km}$) with Newton-Raphson Kepler's equation solving and **RSW/RTN** impulsive $\Delta v$ burns (`prograde`, `retrograde`, `normal`, `antinormal`, `radial-out`, `radial-in`, `along-track`).
- **Fragmentation Visualisation**: Deterministic seeded PRNG (Mulberry32) generating Fibonacci-jittered isotropic velocity perturbations over $4\pi$ steradians, propagated as idealised two-body orbits.

## 7. AI Role, Grounding & Security

- The AI Orbital Analyst runs **strictly server-side** using `@google/genai` (`ai.interactions.create`, model `gemini-helium`, `store: false`).
- **Never invents telemetry**: System instructions enforce interpreting only supplied `CATALOGUE`, `VERIFIED_CATALOGUE_OBJECTS`, and `CLIENT_CONTEXT` data, distinguishing live/cached tracking, SOCRATES feeds, local geometric screening, and synthetic simulations.
- **Untrusted input hardening**: Client-supplied context is filtered through an explicit key allowlist, depth/array/length limits, finite-number checks, and control-character stripping. When object IDs match the server catalogue cache, authoritative server metadata is attached separately.
- **Reliability & Limits**: Sliding-window rate limit (20 requests / 10 min per IP with `Retry-After`), 64 KB JSON body limit, clean JSON error responses for malformed (`400`) and oversized (`413`) payloads, graceful cold-start catalogue warm-up, transient upstream retry, and SSE transport fallback to non-streaming JSON.
- **Missing key behaviour**: If `GEMINI_API_KEY` is unset, endpoints return HTTP `503` with `code: "KEY_MISSING"` and actionable host setup instructions — no mocked AI answers are ever returned.

## 8. Data Sources & Attribution

- **KeepTrack API V4** ([api.keeptrack.space/v4/docs](https://api.keeptrack.space/v4/docs)) — primary catalogue (`/v4/sats/brief`, `/v4/sats/debris`, `/v4/sats/geo`, `/v4/metrics/debris/count`) and SOCRATES conjunction feed (`/v4/socrates/latest`). **Licensed under CC BY-NC 4.0 (non-commercial use only).**
- **CelesTrak** ([celestrak.org](https://celestrak.org/)) — public GP stations feed used automatically as a limited fallback when KeepTrack is unconfigured or unavailable (`/api/omm`, `/api/tle`).
- **Earth Imagery & Textures**: NASA Blue Marble Next Generation surface texture plus static cloud, normal, specular, and night-light maps sourced from the Three.js planetary examples (not live weather).
- **Open-Source Libraries**: `express`, `compression`, `@google/genai`, vendored `three` and `satellite.js` (MIT licenses beside vendor files).

### Catalogue Accounting Transparency

Raw upstream responses contain unnumbered analyst/Vimpel or incomplete entries that lack valid catalogue identifiers or orbital elements. On live KeepTrack V4 checks during development, **51,038 raw records** yielded **35,951 usable orbital records** (15,087 excluded for missing catalogue identifiers). The UI always reports live parsed counts directly from the active feed rather than hardcoding totals.

## 9. Assumptions & Scientific Limitations

- **No covariance or operational Pc**: Local closest-approach screening computes geometric separation only. Operational collision probability ($P_c$) requires owner-operator ephemerides and covariance matrices (CDMs).
- **TLE/SGP4 accuracy**: General-perturbation mean elements degrade rapidly with age; records older than 14 days are flagged as stale in the UI.
- **Omitted perturbations (Trajectory Lab)**: J2 Earth oblateness, atmospheric drag, solar radiation pressure, and lunar/solar third-body gravity are omitted.
- **Breakup & sustainability models**: Fragmentation clouds do not implement NASA EVOLVE/SBM mass-to-area distributions; sustainability comparison indices are illustrative educational sensitivities, not certified multi-decade forecasts.
- **Visual scaling**: Markers, orbits, and procedural 3D spacecraft models are schematic and enlarged for visibility; numerical telemetry retains physical units (km, km/s, degrees, minutes).

## 10. Installation

Requires **Node.js >= 20**.

```bash
npm install
```

## 11. Environment Variables

Copy `.env.example` to your local/host environment (never commit secrets or prefix server keys with `VITE_`):

| Variable | Required | Description |
| --- | --- | --- |
| `KEEPTRACK_API_KEY` | Recommended | Server-side KeepTrack API V4 key for full catalogue and SOCRATES feeds. Without it, ORBITAL falls back to limited CelesTrak GP stations. |
| `GEMINI_API_KEY` | For AI Analyst | Server-side Gemini API key enabling `/api/ai/stream` and `/api/ai/analyze`. Without it, AI endpoints return HTTP `503 KEY_MISSING`. |
| `GEMINI_MODEL` | Optional | Primary AI model alias (default `gemini-helium`). Set to a model available to your Gemini project/key if the default is rate-limited or unavailable. |
| `GEMINI_FALLBACK_MODEL` | Optional | Single fallback model tried once only on upstream HTTP 429. Disabled when unset (no default second billable call). |
| `GEMINI_STREAM_TIMEOUT_MS` | Optional | Streaming request ceiling in ms (default `48000`, bounded 5000–50000; client timeout is 52000 ms). |
| `GEMINI_ANALYZE_TIMEOUT_MS` | Optional | Non-streaming JSON request ceiling in ms (default `28000`, bounded 5000–38000). |
| `ALLOWED_ORIGINS` | Optional | Comma-separated cross-origin frontend allowlist (no trailing slash) when hosting backend separately from static pages. |
| `PORT` | Optional | HTTP port for `server.js` (defaults to `3000`). |

## 12. Local Development

```bash
npm run dev
```

Open `http://localhost:3000`. Key local routes:
- `/` — Cinematic homepage
- `/visualiser` — 3D Orbital Visualiser
- `/traffic-analysis` — Traffic Analysis & SOCRATES
- `/trajectory-lab` — Trajectory & Collision Lab
- `/api/health` — Non-blocking server health and cache summary
- `/api/catalogue/status`, `/api/catalogue/preview`, `/api/catalogue`, `/api/catalogue/summary`, `/api/socrates`

## 13. Deployment

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for complete instructions.

- **Vercel (recommended, single origin)**: Set Project **Root Directory** to repository root (`.`), Framework Preset to **Other**, leave **Output Directory** blank/default (so `vercel.json` serves `orbital-debris-site` and routes `/api/*` to `/api/index.js`), and configure `KEEPTRACK_API_KEY` and `GEMINI_API_KEY` in Vercel Project Settings → Environment Variables.
- **Standalone Node host**: Run `npm start` (`node server.js`) with the same environment variables and set `ALLOWED_ORIGINS` if serving the frontend from a different origin.

## 14. Testing & Checks

```bash
npm run lint    # Syntax checks across backend JS modules
npm run build   # Build verification check
npm test        # Built-in node:test numerical & backend validation suite
```

## 15. Known Limitations

- Live AI text generation requires `GEMINI_API_KEY` configured in the runtime environment; local/preview environments without this key will return honest `503 KEY_MISSING` responses.
- Cold serverless invocations on Vercel start with an empty in-memory cache; `/api/health` reports `source: "pending-keeptrack"` until the first catalogue request warms it.
- In-memory AI rate limiting resets on server restart and is per-instance in serverless deployments.
- WebGL rendering performance on software renderers or older mobile GPUs may require lowering *Visual Density* in the Visualiser controls.
- Full verification of interactive WebGL rendering across physical mobile devices and screen readers should be performed manually after deployment.

## 16. Non-Commercial Use Notice

Orbital catalogue and SOCRATES data accessed through KeepTrack API V4 are subject to **CC BY-NC 4.0** (attribution, non-commercial use).
