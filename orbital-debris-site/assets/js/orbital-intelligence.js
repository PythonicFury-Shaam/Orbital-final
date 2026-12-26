/* ORBITAL — the shared orbital intelligence ("Kepler").
 *
 * One intelligence, one visual language, one state system. Designed as a
 * celestial astrolabe-clock: an engraved tick ring, a translucent enamel dial,
 * sweeping hands and a living optical aperture inside two inclined orbital
 * rings with satellite nodes and fine particles. The same character is hosted
 * by the Learn dock, the learning invitation and the AI Analyst panel, and all
 * instances share the single state store below.
 *
 * Rendering: a small canvas scene per instance, driven by one shared
 * requestAnimationFrame loop (paused when no instance is visible or when
 * prefers-reduced-motion is set). No network calls, no dependencies. When
 * canvas 2D is unavailable (e.g. minimal DOM test harnesses) a static SVG
 * astrolabe glyph is produced instead so the DOM contract stays intact.
 */

export const INTELLIGENCE_STATES = Object.freeze({
  IDLE: 'idle',
  ATTENTION: 'attention',
  THINKING: 'thinking',
  EXPLAINING: 'explaining',
  SUCCESS: 'success',
  CONCERN: 'concern',
  UNAVAILABLE: 'unavailable'
});

export const INTELLIGENCE_STATE_LIST = Object.freeze(Object.values(INTELLIGENCE_STATES));

export const INTELLIGENCE_NAME = 'Kepler';
export const INTELLIGENCE_LABEL = 'ORBITAL Intelligence';

export const INTELLIGENCE_STATE_TEXT = Object.freeze({
  idle: 'Standing by',
  attention: 'Attention',
  thinking: 'Thinking',
  explaining: 'Explaining',
  success: 'Success',
  concern: 'Concern',
  unavailable: 'Unavailable'
});

const STATE_SET = new Set(INTELLIGENCE_STATE_LIST);

export function isValidIntelligenceState(value) {
  return typeof value === 'string' && STATE_SET.has(value);
}

/* -------------------------------------------------------------------------- */
/* Shared state store — base (context) < activity (AI lifecycle) < pulse       */
/* -------------------------------------------------------------------------- */

let baseState = 'idle';
let activityState = null;
let pulseState = null;
let pulseTimer = null;
let currentState = 'idle';
const stateListeners = new Set();

export function getIntelligenceState() {
  return currentState;
}

function recompute() {
  const next = pulseState || activityState || baseState;
  const safe = isValidIntelligenceState(next) ? next : 'idle';
  if (safe === currentState) return currentState;
  currentState = safe;
  for (const fn of Array.from(stateListeners)) {
    try { fn(currentState); } catch {}
  }
  return currentState;
}

/** Resting state from the learning context (explaining when the panel is open, else idle). */
export function setIntelligenceBase(state) {
  baseState = isValidIntelligenceState(state) ? state : 'idle';
  return recompute();
}

/** Long-running activity state from a live session (e.g. AI Analyst thinking/explaining/unavailable). */
export function setIntelligenceActivity(state) {
  activityState = state === null || state === undefined
    ? null
    : (isValidIntelligenceState(state) ? state : null);
  return recompute();
}

/** Short-lived reaction (success, attention, concern...) that returns to the resting state. */
export function pulseIntelligence(state, ttlMs = 1600) {
  if (!isValidIntelligenceState(state)) return currentState;
  if (pulseTimer) { clearTimeout(pulseTimer); pulseTimer = null; }
  pulseState = state;
  recompute();
  if (typeof setTimeout === 'function') {
    pulseTimer = setTimeout(() => {
      pulseTimer = null;
      pulseState = null;
      recompute();
    }, Math.max(200, Number(ttlMs) || 1600));
    if (typeof pulseTimer?.unref === 'function') pulseTimer.unref();
  }
  return currentState;
}

export function resetIntelligenceState() {
  if (pulseTimer) { clearTimeout(pulseTimer); pulseTimer = null; }
  baseState = 'idle';
  activityState = null;
  pulseState = null;
  return recompute();
}

/** Subscribe to state changes. Returns an unsubscribe function (does not fire immediately). */
export function subscribeIntelligenceState(fn) {
  if (typeof fn !== 'function') return () => {};
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
}

/* -------------------------------------------------------------------------- */
/* Character palettes and motion profiles                                     */
/* -------------------------------------------------------------------------- */

const PALETTES = Object.freeze({
  idle: { core: [226, 252, 255], a: [72, 206, 236], b: [92, 138, 246], c: [170, 132, 255], d: [236, 170, 242], glow: [36, 138, 200], enamel: [6, 18, 34], metal: [146, 190, 216] },
  attention: { core: [244, 255, 255], a: [104, 232, 255], b: [126, 174, 255], c: [192, 150, 255], d: [244, 196, 255], glow: [72, 188, 248], enamel: [8, 22, 42], metal: [176, 222, 242] },
  thinking: { core: [226, 248, 255], a: [80, 188, 255], b: [110, 142, 255], c: [160, 122, 255], d: [206, 132, 252], glow: [52, 126, 244], enamel: [6, 17, 38], metal: [132, 178, 228] },
  explaining: { core: [232, 253, 255], a: [68, 226, 248], b: [104, 160, 255], c: [184, 144, 255], d: [248, 170, 255], glow: [54, 162, 236], enamel: [7, 20, 38], metal: [160, 212, 238] },
  success: { core: [234, 255, 242], a: [62, 218, 160], b: [64, 190, 236], c: [168, 244, 210], d: [206, 244, 154], glow: [42, 190, 142], enamel: [7, 24, 26], metal: [164, 232, 204] },
  concern: { core: [255, 242, 218], a: [245, 166, 48], b: [248, 142, 86], c: [253, 214, 94], d: [251, 128, 142], glow: [198, 118, 30], enamel: [22, 14, 8], metal: [224, 186, 132] },
  unavailable: { core: [226, 218, 226], a: [166, 126, 146], b: [126, 116, 156], c: [104, 100, 128], d: [146, 108, 122], glow: [80, 66, 88], enamel: [10, 10, 18], metal: [126, 118, 132] }
});

