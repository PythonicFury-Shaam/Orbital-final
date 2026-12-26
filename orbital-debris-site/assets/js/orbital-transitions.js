/* ORBITAL — Shared Cinematic Navigation & Transition Engine */
const TX_STORAGE_KEY = 'orbital:tx';
const RETURNED_HOME_KEY = 'orbital:returnedHome';

const DESTINATION_META = {
  visualiser: { kicker: 'Earth & Orbital Environment', title: '3D Visualiser', duration: 640 },
  traffic: { kicker: 'Congestion & Satellite Networks', title: 'Traffic Analysis', duration: 620 },
  trajectory: { kicker: 'Keplerian Maneuvers & Paths', title: 'Trajectory Lab', duration: 600 },
  observatory: { kicker: 'Provenance, Freshness & Gaps', title: 'Data Observatory', duration: 580 },
  sustainability: { kicker: 'Long-Term Stewardship & Scenarios', title: 'Sustainability Observatory', duration: 600 },
  analyst: { kicker: 'Observation to Insight', title: 'AI Orbital Analyst', duration: 500 },
  home: { kicker: 'Orbital Overview', title: 'ORBITAL', duration: 480 }
};

let overlayEl = null;
let canvasEl = null;
let ctx = null;
let kickerEl = null;
let titleEl = null;
let barEl = null;
let skipBtnEl = null;

let activeState = 'idle'; // 'idle' | 'exiting' | 'entering'
let activeRaf = 0;
let activeTimer = 0;
let activeSkipHandler = null;
let currentPageKey = 'home';

const starSeeds = Array.from({ length: 140 }, (_, i) => {
  const a = ((i * 137.508) % 360) * (Math.PI / 180);
  const r = 0.08 + ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.92;
  const speed = 0.45 + ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.95;
  const size = 0.8 + ((i * 7) % 10) * 0.14;
  return { a, r, speed, size, hue: i % 9 === 0 ? 195 : i % 17 === 0 ? 38 : 210 };
});

