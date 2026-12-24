import {
  initOrbitalTransitions,
  navigateWithTransition,
  consumeReturningHomeFlag,
  shouldUseReducedMotion
} from './assets/js/orbital-transitions.js';

const $ = (id) => document.getElementById(id);

const DESKTOP_LOOP_SRC = '/assets/video/orbital-loop.mp4?v=2';
const MOBILE_LOOP_SRC = '/assets/video/orbital-loop-mobile.mp4?v=2';

const journeyStage = $('journeyStage');
const hero = $('home');
const video = $('introVideo');
const earthLayer = $('heroEarthLayer');
const portalCanvas = $('portalCanvas');
const portalCtx = portalCanvas ? portalCanvas.getContext('2d') : null;
const portalPhaseLabel = $('portalPhaseLabel');
const portalProgressBar = $('portalProgressBar');
const heroScrollCue = $('heroScrollCue');
const playIntroBtn = $('playIntroBtn');
const stageEls = [1, 2, 3].map((n) => $(`stage${n}`));
const tickEls = Array.from(document.querySelectorAll('#stageTicks span'));

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileQuery = window.matchMedia('(max-width: 720px)');

let currentVideoSrc = window.__ORBITAL_VIDEO_SRC || '';
let portalHandoverDone = false;
let scrollRaf = 0;
let lastProgress = 0;
let loadWatchdog = 0;
let deferredAssetsLoaded = false;

// Uniform repeating foreground text cycle — no long blank intro or uneven wrap gap.
// All 3 states have identical duration (4.20s visible: 0.45s fade-in, 3.30s hold, 0.45s fade-out)
// and identical 0.15s gaps between EVERY transition (S1→S2, S2→S3, and S3→S1).
// Runs on a pause-safe monotonic clock, completely isolated from scrolling and video wrap.
const SLOT_DURATION = 4.35;
const VISIBLE_DURATION = 4.20;
const FADE_IN_SEC = 0.45;
const FADE_OUT_SEC = 0.45;
const TEXT_CYCLE_DURATION = SLOT_DURATION * 3; // 13.05s exact uniform cycle
const TEXT_WINDOWS = [
  { stage: 1, start: 0.00, end: VISIBLE_DURATION, fadeIn: FADE_IN_SEC, fadeOut: FADE_OUT_SEC },
  { stage: 2, start: SLOT_DURATION, end: SLOT_DURATION + VISIBLE_DURATION, fadeIn: FADE_IN_SEC, fadeOut: FADE_OUT_SEC },
  { stage: 3, start: SLOT_DURATION * 2, end: SLOT_DURATION * 2 + VISIBLE_DURATION, fadeIn: FADE_IN_SEC, fadeOut: FADE_OUT_SEC }
];

let textSyncRaf = 0;
let textSyncActive = false;
let clockAnchorMs = 0;
let clockElapsedSec = 0;
let lastRenderedStage = -1;