const PALETTE_KEYS = ['core', 'a', 'b', 'c', 'd', 'glow', 'enamel', 'metal'];

// Motion profiles keep their historical keys (orbit, pulseAmp, pulseRate, glow,
// wobble, trail, dim) and add dial-specific parameters (iris, sweep, hand).
const MOTION = Object.freeze({
  idle: { orbit: 1, pulseAmp: 0.045, pulseRate: 0.4, pingEvery: 0, glow: 1, wobble: 0, trail: 0.4, focus: 0, dim: 1, iris: 1, sweep: 0, handSpeed: 0.12, rippleRate: 0 },
  attention: { orbit: 1.45, pulseAmp: 0.07, pulseRate: 0.85, pingEvery: 2.2, glow: 1.22, wobble: 0, trail: 0.6, focus: 1, dim: 1, iris: 1.12, sweep: 0.9, handSpeed: 0.35, rippleRate: 0 },
  thinking: { orbit: 2.35, pulseAmp: 0.08, pulseRate: 1.2, pingEvery: 1.3, glow: 1.08, wobble: 0, trail: 0.78, focus: 0, dim: 1, iris: 0.78, sweep: 2.6, handSpeed: 1.9, rippleRate: 0 },
  explaining: { orbit: 1.5, pulseAmp: 0.09, pulseRate: 1.1, pingEvery: 1.1, glow: 1.16, wobble: 0, trail: 0.84, focus: 0, dim: 1, iris: 1.15, sweep: 0, handSpeed: 0.52, rippleRate: 0.85 },
  success: { orbit: 1.55, pulseAmp: 0.12, pulseRate: 1.6, pingEvery: 0.75, glow: 1.4, wobble: 0, trail: 0.92, focus: 0, dim: 1, iris: 1.22, sweep: 0, handSpeed: 2.4, rippleRate: 1.5 },
  concern: { orbit: 0.7, pulseAmp: 0.045, pulseRate: 0.32, pingEvery: 2.8, glow: 0.9, wobble: 0.075, trail: 0.32, focus: 0, dim: 1, iris: 0.56, sweep: 0, handSpeed: 0.09, rippleRate: 0 },
  unavailable: { orbit: 0.2, pulseAmp: 0.018, pulseRate: 0.18, pingEvery: 0, glow: 0.45, wobble: 0.02, trail: 0.12, focus: 0, dim: 0.62, iris: 0.18, sweep: 0, handSpeed: 0.02, rippleRate: 0 }
});

// Two inclined orbital rings around the astrolabe dial (rx/ry in 0–100 units).
const RINGS = Object.freeze([
  Object.freeze({ rx: 46, ry: 13.5, rot: -0.42, speed: 0.48, phase: 0.4, tint: 'a', width: 1.3, node: 2.5 }),
  Object.freeze({ rx: 39, ry: 10.5, rot: 0.88, speed: -0.66, phase: 2.1, tint: 'b', width: 1.05, node: 2.1 })
]);

const SIZE_PX = Object.freeze({ sm: 30, md: 44, lg: 56, xl: 72 });
const TAU = Math.PI * 2;

function clampRgb(rgb) {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0]))),
    Math.max(0, Math.min(255, Math.round(rgb[1]))),
    Math.max(0, Math.min(255, Math.round(rgb[2])))
  ];
}

function rgba(rgb, a) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
}

function copyPalette(p) {
  const out = {};
  for (const k of PALETTE_KEYS) out[k] = p[k].slice();
  return out;
}

function lerpPalette(from, to, t) {
  const out = {};
  for (const k of PALETTE_KEYS) {
    out[k] = clampRgb([
      from[k][0] + (to[k][0] - from[k][0]) * t,
      from[k][1] + (to[k][1] - from[k][1]) * t,
      from[k][2] + (to[k][2] - from[k][2]) * t
    ]);
  }
  return out;
}

function makeParticles(count, detail) {
  let seed = 20261226;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const out = [];
  const n = detail >= 2 ? count : (detail === 1 ? Math.round(count * 0.7) : Math.round(count * 0.45));
  for (let i = 0; i < n; i += 1) {
    out.push({
      ang: rnd() * TAU,
      rad: 16 + rnd() * 27,
      speed: 0.12 + rnd() * 0.35,
      tw: rnd() * TAU,
      size: 0.55 + rnd() * 0.75,
      tint: rnd() < 0.3 ? 'd' : 'a'
    });
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Shared animation loop                                                      */
/* -------------------------------------------------------------------------- */

const activeInstances = new Set();
let rafId = null;

function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function anyInstanceNeedsFrames() {
  for (const inst of activeInstances) {
    if (inst.isVisible()) return true;
  }
  return false;
}

function loopFrame(now) {
  rafId = null;
  for (const inst of activeInstances) {
    if (inst.isVisible()) inst.tick(now);
  }
  if (activeInstances.size && anyInstanceNeedsFrames() && !prefersReducedMotion() && typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(loopFrame);
  }
}

function ensureLoop() {
  if (rafId !== null) return;
  if (typeof requestAnimationFrame !== 'function') return;
  if (prefersReducedMotion()) return;
  if (!anyInstanceNeedsFrames()) return;
  rafId = requestAnimationFrame(loopFrame);
}

function refreshMotionPreference() {
  if (prefersReducedMotion()) {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    for (const other of activeInstances) other.drawStatic();
  } else {
    ensureLoop();
  }
}

let motionListenerBound = false;
function bindMotionPreference() {
  if (motionListenerBound) return;
  motionListenerBound = true;
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', () => refreshMotionPreference());
      }
    }
  } catch {}
}