export function shouldUseReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function inferDestination(href) {
  if (!href) return null;
  if (href === '#aiAnalyst' || href.endsWith('#aiAnalyst')) return 'analyst';
  try {
    const u = new URL(href, window.location.origin);
    if (u.origin !== window.location.origin) return null;
    if (u.hash === '#aiAnalyst') return 'analyst';
    const p = u.pathname.replace(/\/+$/, '') || '/';
    if (p === '/') return 'home';
    if (p === '/visualiser') return 'visualiser';
    if (p === '/traffic-analysis') return 'traffic';
    if (p === '/trajectory-lab') return 'trajectory';
    if (p === '/data-observatory') return 'observatory';
    if (p === '/sustainability-observatory') return 'sustainability';
    return null;
  } catch {
    return null;
  }
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function ensureOverlay() {
  if (overlayEl) return overlayEl;
  overlayEl = document.createElement('div');
  overlayEl.className = 'orbital-tx-overlay';
  overlayEl.id = 'orbitalTransitionOverlay';
  overlayEl.setAttribute('aria-hidden', 'true');
  overlayEl.setAttribute('role', 'dialog');
  overlayEl.setAttribute('aria-label', 'Scene transition');

  canvasEl = document.createElement('canvas');
  canvasEl.className = 'orbital-tx-canvas';
  canvasEl.id = 'orbitalTransitionCanvas';

  const vignette = document.createElement('div');
  vignette.className = 'orbital-tx-vignette';

  const hud = document.createElement('div');
  hud.className = 'orbital-tx-hud';

  kickerEl = document.createElement('span');
  kickerEl.className = 'orbital-tx-kicker';

  titleEl = document.createElement('strong');
  titleEl.className = 'orbital-tx-title';

  const track = document.createElement('div');
  track.className = 'orbital-tx-track';
  barEl = document.createElement('i');
  barEl.className = 'orbital-tx-bar';
  track.append(barEl);

  hud.append(kickerEl, titleEl, track);

  skipBtnEl = document.createElement('button');
  skipBtnEl.type = 'button';
  skipBtnEl.className = 'orbital-tx-skip';
  skipBtnEl.textContent = 'Skip →';
  skipBtnEl.addEventListener('click', () => {
    if (activeSkipHandler) activeSkipHandler();
  });

  overlayEl.append(canvasEl, vignette, hud, skipBtnEl);
  document.body.append(overlayEl);
  ctx = canvasEl.getContext('2d');
  return overlayEl;
}

function resizeCanvas() {
  if (!canvasEl || !ctx) return { w: 1, h: 1 };
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvasEl.width !== Math.round(w * dpr) || canvasEl.height !== Math.round(h * dpr)) {
    canvasEl.width = Math.round(w * dpr);
    canvasEl.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawVisualiserFrame(c, w, h, p) {
  // Camera push-in through space toward Earth's cyan atmospheric limb
  const e = easeInOutCubic(p);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.hypot(w, h) * 0.58;

  const bg = c.createRadialGradient(cx, cy, 0, cx, cy, maxR);
  bg.addColorStop(0, `rgba(14, 52, 84, ${0.28 + e * 0.42})`);
  bg.addColorStop(0.42, `rgba(5, 18, 34, ${0.95})`);
  bg.addColorStop(1, '#02060e');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);

  // Radial accelerating stars
  c.lineCap = 'round';
  for (let i = 0; i < starSeeds.length; i += 1) {
    const s = starSeeds[i];
    const dist = (s.r * 0.5 + e * s.speed * 0.85) * maxR;
    const prev = Math.max(0, dist - (8 + e * 52 * s.speed));
    const x1 = cx + Math.cos(s.a) * prev;
    const y1 = cy + Math.sin(s.a) * prev;
    const x2 = cx + Math.cos(s.a) * dist;
    const y2 = cy + Math.sin(s.a) * dist;
    const alpha = Math.min(0.9, (1 - Math.abs(p - 0.5) * 0.4) * (0.28 + s.speed * 0.42));
    c.strokeStyle = `hsla(${s.hue}, 78%, 82%, ${alpha})`;
    c.lineWidth = s.size;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  // Expanding Earth horizon glow & concentric orbital ellipses
  const earthR = Math.min(w, h) * (0.12 + e * 0.28);
  const rim = c.createRadialGradient(cx, cy, earthR * 0.72, cx, cy, earthR * 1.48);
  rim.addColorStop(0, `rgba(8, 32, 56, ${0.4 + e * 0.45})`);
  rim.addColorStop(0.56, `rgba(56, 217, 245, ${0.14 + e * 0.34})`);
  rim.addColorStop(1, 'rgba(56, 217, 245, 0)');
  c.fillStyle = rim;
  c.beginPath();
  c.arc(cx, cy, earthR * 1.48, 0, Math.PI * 2);
  c.fill();

  const rings = [
    { rx: 1.38, ry: 0.44, tilt: -0.36, color: '56,217,245', alpha: 0.62 },
    { rx: 1.62, ry: 0.58, tilt: 0.48, color: '245,158,11', alpha: 0.38 },
    { rx: 1.88, ry: 0.36, tilt: -0.14, color: '148,210,245', alpha: 0.32 }
  ];
  rings.forEach((ring, idx) => {
    const startAngle = -Math.PI * 0.6 + idx * 0.8 + e * 0.55;
    const span = Math.PI * 2 * Math.min(1, e * 1.15);
    c.save();
    c.translate(cx, cy);
    c.rotate(ring.tilt);
    c.strokeStyle = `rgba(${ring.color}, ${ring.alpha * (0.45 + e * 0.55)})`;
    c.lineWidth = idx === 0 ? 1.5 : 1.0;
    c.beginPath();
    c.ellipse(0, 0, earthR * ring.rx, earthR * ring.ry, 0, startAngle, startAngle + span);
    c.stroke();

    // Small moving satellite marker on orbital arc
    const mx = Math.cos(startAngle + span) * earthR * ring.rx;
    const my = Math.sin(startAngle + span) * earthR * ring.ry;
    c.fillStyle = `rgba(${ring.color}, 0.95)`;
    c.beginPath();
    c.arc(mx, my, idx === 0 ? 3.2 : 2.3, 0, Math.PI * 2);
    c.fill();
    c.restore();
  });
}

function drawTrafficFrame(c, w, h, p) {
  // Camera pull-back revealing layered orbital shells & network concentration
  const e = easeOutCubic(p);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const scale = 1.65 - e * 0.68;

  c.fillStyle = '#020710';
  c.fillRect(0, 0, w, h);

  // Faint radial glow around unseen Earth core
  const coreR = Math.min(w, h) * 0.14 * scale;
  const glow = c.createRadialGradient(cx, cy, coreR * 0.6, cx, cy, coreR * 2.4);
  glow.addColorStop(0, 'rgba(18, 62, 92, 0.34)');
  glow.addColorStop(0.55, 'rgba(24, 92, 128, 0.12)');
  glow.addColorStop(1, 'rgba(2, 7, 16, 0)');
  c.fillStyle = glow;
  c.beginPath();
  c.arc(cx, cy, coreR * 2.4, 0, Math.PI * 2);
  c.fill();

  // Pull back revealing multi-inclination orbital bands
  const count = 9;
  for (let i = 0; i < count; i += 1) {
    const ratio = i / (count - 1);
    const rx = Math.min(w, h) * (0.20 + ratio * 0.34) * scale;
    const ry = rx * (0.26 + (i % 3) * 0.11);
    const tilt = -0.78 + ratio * 1.56;
    const amber = i === 2 || i === 6;
    const alpha = Math.min(0.65, e * (amber ? 0.56 : 0.4));
    c.save();
    c.translate(cx, cy);
    c.rotate(tilt);
    c.strokeStyle = amber ? `rgba(245, 158, 11, ${alpha})` : `rgba(56, 217, 245, ${alpha})`;
    c.lineWidth = amber ? 1.35 : 0.95;
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    c.stroke();

    // Distributed orbital objects (purely geometric motion cues)
    const dots = 4 + (i % 3) * 2;
    for (let d = 0; d < dots; d += 1) {
      const a = (d / dots) * Math.PI * 2 + e * (i % 2 ? 0.9 : -0.7) + i;
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry;
      c.fillStyle = amber ? 'rgba(251, 191, 36, 0.85)' : 'rgba(124, 235, 255, 0.82)';
      c.beginPath();
      c.arc(x, y, amber ? 2.4 : 1.9, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}

function drawTrajectoryFrame(c, w, h, p) {
  // Follow a spacecraft curving cleanly along an elliptical orbital transfer path
  const e = easeInOutCubic(p);
  const cx = w * 0.5;
  const cy = h * 0.54;
  const rx = Math.min(w * 0.44, 520);
  const ry = Math.min(h * 0.28, 220);

  c.fillStyle = '#02060e';
  c.fillRect(0, 0, w, h);

  // Subtle background starfield drifting counter to camera motion
  for (let i = 0; i < 65; i += 1) {
    const s = starSeeds[i];
    const sx = ((Math.cos(s.a) * 0.5 + 0.5) * w + (1 - e) * 60 * s.speed) % w;
    const sy = ((Math.sin(s.a) * 0.5 + 0.5) * h + e * 28 * s.speed) % h;
    c.fillStyle = `rgba(195, 225, 245, ${0.18 + s.speed * 0.3})`;
    c.fillRect(sx, sy, s.size, s.size);
  }

  c.save();
  c.translate(cx, cy);
  c.rotate(-0.22);

  // Faint reference baseline orbit (dashed)
  c.setLineDash([4, 7]);
  c.strokeStyle = 'rgba(148, 176, 204, 0.28)';
  c.lineWidth = 1;
  c.beginPath();
  c.ellipse(0, 0, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
  c.stroke();
  c.setLineDash([]);

  // Primary luminous transfer arc drawn progressively
  const startA = Math.PI * 0.92;
  const endA = startA + e * Math.PI * 1.48;
  c.strokeStyle = 'rgba(56, 217, 245, 0.82)';
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, startA, endA);
  c.stroke();

  // Leading spacecraft vector & tangent line
  const px = Math.cos(endA) * rx;
  const py = Math.sin(endA) * ry;
  const tx = -Math.sin(endA) * rx;
  const ty = Math.cos(endA) * ry;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;

  c.strokeStyle = 'rgba(245, 158, 11, 0.85)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(px, py);
  c.lineTo(px + ux * 54, py + uy * 54);
  c.stroke();

  const halo = c.createRadialGradient(px, py, 0, px, py, 22);
  halo.addColorStop(0, 'rgba(124, 235, 255, 0.95)');
  halo.addColorStop(0.3, 'rgba(56, 217, 245, 0.35)');
  halo.addColorStop(1, 'rgba(56, 217, 245, 0)');
  c.fillStyle = halo;
  c.beginPath();
  c.arc(px, py, 22, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#f2fcff';
  c.beginPath();
  c.arc(px, py, 3.8, 0, Math.PI * 2);
  c.fill();

  c.restore();
}

function drawAnalystFrame(c, w, h, p) {
  // Calm alignment from tilted orbital paths into structured analytical meridians
  const e = easeInOutCubic(p);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = Math.min(w, h) * 0.24;

  c.fillStyle = '#030811';
  c.fillRect(0, 0, w, h);

  // Subtle cross-axis horizon line extending cleanly
  c.strokeStyle = `rgba(116, 192, 226, ${0.12 + e * 0.24})`;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(cx - r * (1.2 + e * 1.4), cy);
  c.lineTo(cx + r * (1.2 + e * 1.4), cy);
  c.stroke();

  // Tilted orbits converging smoothly to calm concentric alignment
  [0, 1, 2].forEach((idx) => {
    const startTilt = (idx - 1) * 0.52;
    const tilt = startTilt * (1 - e);
    const ryFactor = 0.34 + e * (0.22 + idx * 0.14);
    c.save();
    c.translate(cx, cy);
    c.rotate(tilt);
    c.strokeStyle = idx === 1 ? `rgba(56, 217, 245, ${0.42 + e * 0.36})` : `rgba(148, 198, 228, ${0.24 + e * 0.18})`;
    c.lineWidth = idx === 1 ? 1.5 : 1;
    c.beginPath();
    c.ellipse(0, 0, r * (0.85 + idx * 0.24), r * ryFactor, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  });

  // Minimal calibration ticks
  const tickAlpha = e * 0.65;
  c.strokeStyle = `rgba(124, 235, 255, ${tickAlpha})`;
  for (let i = -2; i <= 2; i += 1) {
    const tx = cx + i * r * 0.42;
    c.beginPath();
    c.moveTo(tx, cy - 5);
    c.lineTo(tx, cy + 5);
    c.stroke();
  }
}

function drawHomeFrame(c, w, h, p) {
  const e = easeOutCubic(p);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.hypot(w, h) * 0.55;
  const bg = c.createRadialGradient(cx, cy, 0, cx, cy, maxR);
  bg.addColorStop(0, `rgba(18, 58, 92, ${0.38 * (1 - e * 0.45)})`);
  bg.addColorStop(0.55, 'rgba(4, 12, 24, 0.94)');
  bg.addColorStop(1, '#02060e');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);

  c.strokeStyle = `rgba(119, 216, 232, ${0.45 * (1 - e * 0.35)})`;
  c.lineWidth = 1.2;
  c.beginPath();
  c.ellipse(cx, cy, Math.min(w, h) * (0.28 + e * 0.14), Math.min(w, h) * (0.09 + e * 0.04), -0.22, 0, Math.PI * 2);
  c.stroke();
}

function drawByMode(mode, p) {
  if (!ctx) return;
  const { w, h } = resizeCanvas();
  if (mode === 'visualiser') drawVisualiserFrame(ctx, w, h, p);
  else if (mode === 'traffic') drawTrafficFrame(ctx, w, h, p);
  else if (mode === 'trajectory') drawTrajectoryFrame(ctx, w, h, p);
  else if (mode === 'analyst') drawAnalystFrame(ctx, w, h, p);
  else drawHomeFrame(ctx, w, h, p);
}

function clearActiveAnimation() {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf);
    activeRaf = 0;
  }
  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = 0;
  }
  activeSkipHandler = null;
}

function hideOverlayImmediate() {
  clearActiveAnimation();
  activeState = 'idle';
  if (overlayEl) {
    overlayEl.classList.remove('is-active', 'is-fading-out');
    overlayEl.setAttribute('aria-hidden', 'true');
  }
}

function showOverlay(mode, initialProgress = 0) {
  const el = ensureOverlay();
  const meta = DESTINATION_META[mode] || DESTINATION_META.visualiser;
  kickerEl.textContent = meta.kicker;
  titleEl.textContent = meta.title;
  if (barEl) barEl.style.transform = `scaleX(${initialProgress.toFixed(3)})`;
  el.classList.remove('is-fading-out');
  el.classList.add('is-active');
  el.setAttribute('aria-hidden', 'false');
  drawByMode(mode, initialProgress);
}

function focusAiAnalystSection() {
  const target = document.getElementById('aiAnalyst');
  if (!target) return false;
  target.scrollIntoView({ behavior: shouldUseReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  target.classList.remove('is-orbital-spotlight');
  void target.offsetWidth;
  target.classList.add('is-orbital-spotlight');
  const input = target.querySelector('input[type="text"], textarea');
  if (input) {
    setTimeout(() => input.focus({ preventScroll: true }), 260);
  }
  return true;
}

function savePendingTransition(destination, sourcePath = window.location.pathname) {
  try {
    sessionStorage.setItem(TX_STORAGE_KEY, JSON.stringify({ destination, sourcePath, ts: Date.now() }));
  } catch {
    // Ignore storage restriction errors
  }
}

export function markReturningHome() {
  try {
    sessionStorage.setItem(RETURNED_HOME_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

export function consumeReturningHomeFlag() {
  try {
    const val = sessionStorage.getItem(RETURNED_HOME_KEY);
    if (!val) return false;
    sessionStorage.removeItem(RETURNED_HOME_KEY);
    return Date.now() - Number(val) < 12000;
  } catch {
    return false;
  }
}

export function consumePendingArrival() {
  try {
    const raw = sessionStorage.getItem(TX_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(TX_STORAGE_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.destination !== 'string') return null;
    if (Date.now() - Number(parsed.ts || 0) > 10000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function navigateWithTransition(href, destination, { preLaunched = false } = {}) {
  const dest = destination || inferDestination(href) || 'visualiser';

  if (dest === 'home') {
    markReturningHome();
  }

  // Same-page AI Analyst transition
  if (dest === 'analyst') {
    const samePageAnalyst = (href === '#aiAnalyst') ||
      (document.getElementById('aiAnalyst') && (currentPageKey === 'visualiser' && href.includes('/visualiser#aiAnalyst')));
    if (samePageAnalyst) {
      if (shouldUseReducedMotion()) {
        focusAiAnalystSection();
        return;
      }
      if (activeState !== 'idle') return;
      activeState = 'exiting';
      const dur = DESTINATION_META.analyst.duration;
      showOverlay('analyst', 0);
      const t0 = performance.now();
      const finish = () => {
        clearActiveAnimation();
        focusAiAnalystSection();
        overlayEl.classList.add('is-fading-out');
        overlayEl.classList.remove('is-active');
        activeState = 'entering';
        activeTimer = setTimeout(hideOverlayImmediate, 420);
      };
      activeSkipHandler = finish;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        drawByMode('analyst', p);
        if (barEl) barEl.style.transform = `scaleX(${p.toFixed(3)})`;
        if (p < 1) activeRaf = requestAnimationFrame(step);
        else finish();
      };
      activeRaf = requestAnimationFrame(step);
      activeTimer = setTimeout(finish, dur + 350);
      return;
    }
  }

  if (shouldUseReducedMotion()) {
    window.location.href = href;
    return;
  }

  if (activeState !== 'idle') return;
  activeState = 'exiting';
  savePendingTransition(dest);

  const meta = DESTINATION_META[dest] || DESTINATION_META.visualiser;
  const dur = preLaunched ? 260 : meta.duration;
  const startProgress = preLaunched ? 0.68 : 0;

  showOverlay(dest, startProgress);

  let navigated = false;
  const doNavigate = () => {
    if (navigated) return;
    navigated = true;
    clearActiveAnimation();
    window.location.href = href;
  };

  activeSkipHandler = doNavigate;

  const t0 = performance.now();
  const step = (now) => {
    const raw = Math.min(1, (now - t0) / dur);
    const p = startProgress + (1 - startProgress) * raw;
    drawByMode(dest, p);
    if (barEl) barEl.style.transform = `scaleX(${p.toFixed(3)})`;
    if (raw < 1) activeRaf = requestAnimationFrame(step);
    else doNavigate();
  };
  activeRaf = requestAnimationFrame(step);
  // Hard safety guard so a slow frame can never trap navigation
  activeTimer = setTimeout(doNavigate, dur + 450);
}

function playArrival(mode, onArrive) {
  if (typeof onArrive === 'function') {
    onArrive(mode);
  }
  if (mode === 'analyst' || window.location.hash === '#aiAnalyst') {
    setTimeout(focusAiAnalystSection, 180);
  }
  if (shouldUseReducedMotion()) {
    hideOverlayImmediate();
    return;
  }

  document.documentElement.classList.add('orbital-page-entering');
  activeState = 'entering';
  showOverlay(mode, 1);
  if (barEl) barEl.style.transform = 'scaleX(1)';

  const finish = () => {
    clearActiveAnimation();
    if (overlayEl) {
      overlayEl.classList.add('is-fading-out');
      overlayEl.classList.remove('is-active');
    }
    activeTimer = setTimeout(() => {
      hideOverlayImmediate();
      document.documentElement.classList.remove('orbital-page-entering');
    }, 520);
  };

  activeSkipHandler = () => {
    hideOverlayImmediate();
    document.documentElement.classList.remove('orbital-page-entering');
  };

  // Hold briefly so the first frame of the live destination scene paints underneath
  requestAnimationFrame(() => requestAnimationFrame(finish));
  activeTimer = setTimeout(finish, 400);
}

export function initOrbitalTransitions({ page = 'home', onArrive = null, onRestore = null } = {}) {
  currentPageKey = page;

  // Handle pending arrival transition saved by the previous page
  const pending = consumePendingArrival();
  if (pending) {
    playArrival(pending.destination, onArrive);
  } else if (window.location.hash === '#aiAnalyst' && page === 'visualiser') {
    setTimeout(focusAiAnalystSection, 280);
  }

  // Intercept internal module navigation links cleanly
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    if (link.target === '_blank' || link.hasAttribute('download')) return;
    if (link.dataset.chapterTarget || link.dataset.noTransition !== undefined) return;

    const href = link.getAttribute('href');
    if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
    if (href.startsWith('#') && href !== '#aiAnalyst') return;

    const dest = inferDestination(href);
    if (!dest) return;

    // Avoid redundant transition if clicking the link to the exact page we are already on (except #aiAnalyst)
    const targetPath = new URL(href, window.location.origin).pathname.replace(/\/+$/, '') || '/';
    const herePath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (targetPath === herePath && dest !== 'analyst') return;

    event.preventDefault();
    navigateWithTransition(href, dest);
  });

  // Escape always cancels/skips any active transition
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && activeState !== 'idle' && activeSkipHandler) {
      activeSkipHandler();
    }
  });

  // Back/forward cache safety — never leave an exit overlay frozen over the page
  window.addEventListener('pageshow', (event) => {
    hideOverlayImmediate();
    document.documentElement.classList.remove('orbital-page-entering');
    if (event.persisted && typeof onRestore === 'function') {
      onRestore();
    }
  });
}