// Precomputed 3D depth stars & foreground passing satellites for the scroll portal
const portalStars = Array.from({ length: 165 }, (_, i) => {
  const angle = ((i * 137.508) % 360) * (Math.PI / 180);
  const radius = 0.06 + (((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1) * 0.94;
  const depth = 0.25 + (((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1) * 1.15;
  const size = 0.7 + ((i * 5) % 9) * 0.16;
  const tint = i % 11 === 0 ? '145,228,250' : i % 19 === 0 ? '251,210,152' : '220,236,250';
  return { angle, radius, depth, size, tint };
});

const portalSatellites = [
  { angle: -2.42, baseR: 0.22, speed: 1.45, scale: 1.25, tilt: -0.32 },
  { angle: -0.58, baseR: 0.18, speed: 1.72, scale: 1.05, tilt: 0.26 },
  { angle: 0.85, baseR: 0.25, speed: 1.32, scale: 0.92, tilt: -0.45 },
  { angle: 2.38, baseR: 0.20, speed: 1.60, scale: 1.18, tilt: 0.38 },
  { angle: -1.48, baseR: 0.29, speed: 1.15, scale: 0.78, tilt: 0.12 },
  { angle: 1.62, baseR: 0.31, speed: 1.22, scale: 0.84, tilt: -0.18 }
];

function shouldUseLightVideo() {
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const slowNet = Boolean(conn && (conn.saveData || /^(slow-2g|2g|3g)$/.test(conn.effectiveType || '')));
  const lowDevice = Boolean(
    (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
  );
  return mobileQuery.matches || slowNet || lowDevice;
}

function loadEarthFallbackNow() {
  if (earthLayer && !earthLayer.getAttribute('src') && earthLayer.dataset.src) {
    earthLayer.src = earthLayer.dataset.src;
  }
}

function scheduleDeferredAssets() {
  if (deferredAssetsLoaded) return;
  deferredAssetsLoaded = true;
  const run = () => {
    loadEarthFallbackNow();
    if (!document.querySelector('link[rel="prefetch"][href="/visualiser"]')) {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = '/visualiser';
      document.head.appendChild(link);
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}

function clearWatchdog() {
  if (loadWatchdog) {
    clearTimeout(loadWatchdog);
    loadWatchdog = 0;
  }
}

function smoothstep01(x) {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

function getStageEnvelope(t, win) {
  if (t < win.start || t >= win.end) return { opacity: 0, offsetY: 10 };
  if (t < win.start + win.fadeIn) {
    const p = smoothstep01((t - win.start) / win.fadeIn);
    return { opacity: p, offsetY: (1 - p) * 10 };
  }
  if (t > win.end - win.fadeOut) {
    const p = smoothstep01((win.end - t) / win.fadeOut);
    return { opacity: p, offsetY: -(1 - p) * 8 };
  }
  return { opacity: 1, offsetY: 0 };
}

function renderTextAtTime(rawTime) {
  const t = ((rawTime % TEXT_CYCLE_DURATION) + TEXT_CYCLE_DURATION) % TEXT_CYCLE_DURATION;
  const reduced = shouldUseReducedMotion();

  let activeStage = 0;
  for (let i = 0; i < TEXT_WINDOWS.length; i += 1) {
    const win = TEXT_WINDOWS[i];
    const el = stageEls[i];
    if (!el) continue;

    const { opacity, offsetY } = getStageEnvelope(t, win);
    const visible = opacity > 0.002;
    if (visible && opacity > 0.2) activeStage = win.stage;

    el.style.opacity = visible ? opacity.toFixed(3) : '0';
    el.style.visibility = visible ? 'visible' : 'hidden';
    el.style.transform = reduced
      ? 'none'
      : `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
    el.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  if (activeStage !== lastRenderedStage) {
    lastRenderedStage = activeStage;
    if (hero) hero.dataset.introStage = String(activeStage);
    tickEls.forEach((tick, idx) => {
      tick.classList.toggle('is-active', idx + 1 === activeStage);
    });
  }
}

function readCycleTime() {
  if (!clockAnchorMs) return clockElapsedSec % TEXT_CYCLE_DURATION;
  return (clockElapsedSec + (performance.now() - clockAnchorMs) / 1000) % TEXT_CYCLE_DURATION;
}

function tickTextCycle() {
  textSyncRaf = 0;
  if (!textSyncActive || document.hidden) return;
  renderTextAtTime(readCycleTime());
  textSyncRaf = requestAnimationFrame(tickTextCycle);
}

function startTextCycle(resetClock = false) {
  if (resetClock) {
    clockElapsedSec = 0;
    lastRenderedStage = -1;
  }
  textSyncActive = true;
  if (!document.hidden) {
    clockAnchorMs = performance.now();
    renderTextAtTime(readCycleTime());
    if (!textSyncRaf) textSyncRaf = requestAnimationFrame(tickTextCycle);
  }
}

function pauseTextCycle() {
  if (clockAnchorMs) {
    clockElapsedSec = (clockElapsedSec + (performance.now() - clockAnchorMs) / 1000) % TEXT_CYCLE_DURATION;
    clockAnchorMs = 0;
  }
  if (textSyncRaf) {
    cancelAnimationFrame(textSyncRaf);
    textSyncRaf = 0;
  }
}

function stopTextCycle() {
  pauseTextCycle();
  textSyncActive = false;
}

function setHeroState(state) {
  if (!hero) return;
  hero.dataset.state = state;
  if (playIntroBtn) playIntroBtn.hidden = state !== 'blocked';
  if (state === 'fallback' || state === 'reduced') loadEarthFallbackNow();
}

function ensureLoopSource() {
  if (!video) return '';
  // Reuse early bootstrap src without interrupting active download via video.load()
  const desired = currentVideoSrc || (shouldUseLightVideo() ? MOBILE_LOOP_SRC : DESKTOP_LOOP_SRC);
  if (video.getAttribute('src') !== desired) {
    currentVideoSrc = desired;
    video.src = desired;
  }
  return desired;
}

async function startLoopingVideo() {
  if (!video) {
    setHeroState('fallback');
    return;
  }
  if (shouldUseReducedMotion()) {
    video.pause();
    setHeroState('reduced');
    return;
  }

  video.loop = true;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  if ('disableRemotePlayback' in video) video.disableRemotePlayback = true;
  ensureLoopSource();

  // If the early script already started playback before this module executed, sync state cleanly
  if (!video.paused && video.readyState >= 2) {
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
    return;
  }

  clearWatchdog();
  loadWatchdog = setTimeout(() => {
    if (video.readyState < 2 && video.paused) {
      setHeroState('fallback');
    }
  }, 8000);

  try {
    const p = video.play();
    if (p && typeof p.then === 'function') await p;
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
  } catch {
    clearWatchdog();
    if (video.error) setHeroState('fallback');
    else setHeroState('blocked');
  }
}

function resizePortalCanvas() {
  if (!portalCanvas || !portalCtx) return { w: 1, h: 1 };
  const maxDpr = shouldUseLightVideo() ? 1.5 : 2;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (portalCanvas.width !== Math.round(w * dpr) || portalCanvas.height !== Math.round(h * dpr)) {
    portalCanvas.width = Math.round(w * dpr);
    portalCanvas.height = Math.round(h * dpr);
  }
  portalCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawSatelliteSilhouette(c, x, y, scale, tilt, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.globalAlpha = alpha;
  const w = 10 * scale;
  const h = 6 * scale;
  const wing = 22 * scale;
  c.fillStyle = '#183f66';
  c.strokeStyle = 'rgba(124, 228, 250, 0.78)';
  c.lineWidth = Math.max(0.8, 0.9 * scale * 0.45);
  c.fillRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.fillRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  c.fillStyle = '#c8d6e3';
  c.fillRect(-w * 0.5, -h * 0.85, w, h * 1.7);
  c.fillStyle = 'rgba(255, 240, 200, 0.6)';
  c.fillRect(-w * 0.15, -h * 0.6, w * 0.3, h * 0.4);
  c.restore();
}

function renderPortalFrame(progress) {
  if (!portalCanvas || !portalCtx || progress <= 0.04) return;
  const { w, h } = resizePortalCanvas();
  portalCtx.clearRect(0, 0, w, h);
  const p = Math.min(1, Math.max(0, (progress - 0.04) / 0.96));
  const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.hypot(w, h) * 0.58;

  // Deepening space veil smoothly eclipsing the intro scene as user dives into Visualiser space
  const veilAlpha = Math.min(0.98, Math.pow(p, 0.85) * 0.98);
  const veil = portalCtx.createRadialGradient(cx, cy, maxR * (0.14 + ease * 0.12), cx, cy, maxR * 0.95);
  veil.addColorStop(0, `rgba(6, 20, 38, ${Math.min(0.94, veilAlpha * 0.82)})`);
  veil.addColorStop(0.55, `rgba(3, 10, 22, ${Math.min(0.98, veilAlpha * 0.96)})`);
  veil.addColorStop(1, `rgba(2, 6, 14, ${Math.min(1, veilAlpha + 0.08)})`);
  portalCtx.fillStyle = veil;
  portalCtx.fillRect(0, 0, w, h);

  // Accelerating 3D starfield parallax streaks
  portalCtx.lineCap = 'round';
  const streakBoost = Math.pow(p, 1.4);
  for (let i = 0; i < portalStars.length; i += 1) {
    const s = portalStars[i];
    const dist = (s.radius * 0.42 + ease * s.depth * 0.95) * maxR;
    const tail = 3 + streakBoost * 56 * s.depth;
    const x1 = cx + Math.cos(s.angle) * Math.max(0, dist - tail);
    const y1 = cy + Math.sin(s.angle) * Math.max(0, dist - tail);
    const x2 = cx + Math.cos(s.angle) * dist;
    const y2 = cy + Math.sin(s.angle) * dist;
    const alpha = Math.min(0.92, p * (0.35 + s.depth * 0.45));
    portalCtx.strokeStyle = `rgba(${s.tint}, ${alpha})`;
    portalCtx.lineWidth = s.size;
    portalCtx.beginPath();
    portalCtx.moveTo(x1, y1);
    portalCtx.lineTo(x2, y2);
    portalCtx.stroke();
  }

  // Atmospheric cyan halo matching the real 3D Visualiser's Earth limb shader
  const earthR = Math.min(w, h) * (0.20 + ease * 0.14);
  const halo = portalCtx.createRadialGradient(cx, cy, earthR * 0.78, cx, cy, earthR * 1.42);
  halo.addColorStop(0, 'rgba(56, 217, 245, 0)');
  halo.addColorStop(0.55, `rgba(56, 217, 245, ${Math.min(0.42, p * 0.45)})`);
  halo.addColorStop(1, 'rgba(56, 217, 245, 0)');
  portalCtx.fillStyle = halo;
  portalCtx.beginPath();
  portalCtx.arc(cx, cy, earthR * 1.42, 0, Math.PI * 2);
  portalCtx.fill();

  // Orbital paths drawing in around Earth (Phase 2 -> Phase 3)
  if (p > 0.25) {
    const arcT = Math.min(1, (p - 0.25) / 0.65);
    const orbits = [
      { rx: 1.38, ry: 0.42, tilt: -0.34, color: '56,217,245', width: 1.6 },
      { rx: 1.56, ry: 0.58, tilt: 0.44, color: '245,158,11', width: 1.2 },
      { rx: 1.72, ry: 0.34, tilt: -0.10, color: '251,113,133', width: 1.0 }
    ];
    orbits.forEach((o, i) => {
      const start = -0.8 + i * 1.15 + arcT * 0.45;
      const sweep = Math.PI * 2 * arcT;
      portalCtx.save();
      portalCtx.translate(cx, cy);
      portalCtx.rotate(o.tilt);
      portalCtx.strokeStyle = `rgba(${o.color}, ${0.3 + arcT * 0.52})`;
      portalCtx.lineWidth = o.width;
      portalCtx.beginPath();
      portalCtx.ellipse(0, 0, earthR * o.rx, earthR * o.ry, 0, start, start + sweep);
      portalCtx.stroke();

      const mx = Math.cos(start + sweep) * earthR * o.rx;
      const my = Math.sin(start + sweep) * earthR * o.ry;
      portalCtx.fillStyle = `rgba(${o.color}, 0.96)`;
      portalCtx.beginPath();
      portalCtx.arc(mx, my, 3, 0, Math.PI * 2);
      portalCtx.fill();
      portalCtx.restore();
    });
  }

  // Foreground satellites flying past camera for strong physical depth
  if (p > 0.08 && p < 0.94) {
    portalSatellites.forEach((sat) => {
      const r = maxR * (sat.baseR + Math.pow(p, 1.55) * sat.speed * 0.82);
      const sx = cx + Math.cos(sat.angle + p * 0.16) * r;
      const sy = cy + Math.sin(sat.angle + p * 0.16) * r * 0.72;
      const sScale = sat.scale * (0.42 + p * 2.1);
      const alpha = Math.sin(Math.min(1, p / 0.92) * Math.PI) * 0.9;
      drawSatelliteSilhouette(portalCtx, sx, sy, sScale, sat.tilt + p * 0.18, alpha);
    });
  }
}

function isScrollPortalEnabled() {
  return Boolean(journeyStage && journeyStage.offsetHeight > window.innerHeight * 1.25);
}

function getJourneyProgress() {
  if (!isScrollPortalEnabled()) return 0;
  const maxScroll = Math.max(1, journeyStage.offsetHeight - window.innerHeight);
  return Math.min(1, Math.max(0, window.scrollY / maxScroll));
}

function updateScrollPortal() {
  scrollRaf = 0;
  if (shouldUseReducedMotion() || !isScrollPortalEnabled() || !hero) return;

  const progress = getJourneyProgress();
  lastProgress = progress;

  const inPortal = progress > 0.02;
  hero.dataset.phase = inPortal ? 'portal' : 'loop';

  // NOTE: Scrolling NEVER advances, skips, pauses, resets, or alters opacity/state of the foreground text timeline.
  // The portal canvas layer naturally veils over the entire intro scene when the visitor chooses to dive in.
  if (inPortal) loadEarthFallbackNow();

  // Seamless background video-to-Earth layer scale/crossfade during portal dive.
  // Scrolling NEVER pauses the video so the background loop continues smoothly uninterrupted.
  const handover = Math.min(1, Math.max(0, progress / 0.22));
  if (video) {
    const vOpacity = Math.max(0, 1 - handover);
    const vScale = 1 + handover * 0.08;
    video.style.opacity = hero.dataset.state === 'fallback' ? '0' : vOpacity.toFixed(3);
    video.style.transform = `translateZ(0) scale(${vScale.toFixed(3)})`;
  }

  // Earth base scales forward gently like approaching a planet
  if (earthLayer && inPortal) {
    const earthScale = 1 + Math.pow(progress, 1.25) * 0.38;
    earthLayer.style.transform = `translateZ(0) scale(${earthScale.toFixed(3)})`;
  } else if (earthLayer && progress <= 0.01) {
    earthLayer.style.transform = '';
  }

  // Portal canvas fades smoothly in after handover starts (skip GPU buffer allocation while at top)
  if (portalCanvas) {
    const canvasOpacity = Math.min(1, Math.max(0, (progress - 0.04) / 0.18));
    portalCanvas.style.opacity = canvasOpacity.toFixed(3);
    if (progress > 0.04) renderPortalFrame(progress);
  }

  // Quiet phase label & hairline progress bar
  if (portalProgressBar) {
    portalProgressBar.style.transform = `scaleX(${progress.toFixed(3)})`;
  }
  if (portalPhaseLabel) {
    if (progress < 0.34) portalPhaseLabel.textContent = 'Approach';
    else if (progress < 0.72) portalPhaseLabel.textContent = 'Orbital shell';
    else portalPhaseLabel.textContent = 'Entering Visualiser';
  }

  // Reset handover guard once user scrolls back near the very top
  if (progress <= 0.01) {
    portalHandoverDone = false;
  }

  // Phase 4: trigger seamless handover into the real 3D Visualiser
  if (!portalHandoverDone && progress >= 0.96) {
    portalHandoverDone = true;
    navigateWithTransition('/visualiser', 'visualiser', { preLaunched: true });
  }
}

function requestScrollUpdate() {
  if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollPortal);
}

// Event bindings for the background video loop (independent of text cycle)
if (video) {
  video.addEventListener('playing', () => {
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
  });
  video.addEventListener('error', () => {
    setHeroState('fallback');
  });
}

const onVisibilityChange = () => {
  if (document.hidden) {
    pauseTextCycle();
    if (video && !shouldUseReducedMotion() && hero?.dataset.state !== 'fallback' && !video.paused) {
      video.pause();
    }
  } else {
    if (video && !shouldUseReducedMotion() && hero?.dataset.state === 'playing') {
      video.play().catch(() => {});
    }
    startTextCycle(false);
  }
};
document.addEventListener('visibilitychange', onVisibilityChange);

if (playIntroBtn) {
  playIntroBtn.addEventListener('click', () => {
    if (!video) return;
    video.muted = true;
    ensureLoopSource();
    video.play()
      .then(() => {
        setHeroState('playing');
        scheduleDeferredAssets();
      })
      .catch(() => {
        setHeroState('fallback');
      });
  });
}

// Primary CTA launches the cinematic transition directly into the 3D Visualiser
const enterOrbitalBtn = $('enterOrbitalBtn');
if (enterOrbitalBtn) {
  enterOrbitalBtn.addEventListener('click', (event) => {
    event.preventDefault();
    navigateWithTransition('/visualiser', 'visualiser');
  });
}

// Secondary overview button smoothly scrolls to the scientific platform overview
const overviewLink = $('overviewLink');
if (overviewLink) {
  overviewLink.addEventListener('click', (event) => {
    const target = $('platformOverview');
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: shouldUseReducedMotion() ? 'auto' : 'smooth' });
  });
}

// Legacy scroll cue safeguard
if (heroScrollCue) {
  heroScrollCue.addEventListener('click', (event) => {
    event.preventDefault();
    navigateWithTransition('/visualiser', 'visualiser');
  });
}

// Hydrate live catalogue snapshot strip from /api/catalogue/status (never hardcoded)
async function hydrateCatalogueSnapshot() {
  const totalEl = $('snapTotal');
  const ageEl = $('snapMedianAge');
  const staleEl = $('snapStale');
  const srcEl = $('snapSource');
  const noteEl = $('snapNote');
  if (!totalEl || !ageEl || !staleEl || !srcEl) return;
  try {
    const res = await fetch('/api/catalogue/status', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const total = Number(data.totalObjects ?? data.summary?.totalObjects);
    const medHours = Number(data.medianTleAgeHours ?? data.summary?.medianTleAgeHours);
    const stale = Number(data.staleTleCount ?? data.summary?.staleTleCount);
    totalEl.textContent = Number.isFinite(total) ? total.toLocaleString() : 'Unavailable';
    ageEl.textContent = Number.isFinite(medHours)
      ? (medHours < 48 ? `${medHours.toFixed(1)} h` : `${(medHours / 24).toFixed(1)} d`)
      : 'Unavailable';
    staleEl.textContent = Number.isFinite(stale) ? stale.toLocaleString() : 'Unavailable';
    const src = data.source || 'unavailable';
    srcEl.textContent = src === 'keeptrack' ? 'KeepTrack V4' : (src === 'celestrak-fallback' ? 'CelesTrak Fallback' : src);
    if (noteEl && data.fetchedAt) {
      noteEl.textContent = `Server snapshot retrieved ${data.fetchedAt}. Mean SGP4/SDP4 orbital elements (TEME / GMST / UTC) — not live telemetry or covariance.`;
    }
  } catch {
    totalEl.textContent = 'Unavailable';
    ageEl.textContent = '—';
    staleEl.textContent = '—';
    srcEl.textContent = 'Offline / Pending';
  }
}
void hydrateCatalogueSnapshot();

const onReducedMotionChange = (event) => {
  if (event.matches) {
    if (video) video.pause();
    setHeroState('reduced');
    if (portalCanvas) portalCanvas.style.opacity = '0';
  } else {
    void startLoopingVideo();
  }
  renderTextAtTime(readCycleTime());
};
if (reducedMotionQuery.addEventListener) reducedMotionQuery.addEventListener('change', onReducedMotionChange);
else if (reducedMotionQuery.addListener) reducedMotionQuery.addListener(onReducedMotionChange);

window.addEventListener('scroll', requestScrollUpdate, { passive: true });
window.addEventListener('resize', () => {
  if (lastProgress > 0.04) renderPortalFrame(lastProgress);
});

// Shared cinematic transition system across all modules
initOrbitalTransitions({
  page: 'home',
  onRestore: () => {
    // Coming back from /visualiser via Browser Back (bfcache): reset scroll & restart uniform text cycle cleanly
    portalHandoverDone = false;
    window.scrollTo(0, 0);
    updateScrollPortal();
    if (!shouldUseReducedMotion() && video && hero?.dataset.state !== 'fallback') {
      video.play().catch(() => {});
    }
    startTextCycle(true);
  }
});

// Handle browser Back/Forward return (even without bfcache) so we reset scroll cleanly to the homepage
const navEntry = performance.getEntriesByType?.('navigation')?.[0];
const returningHome = consumeReturningHomeFlag() || navEntry?.type === 'back_forward';
if (returningHome) {
  portalHandoverDone = false;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
}

// Start all three independent systems cleanly on page entry
if (shouldUseReducedMotion()) {
  setHeroState('reduced');
} else {
  setHeroState('initializing');
  void startLoopingVideo();
}
startTextCycle(true);
updateScrollPortal();

window.addEventListener('pagehide', () => {
  clearWatchdog();
  stopTextCycle();
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  window.removeEventListener('scroll', requestScrollUpdate);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  if (reducedMotionQuery.removeEventListener) reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
  else if (reducedMotionQuery.removeListener) reducedMotionQuery.removeListener(onReducedMotionChange);
});