/* -------------------------------------------------------------------------- */
/* Canvas scene — the celestial astrolabe clock                               */
/* -------------------------------------------------------------------------- */

function createCanvasController(canvas, ctx, sizeName, initialState) {
  const cssSize = SIZE_PX[sizeName] || SIZE_PX.md;
  const detail = cssSize >= 56 ? 2 : (cssSize >= 40 ? 1 : 0);
  const weight = cssSize <= 32 ? 2.5 : (cssSize <= 46 ? 1.95 : 1.45);
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2.5, Math.max(1, window.devicePixelRatio)) : 1;

  canvas.width = Math.round(cssSize * dpr);
  canvas.height = Math.round(cssSize * dpr);
  if (canvas.style) {
    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
  }
  const scale = (cssSize / 100) * dpr;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const particles = makeParticles(14, detail);
  const cx = 50;
  const cy = 50;

  let state = isValidIntelligenceState(initialState) ? initialState : 'idle';
  let palette = copyPalette(PALETTES[state]);
  let fromPalette = copyPalette(palette);
  let toPalette = PALETTES[state];
  let blendStart = 0;
  let stateStart = 0;
  const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  const nowFn = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());

  // Smoothed physical-ish parameters (spring/damping) for interruptible motion.
  let lastNow = 0;
  let iris = MOTION[state].iris;
  let irisVel = 0;
  let hand = -Math.PI / 2;
  let handVel = 0;
  let tilt = 0;
  let tiltVel = 0;
  let gazeX = 0;
  let gazeY = 0;
  let gazeTX = 0;
  let gazeTY = 0;
  let hoverK = 0;
  let reactK = 0;
  let reactStart = -10;
  let reactKind = null;
  let visible = true;

  // Guard optional canvas APIs so minimal test contexts still render.
  const hasLineTo = typeof ctx.lineTo === 'function';
  const lineTo = (x1, y1, x2, y2) => {
    ctx.moveTo(x1, y1);
    if (hasLineTo) ctx.lineTo(x2, y2);
    else ctx.arc(x2, y2, 0.65, 0, TAU);
  };

  const ellipsePoint = (r, theta, rot, radScale = 1) => {
    const lx = Math.cos(theta) * (r.rx || r) * radScale;
    const ly = Math.sin(theta) * (r.ry || r) * radScale;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return { x: cx + lx * c - ly * s, y: cy + lx * s + ly * c, front: ly > 0 };
  };

  const drawArc = (x, y, rx, ry, rot, a0, a1, color, width) => {
    if (!(a1 > a0)) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, a0, a1);
    ctx.stroke();
  };

  const drawGlowDot = (x, y, radius, tint, core, intensity) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.6);
    g.addColorStop(0, rgba(core, Math.min(1, 0.92 * intensity)));
    g.addColorStop(0.4, rgba(tint, Math.min(1, 0.5 * intensity)));
    g.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius * 3.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba([255, 255, 255], Math.min(1, 0.95 * intensity));
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.55, radius * 0.6), 0, TAU);
    ctx.fill();
  };

  const drawRingHalf = (r, rot, front, mo, pal, dim) => {
    const base = (front ? 0.55 : 0.22) * mo.glow * dim;
    drawArc(cx, cy, r.rx, r.ry, rot, front ? 0 : Math.PI, front ? Math.PI : TAU, rgba(pal[r.tint], Math.min(1, base)), r.width * weight * 0.5);
    // soft bloom
    drawArc(cx, cy, r.rx, r.ry, rot, front ? 0 : Math.PI, front ? Math.PI : TAU, rgba(pal[r.tint], Math.min(1, base * 0.28)), r.width * weight * 1.7);
  };

  const drawBrokenRing = (r, rot, front, mo, pal, dim) => {
    const segs = 3;
    const per = Math.PI / segs;
    const gap = 0.55;
    const color = rgba(pal[r.tint], Math.min(1, (front ? 0.4 : 0.18) * mo.glow * dim));
    for (let s = 0; s < segs; s += 1) {
      const a0 = (front ? 0 : Math.PI) + s * per * 2 + gap / 2;
      drawArc(cx, cy, r.rx, r.ry, rot, a0, a0 + per * 1.55, color, r.width * weight * 0.5);
    }
  };

  const drawNode = (r, rot, theta, front, mo, pal, dim, scale = 1) => {
    const p = ellipsePoint(r, theta, rot, scale);
    if (p.front !== front) return;
    const dir = r.speed >= 0 ? 1 : -1;
    const trailN = detail >= 1 ? 8 : 5;
    for (let k = trailN; k >= 1; k -= 1) {
      const q = ellipsePoint(r, theta - dir * k * 0.08, rot, scale);
      const a = Math.pow(1 - k / (trailN + 1), 1.9) * (0.5 + mo.trail * 0.35) * dim;
      ctx.fillStyle = rgba(pal[r.tint], Math.min(1, a));
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(0.55, r.node * (0.34 + 0.26 * (1 - k / trailN))), 0, TAU);
      ctx.fill();
    }
    drawGlowDot(p.x, p.y, r.node, pal[r.tint], pal.core, dim * mo.glow);
  };

  const drawHalo = (t, mo, pal, dim) => {
    const breath = 0.86 + 0.14 * Math.sin(t * mo.pulseRate * TAU + 0.4);
    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 47);
    halo.addColorStop(0, rgba(pal.glow, Math.min(1, 0.34 * mo.glow * dim * breath)));
    halo.addColorStop(0.55, rgba(pal.b, Math.min(1, 0.12 * mo.glow * dim)));
    halo.addColorStop(1, rgba(pal.b, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, 47, 0, TAU);
    ctx.fill();
  };

  const drawParticles = (t, mo, pal, dim) => {
    for (const p of particles) {
      const ang = p.ang + t * p.speed * 0.28 * mo.orbit;
      const x = cx + Math.cos(ang) * p.rad;
      const y = cy + Math.sin(ang) * p.rad * 0.94;
      const tw = 0.25 + 0.45 * Math.abs(Math.sin(t * 0.8 + p.tw));
      ctx.fillStyle = rgba(pal[p.tint], Math.min(1, tw * dim));
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, TAU);
      ctx.fill();
    }
  };

  const drawAstrolabeFrame = (t, stateAge, mo, pal, dim) => {
    // Engraved outer tick ring — the clock-like silhouette.
    const dialR = 33.2;
    drawArc(cx, cy, dialR, dialR, 0, 0, TAU, rgba(pal.metal, Math.min(1, 0.58 * dim)), weight * 0.7);
    drawArc(cx, cy, dialR - 2.3, dialR - 2.3, 0, 0, TAU, rgba(pal.a, Math.min(1, 0.32 * dim)), weight * 0.4);

    const tickCount = detail === 0 ? 12 : 24;
    const sweepPhase = state === 'thinking'
      ? (((t * 0.65) % 1) + 1) % 1
      : (state === 'attention' ? (0.5 + 0.5 * Math.sin(t * 0.8)) : null);
    const highlightTick = sweepPhase !== null ? Math.floor(sweepPhase * tickCount) % tickCount : -1;

    for (let i = 0; i < tickCount; i += 1) {
      const major = i % 6 === 0;
      const ang = (i / tickCount) * TAU - Math.PI / 2;
      const r0 = major ? 35.6 : 36.4;
      const r1 = major ? 41.1 : 39.2;
      const active = i === highlightTick;
      const alpha = Math.min(1, (active ? 0.98 : (major ? 0.78 : 0.5)) * mo.glow * dim);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      ctx.strokeStyle = rgba(active ? pal.d : pal.metal, alpha);
      ctx.lineWidth = (major ? weight * 0.8 : weight * 0.45) * (active ? 1.35 : 1);
      ctx.beginPath();
      lineTo(cx + c * r0, cy + s * r0, cx + c * r1, cy + s * r1);
      ctx.stroke();
    }

    // Rotating sidereal pointer — a small astrolabe rete star outside the ring.
    const pointerAngle = -Math.PI / 2 + 0.55 * Math.sin(t * 0.22 * Math.max(0.4, mo.orbit)) + (state === 'success' ? stateAge * 1.6 : 0);
    const px = cx + Math.cos(pointerAngle) * 42.4;
    const py = cy + Math.sin(pointerAngle) * 42.4;
    const pAlpha = Math.min(1, 0.9 * dim * (0.7 + 0.3 * mo.glow));
    ctx.strokeStyle = rgba(pal.d, pAlpha);
    ctx.lineWidth = weight * 0.55;
    for (let k = 0; k < 4; k += 1) {
      const a = pointerAngle + k * Math.PI / 2;
      ctx.beginPath();
      lineTo(px + Math.cos(a) * 1.1, py + Math.sin(a) * 1.1, px + Math.cos(a) * 3.1, py + Math.sin(a) * 3.1);
      ctx.stroke();
    }
    ctx.fillStyle = rgba(pal.core, Math.min(1, 0.95 * dim));
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.65, 1.05 * weight * 0.5), 0, TAU);
    ctx.fill();
  };

  const drawDialFace = (t, stateAge, mo, pal, dim) => {
    // Enamel dial body, slightly opaque so orbital rings pass behind it.
    const g = ctx.createRadialGradient(cx - 5, cy - 6, 2, cx, cy, 25);
    g.addColorStop(0, rgba(pal.enamel, 0.86 * dim));
    g.addColorStop(0.72, rgba(pal.enamel, 0.93 * dim));
    g.addColorStop(1, rgba(pal.glow, 0.5 * dim));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 23.2, 0, TAU);
    ctx.fill();
    drawArc(cx, cy, 23.2, 23.2, 0, 0, TAU, rgba(pal.a, Math.min(1, 0.5 * mo.glow * dim)), weight * 0.55);
    drawArc(cx, cy, 17.6, 17.6, 0, 0, TAU, rgba(pal.metal, Math.min(1, 0.25 * dim)), weight * 0.35);

    // Inner hour markers (12).
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * TAU - Math.PI / 2;
      const major = i % 3 === 0;
      const r0 = major ? 18.3 : 19.3;
      const r1 = 21.4;
      ctx.strokeStyle = rgba(major ? pal.a : pal.metal, Math.min(1, (major ? 0.5 : 0.28) * dim));
      ctx.lineWidth = weight * (major ? 0.55 : 0.36);
      ctx.beginPath();
      lineTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0, cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // Thinking: a radar sweep wedge inside the dial.
    if (state === 'thinking') {
      const sweep = t * mo.sweep;
      for (let k = 0; k < 3; k += 1) {
        const a0 = sweep - k * 0.28 - 0.08;
        drawArc(cx, cy, 20.5, 20.5, 0, a0, a0 + 0.22, rgba(pal.a, Math.min(1, (0.5 - k * 0.13) * dim)), weight * 0.7);
      }
      drawArc(cx, cy, 27.2, 27.2, 0, sweep - 1.05, sweep, rgba(pal.b, Math.min(1, 0.42 * dim)), weight * 0.9);
    }
  };

  const drawHands = (t, stateAge, mo, pal, dim) => {
    const baseAngle = hand;
    const armLen = 20.8 * (0.95 + 0.05 * Math.sin(t * 0.7));
    const cosA = Math.cos(baseAngle);
    const sinA = Math.sin(baseAngle);
    const alpha = Math.min(1, 0.86 * mo.glow * dim);
    ctx.strokeStyle = rgba(pal.a, alpha);
    ctx.lineWidth = weight * 0.72;
    ctx.beginPath();
    lineTo(cx - cosA * 3.6, cy - sinA * 3.6, cx + cosA * armLen, cy + sinA * armLen);
    ctx.stroke();
    // arrow tip
    ctx.fillStyle = rgba(pal.core, Math.min(1, 0.9 * dim));
    ctx.beginPath();
    ctx.arc(cx + cosA * armLen, cy + sinA * armLen, Math.max(0.6, weight * 0.72), 0, TAU);
    ctx.fill();
    // counterweight hand
    const cs = Math.cos(baseAngle + Math.PI);
    const sn = Math.sin(baseAngle + Math.PI);
    ctx.strokeStyle = rgba(pal.metal, Math.min(1, 0.5 * dim));
    ctx.lineWidth = weight * 0.42;
    ctx.beginPath();
    lineTo(cx, cy, cx + cs * 9.6, cy + sn * 9.6);
    ctx.stroke();
    // hub
    drawArc(cx, cy, 2.6, 2.6, 0, 0, TAU, rgba(pal.metal, Math.min(1, 0.45 * dim)), weight * 0.5);
  };

  const drawIris = (t, stateAge, mo, pal, dim) => {
    const open = Math.max(0.12, Math.min(1.28, iris));
    const irisR = 10.4 * open;
    const vertical = state === 'concern' ? 1.14 : (state === 'unavailable' ? 0.26 : 1);
    const horizontal = state === 'unavailable' ? 1.32 : (state === 'thinking' ? 0.86 : 1);
    const rx = irisR * horizontal;
    const ry = irisR * vertical;

    // aperture blade arcs (three, slowly rotating with state)
    const bladeSpin = t * (state === 'thinking' ? 2.1 : 0.55) * (0.5 + mo.orbit * 0.25);
    for (let k = 0; k < 3; k += 1) {
      const a0 = bladeSpin + k * (TAU / 3);
      drawArc(cx, cy, rx + 3.4, ry + 3.4, 0, a0, a0 + 1.05, rgba(pal.c, Math.min(1, 0.42 * dim)), weight * 0.5);
    }

    // iris lens body
    const lens = ctx.createRadialGradient(cx - rx * 0.24, cy - ry * 0.28, 0.6, cx, cy, Math.max(rx, ry) * 1.05);
    lens.addColorStop(0, rgba(pal.core, Math.min(1, 0.95 * dim)));
    lens.addColorStop(0.45, rgba(pal.a, Math.min(1, 0.82 * dim)));
    lens.addColorStop(1, rgba(pal.b, Math.min(1, 0.68 * dim)));
    ctx.fillStyle = lens;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0.9, rx), Math.max(0.7, ry), 0, 0, TAU);
    ctx.fill();
    drawArc(cx, cy, Math.max(1, rx + 1.5), Math.max(1, ry + 1.5), 0, 0, TAU, rgba(pal.core, Math.min(1, 0.35 * dim)), weight * 0.35);

    // pupil / gaze — offset toward the pointer when hovered.
    const drift = state === 'idle' ? 0.55 : (state === 'thinking' ? 1.15 : 0.35);
    const gx = cx + gazeX * (1.55 + hoverK * 1.1) + Math.cos(t * 0.5) * drift * (state === 'thinking' ? 1 : 0.35);
    const gy = cy + gazeY * (1.55 + hoverK * 1.1) + Math.sin(t * 0.43) * drift * (state === 'thinking' ? 1 : 0.3);
    const pupilR = Math.max(1.15, 3.25 * Math.min(1.05, open + 0.1));
    const pupil = ctx.createRadialGradient(gx, gy, 0.2, gx, gy, pupilR * 2.4);
    pupil.addColorStop(0, rgba([255, 255, 255], Math.min(1, 0.98 * dim)));
    pupil.addColorStop(0.35, rgba(pal.d, Math.min(1, 0.85 * dim)));
    pupil.addColorStop(1, rgba(pal.c, 0));
    ctx.fillStyle = pupil;
    ctx.beginPath();
    ctx.arc(gx, gy, pupilR * 2.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba([255, 255, 255], Math.min(1, 0.95 * dim));
    ctx.beginPath();
    ctx.arc(gx, gy, Math.max(0.8, pupilR * 0.72), 0, TAU);
    ctx.fill();
    // glint
    ctx.fillStyle = rgba([255, 255, 255], Math.min(1, 0.7 * dim));
    ctx.beginPath();
    ctx.arc(gx - pupilR * 0.55, gy - pupilR * 0.7, Math.max(0.45, 0.85 * weight * 0.45), 0, TAU);
    ctx.fill();

    // Reticle ticks around the lens (scientific instrument, not a face).
    const reticleAlpha = Math.min(1, 0.32 * dim);
    ctx.strokeStyle = rgba(pal.d, reticleAlpha);
    ctx.lineWidth = weight * 0.35;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath();
      lineTo(cx + dx * (rx + 2.4), cy + dy * (ry + 2.4), cx + dx * (rx + 4.4), cy + dy * (ry + 4.4));
      ctx.stroke();
    }
  };

  const drawStateSignals = (t, stateAge, mo, pal, dim) => {
    if (state === 'attention') {
      // A focused arc on the outer tick ring and a pointer chevron toward gaze.
      const ang = Math.atan2(gazeY || -0.5, gazeX || 0.2);
      drawArc(cx, cy, 42.6, 42.6, 0, ang - 0.32, ang + 0.32, rgba(pal.d, Math.min(1, 0.85 * dim)), weight * 0.95);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      ctx.strokeStyle = rgba(pal.core, Math.min(1, 0.78 * dim));
      ctx.lineWidth = weight * 0.55;
      ctx.beginPath();
      lineTo(cx + c * 45.2, cy + s * 45.2, cx + c * 42.8 - s * 1.7, cy + s * 42.8 + c * 1.7);
      ctx.stroke();
    }
    if (state === 'explaining' && mo.rippleRate > 0) {
      for (let k = 0; k < 3; k += 1) {
        const p = ((t * mo.rippleRate + k * 0.33) % 1 + 1) % 1;
        const rad = 24 + p * 20;
        const a = (1 - p) * (1 - p) * 0.62 * dim;
        if (a > 0.015) drawArc(cx, cy, rad, rad * 0.88, -0.2, -0.55, 0.55, rgba(pal.a, Math.min(1, a)), weight * 0.6);
      }
    }
    if (state === 'success') {
      // Choreographed celebration: brief anticipation, golden burst, settle.
      if (stateAge < 0.9) {
        const k = stateAge / 0.9;
        const e = 1 - k;
        for (let i = 0; i < 8; i += 1) {
          const ang = (i / 8) * TAU + 0.2;
          const r0 = 24 + k * 8;
          const r1 = r0 + (6 + 5 * e);
          ctx.strokeStyle = rgba(pal.d, Math.min(1, e * 0.85));
          ctx.lineWidth = weight * 0.65;
          ctx.beginPath();
          lineTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0, cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
          ctx.stroke();
        }
        const flash = ctx.createRadialGradient(cx, cy, 2, cx, cy, 42);
        flash.addColorStop(0, rgba([255, 255, 255], Math.min(1, e * 0.35)));
        flash.addColorStop(1, rgba(pal.a, 0));
        ctx.fillStyle = flash;
        ctx.beginPath();
        ctx.arc(cx, cy, 42, 0, TAU);
        ctx.fill();
      }
    }
    if (state === 'concern') {
      // Restrained amber arc and a small alert notch at upper-right.
      drawArc(cx, cy, 27.4, 27.4, 0, -0.55, 0.35, rgba(pal.a, Math.min(1, 0.7 * dim)), weight * 0.8);
      const nx = cx + Math.cos(-0.9) * 37.4;
      const ny = cy + Math.sin(-0.9) * 37.4;
      ctx.fillStyle = rgba(pal.a, Math.min(1, 0.9 * dim));
      ctx.beginPath();
      ctx.arc(nx, ny, 1.7 * weight * 0.65, 0, TAU);
      ctx.fill();
    }
    if (state === 'unavailable') {
      // Dial ticks interrupted; iris reduced to a dim slit drawn in drawIris.
      drawArc(cx, cy, 30.2, 30.2, 0, 0.25, 0.9, rgba(pal.a, Math.min(1, 0.5 * dim)), weight * 0.7);
    }
    if (mo.focus) {
      // subtle radar ping
      if (mo.pingEvery > 0) {
        const phase = (((t % mo.pingEvery) + mo.pingEvery) % mo.pingEvery) / mo.pingEvery;
        const rad = 18 + phase * 24;
        const a = (1 - phase) * (1 - phase) * 0.3 * mo.glow * dim;
        if (a > 0.015) drawArc(cx, cy, rad, rad * 0.85, 0, 0, TAU, rgba(pal.a, Math.min(1, a)), weight * 0.55);
      }
    }
    if (reactK > 0.02) {
      // Local pointer/focus acknowledgement ring.
      const a = reactK * 0.55 * dim;
      drawArc(cx, cy, 43 - reactK * 3, 43 - reactK * 3, 0, 0, TAU, rgba(pal.d, Math.min(1, a)), weight * 0.7);
      ctx.strokeStyle = rgba(pal.core, Math.min(1, reactK * 0.7));
      ctx.lineWidth = weight * 0.6;
      ctx.beginPath();
      lineTo(cx - 1.7, cy - 1.7, cx + 1.7, cy + 1.7);
      ctx.stroke();
    }
  };

  const paint = (t, stateAge) => {
    const mo = MOTION[state] || MOTION.idle;
    const dim = mo.dim;
    ctx.clearRect(0, 0, 100, 100);
    ctx.save();
    ctx.lineCap = 'round';

    // 1. Ambient halo (breathing).
    drawHalo(t, mo, palette, dim);

    // 2. Fine particle field.
    drawParticles(t, mo, palette, dim);

    // 3. Back halves of orbital rings + back nodes.
    const ringRot = (r, i) => r.rot + mo.wobble * Math.sin(t * 1.35 + i * 1.7) + tilt + Math.sin(t * 0.18 + i) * 0.04;
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      if (state === 'unavailable' && i === 0) drawBrokenRing(r, rot, false, mo, palette, dim);
      else drawRingHalf(r, rot, false, mo, palette, dim);
    }
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      const theta = t * r.speed * 0.55 * mo.orbit + r.phase;
      drawNode(r, rot, theta, false, mo, palette, dim);
    }

    // 4. Astrolabe tick frame, dial face, hands and living iris.
    drawAstrolabeFrame(t, stateAge, mo, palette, dim);
    drawDialFace(t, stateAge, mo, palette, dim);
    drawHands(t, stateAge, mo, palette, dim);
    drawIris(t, stateAge, mo, palette, dim);

    // 5. Front halves of orbital rings + front nodes.
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      if (state === 'unavailable' && i === 0) drawBrokenRing(r, rot, true, mo, palette, dim);
      else drawRingHalf(r, rot, true, mo, palette, dim);
      const theta = t * r.speed * 0.55 * mo.orbit + r.phase;
      drawNode(r, rot, theta, true, mo, palette, dim);
    }

    // 6. State-specific signals (focus arc, thinking sweep, success burst, concern notch, local reaction).
    drawStateSignals(t, stateAge, mo, palette, dim);

    // 7. Attention / success iris afterglows.
    if ((state === 'success' && stateAge < 1.15) || (state === 'attention' && hoverK > 0.05)) {
      const strength = state === 'success' ? 1 - stateAge / 1.15 : hoverK;
      const flash = ctx.createRadialGradient(cx, cy, 2, cx, cy, 38);
      flash.addColorStop(0, rgba([255, 255, 255], Math.min(1, strength * 0.22)));
      flash.addColorStop(1, rgba(palette.a, 0));
      ctx.fillStyle = flash;
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  };

  const tickInternal = (now) => {
    if (stateStart === 0) stateStart = now;
    const t = Math.max(0, (now - t0) / 1000);
    const age = Math.max(0, (now - stateStart) / 1000);
    const dt = lastNow > 0 ? Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000)) : 0.016;
    lastNow = now;

    if (toPalette && blendStart > 0) {
      const k = Math.min(1, (now - blendStart) / 420);
      const e = k * k * (3 - 2 * k);
      palette = lerpPalette(fromPalette, toPalette, e);
      if (k >= 1) blendStart = 0;
    }

    const mo = MOTION[state] || MOTION.idle;
    const targetIris = state === 'unavailable' ? 0.18 : (state === 'success' ? (age < 0.22 ? 0.78 : 1.22) : mo.iris);
    const targetTilt = state === 'concern' ? 0.11 * Math.sin(age * 2.2) : 0;
    // Critically-damped-ish springs; interruptible from any current value.
    irisVel += (targetIris - iris) * 90 * dt;
    irisVel *= Math.max(0, 1 - 11 * dt);
    iris += irisVel * dt;
    let targetHand;
    if (state === 'thinking') targetHand = -Math.PI / 2 + t * (0.85 + mo.handSpeed * 0.45);
    else if (state === 'success') targetHand = -Math.PI / 2 + (age < 0.22 ? -0.5 : Math.sin(age * 7) * 0.08 * Math.max(0, 1 - age));
    else if (state === 'unavailable') targetHand = -Math.PI / 2 - 0.58;
    else if (state === 'concern') targetHand = -Math.PI / 2 - 0.32 + 0.05 * Math.sin(t * 0.7);
    else if (state === 'attention') targetHand = -Math.PI / 2 + Math.sin(t * 0.9) * 0.42;
    else if (state === 'explaining') targetHand = -Math.PI / 2 + Math.sin(t * 0.95) * 0.62;
    else targetHand = -Math.PI / 2 + Math.sin(t * 0.35 + 0.4) * 0.34;
    handVel += (targetHand - hand) * 42 * dt;
    handVel *= Math.max(0, 1 - 9 * dt);
    hand += handVel * dt;
    tiltVel += (targetTilt - tilt) * 55 * dt;
    tiltVel *= Math.max(0, 1 - 9 * dt);
    tilt += tiltVel * dt;
    gazeX += (gazeTX - gazeX) * Math.min(1, 8 * dt);
    gazeY += (gazeTY - gazeY) * Math.min(1, 8 * dt);
    hoverK += ((hoverK > 0 ? 1 : 0) - hoverK) * Math.min(1, 7 * dt);
    if (reactStart >= 0) {
      const rk = Math.max(0, 1 - (t - reactStart) / 0.65);
      reactK = rk * rk;
      if (rk <= 0) { reactStart = -10; reactK = 0; reactKind = null; }
    } else {
      reactK = 0;
    }
    paint(t, age);
  };

  const tick = (now) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    tickInternal(now);
  };

  const drawStatic = () => {
    palette = copyPalette(PALETTES[state]);
    blendStart = 0;
    stateStart = 0;
    lastNow = 0;
    // A fixed representative frame for reduced-motion (distinct per state).
    paint(1.6, state === 'success' ? 0.36 : 0.45);
    stateStart = 0;
  };

  const instance = {
    tick,
    drawStatic,
    isVisible: () => visible,
    setVisible(next) {
      const v = Boolean(next);
      if (v === visible) return;
      visible = v;
      if (visible) {
        if (prefersReducedMotion()) drawStatic();
        else ensureLoop();
      }
    },
    setState(next) {
      const safe = isValidIntelligenceState(next) ? next : 'idle';
      if (safe === state) return;
      fromPalette = copyPalette(palette);
      toPalette = PALETTES[safe];
      state = safe;
      blendStart = prefersReducedMotion() ? 0 : nowFn();
      stateStart = 0;
      lastNow = 0;
      if (prefersReducedMotion()) drawStatic();
      else ensureLoop();
    },
    react(kind) {
      if (prefersReducedMotion()) return;
      reactKind = kind || 'tap';
      reactStart = Math.max(0, (nowFn() - t0) / 1000);
      reactK = 1;
      if (kind === 'hover') hoverK = 1;
      ensureLoop();
    },
    setGaze(nx, ny) {
      const len = Math.hypot(nx, ny);
      if (!Number.isFinite(len) || len < 0.001) { gazeTX = 0; gazeTY = 0; return; }
      const clamped = Math.min(1, len) / len;
      gazeTX = nx * clamped;
      gazeTY = ny * clamped;
    },
    destroy() {
      activeInstances.delete(instance);
      if (typeof IntersectionObserver === 'undefined') return;
    }
  };

  activeInstances.add(instance);
  bindMotionPreference();
  if (prefersReducedMotion()) instance.drawStatic();
  else ensureLoop();
  return instance;
}

