# ORBITAL — Orbital Debris Experience (Frontend Directory)

> **Documentation note**: For full architecture, KeepTrack API V4 integration, Gemini AI Orbital Analyst setup, deployment, and automated testing instructions, see the repository root [`../README.md`](../README.md) and [`../DEPLOYMENT.md`](../DEPLOYMENT.md).

A responsive cinematic orbital story with three interactive tools: an orbital visualiser, traffic analysis, and a trajectory and collision lab.

## Run locally

Run the unified Express backend and static site from the **repository root** (Node.js `>=20`):

```bash
npm install
npm run dev
```

For legacy standalone static/CelesTrak GP station testing from this directory, `npx vercel dev` serves the older `/api/omm` and `/api/tle` handlers (limited to CelesTrak GP stations). Without live feeds, the tools clearly switch to synthetic demonstration data.

Three.js and satellite.js are served locally from `assets/vendor` so the simulator does not depend on a third-party JavaScript CDN at startup; their MIT license notices are included beside the files. Google Fonts loads asynchronously, and the homepage uses a full-viewport muted looping MP4 video served from `assets/video/` (`orbital-loop.mp4` for desktop, `orbital-loop-mobile.mp4` for mobile, cyclically cross-dissolved across a 0.9s wrap point, plus `orbital-poster-loop.jpg` and `orbital-poster-end.jpg`). Scrolling transitions smoothly through a depth-parallax portal into the real 3D Visualiser with a Three.js camera entry flight, while direct module navigation uses the shared transition system (`transitions.css` and `assets/js/orbital-transitions.js`). Reduced-motion users, autoplay blocks, and load errors fall back cleanly to the static Earth view without blocking navigation.

## Features

- Full-viewport muted looping cinematic homepage with scroll-driven transition into the 3D Visualiser, distinct module transitions for Traffic Analysis, Trajectory Lab, and AI Orbital Analyst, and accessible skip/back-button handling.
- Interactive 3D orbital visualiser with a NASA Blue Marble Earth surface, rotating cloud layer, approximate solar illumination, selectable objects, and simulation-time controls.
- Orbital traffic analysis with propagated positions, relative velocity, separation, and closest-approach visualization.
- Trajectory lab with adjustable semi-major axis, inclination, RAAN, initial mean anomaly, and eccentricity, plus a clearly hypothetical fragmentation experiment.
- Closest-approach analysis with an optional, explicitly hypothetical equal-mass collision scenario.
- Responsive layouts and navigation for desktop and mobile.

## Data and scientific assumptions

The visualiser and traffic analysis request the public [CelesTrak GP station feed](https://celestrak.org/NORAD/elements/) through same-origin endpoints to avoid browser CORS restrictions. OMM JSON is preferred; the legacy TLE endpoint remains available as a live-data fallback. Successful responses are cached for 15 minutes; the UI shows the selected format, source and feed timestamp. See the [GP format documentation](https://celestrak.org/NORAD/documentation/gp-data-formats.php). If both feeds are unavailable, the pages use explicitly labelled synthetic demonstration objects instead.

The Earth surface uses NASA's Blue Marble Next Generation topography/bathymetry image ([NASA source](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg)). Separate cloud, normal, specular, and city-light maps are static visual textures from the [Three.js planetary examples](https://github.com/mrdoob/three.js/tree/dev/examples/textures/planets); clouds and weather are not live observations. Earth orientation uses Greenwich mean sidereal time, and the Sun direction is a low-order approximate ephemeris for lighting, not a precision space-weather or observation product.

OMM and TLE GP objects are propagated with satellite.js SGP4 in TEME; GP mean elements are displayed as source parameters and are not treated as ordinary Keplerian elements. Synthetic experiments use simplified Newtonian two-body propagation in an inertial approximation. The visualiser keeps live and synthetic objects separately labelled; mixed-frame comparisons are approximate. Element epochs and retrieval time are shown, with stale-data warnings. Marker models and orbital layers are schematic and enlarged for visibility; numerical readouts retain physical units.

Closest approach is a sampled-and-refined separation minimum, not a collision probability calculation. Intersecting orbital paths alone do not imply a collision. The optional collision scenario explicitly displaces and co-moves Object B to Object A's propagated state at the calculated minimum; its arbitrary impulses and two-body fragment trajectories are illustrative, not a validated breakup model. The Trajectory Lab sustainability explorer compares deterministic synthetic populations, two-hour sampled pair screens, an unoptimized maneuver, a 300 km perigee transfer and a 25% removal assumption; it is not a population forecast or operational traffic-management tool. Impact physics, atmospheric drag, third-body perturbations, maneuver intent, object dimensions, mass, covariance, and collision probability are not modelled.