/* -------------------------------------------------------------------------- */
/* Static fallback glyph (no canvas 2D available)                             */
/* -------------------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createFallbackGlyph(doc) {
  if (typeof doc.createElementNS !== 'function') return null;
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  svg.setAttribute('class', 'kc-avatar-svg kc-fallback');
  svg.setAttribute('focusable', 'false');
  const add = (tag, attrs) => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
    return node;
  };
  add('circle', { cx: 48, cy: 48, r: 42, class: 'kc-fb-glow' });
  add('circle', { cx: 48, cy: 48, r: 31, class: 'kc-fb-dial' });
  for (let i = 0; i < 12; i += 1) {
    const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const major = i % 3 === 0;
    const r0 = 32.5;
    const r1 = major ? 38.5 : 36.3;
    add('line', {
      x1: (48 + Math.cos(ang) * r0).toFixed(1), y1: (48 + Math.sin(ang) * r0).toFixed(1),
      x2: (48 + Math.cos(ang) * r1).toFixed(1), y2: (48 + Math.sin(ang) * r1).toFixed(1),
      class: major ? 'kc-fb-tick kc-fb-tick-major' : 'kc-fb-tick'
    });
  }
  add('ellipse', { cx: 48, cy: 48, rx: 43, ry: 13, class: 'kc-fb-ring', transform: 'rotate(-24 48 48)' });
  add('ellipse', { cx: 48, cy: 48, rx: 36, ry: 10, class: 'kc-fb-ring kc-fb-ring-2', transform: 'rotate(51 48 48)' });
  add('circle', { cx: 48, cy: 48, r: 19, class: 'kc-fb-dial-face' });
  add('line', { x1: 48, y1: 48, x2: 60, y2: 38, class: 'kc-fb-hand' });
  add('ellipse', { cx: 48, cy: 48, rx: 9.5, ry: 9.5, class: 'kc-fb-core' });
  add('circle', { cx: 50.4, cy: 46.4, r: 3.1, class: 'kc-fb-pupil' });
  add('circle', { cx: 85, cy: 28, r: 2.4, class: 'kc-fb-node' });
  return svg;
}

/* -------------------------------------------------------------------------- */
/* Character factory — one shared visual for every context                    */
/* -------------------------------------------------------------------------- */

export function applyIntelligenceState(el, state) {
  if (!el || typeof el.setAttribute !== 'function') return;
  const safe = isValidIntelligenceState(state) ? state : 'idle';
  if (typeof el.__kcSetState === 'function') {
    el.__kcSetState(safe);
  } else {
    el.setAttribute('data-state', safe);
  }
}

let focusBindingBound = false;
function bindFocusReactions(doc) {
  if (focusBindingBound || !doc || typeof doc.addEventListener !== 'function') return;
  focusBindingBound = true;
  try {
    doc.addEventListener('focusin', (event) => {
      const target = event?.target;
      const candidates = [];
      if (target && typeof target.querySelectorAll === 'function') {
        candidates.push(...target.querySelectorAll('.kc-avatar'));
      }
      if (target && typeof target.closest === 'function') {
        const host = target.closest('.kc-avatar');
        if (host) candidates.push(host);
      }
      for (const avatar of candidates) {
        if (typeof avatar.__kcReact === 'function') avatar.__kcReact('focus');
      }
    }, true);
    doc.addEventListener('focusout', () => {}, true);
  } catch {}
}

/**
 * Build the intelligence character.
 * Returns span.kc-avatar.kc-avatar-<size>[data-state=…] (aria-hidden) —
 * text around it carries the accessible state. Instances subscribe to the
 * shared state store so every host shows the same intelligence state.
 */
export function createIntelligenceCharacter(doc, { state = null, size = 'md' } = {}) {
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (!d || typeof d.createElement !== 'function') return null;

  const startState = isValidIntelligenceState(state) ? state : getIntelligenceState();
  const wrap = d.createElement('span');
  wrap.className = `kc-avatar kc-avatar-${size}`;
  wrap.setAttribute('data-state', startState);
  wrap.setAttribute('aria-hidden', 'true');

  let controller = null;
  let fallback = null;
  let canvas = null;
  let observer = null;
  try {
    canvas = d.createElement('canvas');
    if (canvas) {
      canvas.className = 'kc-avatar-canvas';
      canvas.setAttribute('aria-hidden', 'true');
    }
  } catch { canvas = null; }

  let ctx = null;
  if (canvas && typeof canvas.getContext === 'function') {
    try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
  }

  if (ctx && typeof ctx.createRadialGradient === 'function') {
    wrap.append(canvas);
    controller = createCanvasController(canvas, ctx, size, startState);
  } else {
    fallback = createFallbackGlyph(d);
    if (fallback) wrap.append(fallback);
    else if (canvas) wrap.append(canvas);
  }

  const setState = (next) => {
    const safe = isValidIntelligenceState(next) ? next : 'idle';
    wrap.setAttribute('data-state', safe);
    if (controller) controller.setState(safe);
  };
  wrap.__kcSetState = setState;

  const react = (kind) => {
    if (typeof wrap.setAttribute === 'function') wrap.setAttribute('data-react', kind || 'tap');
    if (controller) controller.react(kind);
  };
  wrap.__kcReact = react;

  // Local pointer affinity: the gaze follows the pointer, hover/focus/tap are acknowledged.
  if (typeof wrap.addEventListener === 'function') {
    wrap.addEventListener('pointerenter', () => react('hover'));
    wrap.addEventListener('pointerleave', () => {
      if (typeof wrap.removeAttribute === 'function') wrap.removeAttribute('data-react');
      if (controller) controller.setGaze(0, 0);
    });
    wrap.addEventListener('pointermove', (event) => {
      if (!controller || !event) return;
      try {
        const rect = typeof wrap.getBoundingClientRect === 'function' ? wrap.getBoundingClientRect() : null;
        if (!rect || !rect.width || !rect.height) return;
        const nx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const ny = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        controller.setGaze(nx, ny);
      } catch {}
    });
    wrap.addEventListener('pointerdown', () => react('tap'));
    wrap.addEventListener('click', () => react('click'));
  }
  bindFocusReactions(d);

  // Pause canvas work when the character is scrolled out of view.
  if (controller && typeof IntersectionObserver === 'function' && typeof wrap === 'object') {
    try {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) controller.setVisible(Boolean(entry.isIntersecting));
      }, { rootMargin: '40px' });
      observer.observe(wrap);
    } catch { observer = null; }
  }

  let unsub = subscribeIntelligenceState((next) => {
    if (typeof wrap.isConnected === 'boolean' && !wrap.isConnected) {
      if (unsub) { unsub(); unsub = null; }
      if (controller) controller.destroy();
      if (observer) { try { observer.disconnect(); } catch {} observer = null; }
      return;
    }
    setState(next);
  });
  wrap.__kcDispose = () => {
    if (unsub) { unsub(); unsub = null; }
    if (controller) controller.destroy();
    if (observer) { try { observer.disconnect(); } catch {} observer = null; }
  };
  return wrap;
}
