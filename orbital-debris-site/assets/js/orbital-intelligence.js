/* ORBITAL — the shared orbital intelligence ("Kepler").
 *
 * One intelligence, one visual language, one state system: a luminous energy
 * core wrapped in layered translucent orbital rings, moving nodes, light
 * trails and fine particles. The same character is hosted by the Learn dock,
 * the invitation preview and the AI Analyst panel, and all instances share the
 * single state store below.
 *
 * Rendering: a small canvas scene per instance, driven by one shared
 * requestAnimationFrame loop. No network calls, no dependencies. When canvas
 * 2D is unavailable (e.g. minimal DOM test harnesses) a static SVG glyph is
 * produced instead so the DOM contract stays intact.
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
  idle: { core: [214, 252, 255], a: [56, 215, 245], b: [88, 130, 255], c: [178, 120, 255], d: [232, 121, 249], glow: [40, 150, 220] },
  attention: { core: [238, 255, 255], a: [94, 234, 255], b: [120, 170, 255], c: [190, 140, 255], d: [232, 121, 249], glow: [70, 190, 250] },
  thinking: { core: [224, 248, 255], a: [72, 200, 255], b: [120, 140, 255], c: [160, 110, 255], d: [200, 110, 250], glow: [60, 130, 250] },
  explaining: { core: [226, 253, 255], a: [56, 220, 250], b: [96, 150, 255], c: [176, 128, 255], d: [240, 130, 255], glow: [50, 160, 235] },
  success: { core: [226, 255, 240], a: [52, 211, 153], b: [56, 215, 245], c: [167, 243, 208], d: [190, 242, 100], glow: [40, 190, 140] },
  concern: { core: [255, 240, 214], a: [245, 158, 11], b: [251, 146, 60], c: [253, 224, 71], d: [251, 113, 133], glow: [200, 120, 25] },
  unavailable: { core: [232, 222, 230], a: [180, 122, 146], b: [130, 114, 160], c: [104, 96, 128], d: [150, 100, 120], glow: [90, 70, 95] }
});

const PALETTE_KEYS = ['core', 'a', 'b', 'c', 'd', 'glow'];

const MOTION = Object.freeze({
  idle: { orbit: 1, pulseAmp: 0.05, pulseRate: 0.45, pingEvery: 0, glow: 1, wobble: 0, trail: 0.35, focus: 0, dim: 1 },
  attention: { orbit: 1.5, pulseAmp: 0.07, pulseRate: 0.9, pingEvery: 1.7, glow: 1.25, wobble: 0, trail: 0.55, focus: 1, dim: 1 },
  thinking: { orbit: 2.4, pulseAmp: 0.1, pulseRate: 1.4, pingEvery: 0.9, glow: 1.1, wobble: 0, trail: 0.75, focus: 0, dim: 1 },
  explaining: { orbit: 1.55, pulseAmp: 0.13, pulseRate: 1.8, pingEvery: 1.15, glow: 1.2, wobble: 0, trail: 0.85, focus: 0, dim: 1 },
  success: { orbit: 1.5, pulseAmp: 0.17, pulseRate: 2.1, pingEvery: 0.6, glow: 1.5, wobble: 0, trail: 0.95, focus: 0, dim: 1 },
  concern: { orbit: 0.65, pulseAmp: 0.05, pulseRate: 0.35, pingEvery: 2.3, glow: 0.9, wobble: 0.07, trail: 0.3, focus: 0, dim: 1 },
  unavailable: { orbit: 0.22, pulseAmp: 0.02, pulseRate: 0.2, pingEvery: 0, glow: 0.45, wobble: 0.02, trail: 0.12, focus: 0, dim: 0.6 }
});

const RINGS = Object.freeze([
  Object.freeze({ rx: 38, ry: 12.5, rot: -0.42, speed: 0.55, phase: 0.4, tint: 'a', width: 1.2, node: 2.4 }),
  Object.freeze({ rx: 29, ry: 9, rot: 0.9, speed: -0.85, phase: 2.1, tint: 'b', width: 1, node: 2 }),
  Object.freeze({ rx: 20, ry: 20, rot: 0.12, speed: 1.25, phase: 4.2, tint: 'c', width: 0.8, node: 1.8 })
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
      rad: 15 + rnd() * 31,
      speed: 0.15 + rnd() * 0.5,
      tw: rnd() * TAU,
      size: 0.45 + rnd() * 0.85,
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

function loopFrame(now) {
  rafId = null;
  for (const inst of activeInstances) inst.tick(now);
  if (activeInstances.size && !prefersReducedMotion() && typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(loopFrame);
  }
}

function ensureLoop() {
  if (rafId !== null) return;
  if (typeof requestAnimationFrame !== 'function') return;
  if (prefersReducedMotion()) return;
  rafId = requestAnimationFrame(loopFrame);
}

function refreshMotionPreference(inst) {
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
/* Canvas scene                                                               */
/* -------------------------------------------------------------------------- */

function createCanvasController(canvas, ctx, sizeName, initialState) {
  const cssSize = SIZE_PX[sizeName] || SIZE_PX.md;
  const detail = cssSize >= 56 ? 2 : (cssSize >= 40 ? 1 : 0);
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2.5, Math.max(1, window.devicePixelRatio)) : 1;

  canvas.width = Math.round(cssSize * dpr);
  canvas.height = Math.round(cssSize * dpr);
  if (canvas.style) {
    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
  }
  const scale = (cssSize / 100) * dpr;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const particles = makeParticles(18, detail);
  const cx = 50;
  const cy = 50;

  let state = isValidIntelligenceState(initialState) ? initialState : 'idle';
  let palette = copyPalette(PALETTES[state]);
  let fromPalette = copyPalette(palette);
  let toPalette = PALETTES[state];
  let blendStart = 0;
  let stateStart = 0;
  let t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  const ellipsePoint = (r, theta, rot) => {
    const lx = Math.cos(theta) * r.rx;
    const ly = Math.sin(theta) * r.ry;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return { x: cx + lx * c - ly * s, y: cy + lx * s + ly * c, front: ly > 0 };
  };

  const strokeRingHalf = (r, rot, front, mo, pal, dim) => {
    ctx.save();
    ctx.beginPath();
    if (front) ctx.ellipse(cx, cy, r.rx, r.ry, rot, 0, Math.PI);
    else ctx.ellipse(cx, cy, r.rx, r.ry, rot, Math.PI, TAU);
    const baseAlpha = (front ? 0.62 : 0.26) * mo.glow * dim;
    ctx.strokeStyle = rgba(pal[r.tint], Math.min(1, baseAlpha));
    ctx.lineWidth = r.width;
    ctx.stroke();
    // soft bloom pass
    ctx.strokeStyle = rgba(pal[r.tint], Math.min(1, baseAlpha * 0.3));
    ctx.lineWidth = r.width * 3.4;
    ctx.stroke();
    ctx.restore();
  };

  const drawNode = (r, rot, theta, front, mo, pal, dim) => {
    const nodePoint = ellipsePoint(r, theta, rot);
    if (nodePoint.front !== front) return;
    const dir = r.speed >= 0 ? 1 : -1;
    const trailN = detail >= 1 ? 9 : 6;
    for (let k = trailN; k >= 1; k -= 1) {
      const th = theta - dir * k * 0.075;
      const p = ellipsePoint(r, th, rot);
      const a = Math.pow(1 - k / (trailN + 1), 1.8) * (0.55 + mo.trail * 0.35) * dim;
      ctx.fillStyle = rgba(pal[r.tint], a);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, r.node * (0.32 + 0.3 * (1 - k / trailN))), 0, TAU);
      ctx.fill();
    }
    // glow + node
    const glow = ctx.createRadialGradient(nodePoint.x, nodePoint.y, 0, nodePoint.x, nodePoint.y, r.node * 3.4);
    glow.addColorStop(0, rgba(pal.core, 0.9 * dim));
    glow.addColorStop(0.35, rgba(pal[r.tint], 0.55 * dim));
    glow.addColorStop(1, rgba(pal[r.tint], 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(nodePoint.x, nodePoint.y, r.node * 3.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba([255, 255, 255], 0.95 * dim);
    ctx.beginPath();
    ctx.arc(nodePoint.x, nodePoint.y, r.node * 0.62, 0, TAU);
    ctx.fill();
  };

  const drawCore = (t, mo, pal, dim) => {
    const pulse = 1 + mo.pulseAmp * Math.sin(t * mo.pulseRate * TAU);
    const cr = 11.5 * pulse;

    const outer = ctx.createRadialGradient(cx, cy, cr * 0.2, cx, cy, cr * 3.1);
    outer.addColorStop(0, rgba(pal.core, Math.min(1, 0.5 * dim * mo.glow)));
    outer.addColorStop(0.4, rgba(pal.a, Math.min(1, 0.28 * dim * mo.glow)));
    outer.addColorStop(1, rgba(pal.b, 0));
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, cr * 3.1, 0, TAU);
    ctx.fill();

    const sphere = ctx.createRadialGradient(cx - cr * 0.32, cy - cr * 0.36, cr * 0.12, cx, cy, cr * 1.06);
    sphere.addColorStop(0, rgba([255, 255, 255], Math.min(1, 0.98 * dim)));
    sphere.addColorStop(0.26, rgba(pal.core, Math.min(1, 0.95 * dim)));
    sphere.addColorStop(0.62, rgba(pal.a, Math.min(1, 0.92 * dim)));
    sphere.addColorStop(1, rgba(pal.b, Math.min(1, 0.86 * dim)));
    ctx.fillStyle = sphere;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, TAU);
    ctx.fill();

    // inner energy swirls
    ctx.save();
    ctx.strokeStyle = rgba([255, 255, 255], 0.4 * dim);
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 2; i += 1) {
      const a0 = t * (0.9 + i * 0.7) * (0.6 + mo.orbit * 0.3) + i * 1.7;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cr * (0.64 - i * 0.16), cr * (0.3 + i * 0.1), a0, 0, Math.PI * 1.15);
      ctx.stroke();
    }
    ctx.restore();

    // specular highlight
    ctx.fillStyle = rgba([255, 255, 255], 0.82 * dim);
    ctx.beginPath();
    ctx.ellipse(cx - cr * 0.36, cy - cr * 0.4, cr * 0.27, cr * 0.15, -0.5, 0, TAU);
    ctx.fill();
  };

  const drawPings = (t, mo, pal, dim) => {
    if (!(mo.pingEvery > 0)) return;
    // Positive modulo: rAF timestamps can trail performance.now(), giving small negative t.
    const phase = (((t % mo.pingEvery) + mo.pingEvery) % mo.pingEvery) / mo.pingEvery;
    for (const off of (mo.orbit >= 1.9 ? [0, 0.5] : [0])) {
      const p0 = (phase + off) % 1;
      const rad = 14 + p0 * 34;
      const alpha = (1 - p0) * (1 - p0) * 0.5 * mo.glow * dim;
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = rgba(pal.a, Math.min(1, alpha));
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * 0.86, 0, 0, TAU);
      ctx.stroke();
    }
  };

  const drawFocus = (t, mo, pal, dim) => {
    if (!mo.focus) return;
    const ang = -2.25 + Math.sin(t * 0.5) * 0.06;
    const cone = ctx.createRadialGradient(cx, cy, 6, cx, cy, 46);
    cone.addColorStop(0, rgba(pal.a, 0.3 * dim));
    cone.addColorStop(1, rgba(pal.a, 0));
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 46, ang - 0.3, ang + 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(pal.d, 0.85 * dim);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 42, ang - 0.18, ang + 0.18);
    ctx.stroke();
    const hx = cx + Math.cos(ang) * 42;
    const hy = cy + Math.sin(ang) * 42;
    ctx.fillStyle = rgba([255, 255, 255], 0.95 * dim);
    ctx.beginPath();
    ctx.arc(hx, hy, 2.2, 0, TAU);
    ctx.fill();
  };

  const paint = (t, stateAge) => {
    const mo = MOTION[state] || MOTION.idle;
    const dim = mo.dim;
    ctx.clearRect(0, 0, 100, 100);
    ctx.save();
    ctx.lineCap = 'round';

    // 1. Ambient halo (breathing)
    const breath = 0.85 + 0.15 * Math.sin(t * mo.pulseRate * TAU + 0.4);
    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 48);
    halo.addColorStop(0, rgba(palette.glow, Math.min(1, 0.32 * mo.glow * dim * breath)));
    halo.addColorStop(0.5, rgba(palette.b, Math.min(1, 0.12 * mo.glow * dim)));
    halo.addColorStop(1, rgba(palette.b, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, TAU);
    ctx.fill();

    // 2. Fine particle field
    for (const p of particles) {
      const ang = p.ang + t * p.speed * 0.22 * mo.orbit;
      const x = cx + Math.cos(ang) * p.rad;
      const y = cy + Math.sin(ang) * p.rad * 0.92;
      const tw = 0.3 + 0.45 * Math.abs(Math.sin(t * 0.9 + p.tw));
      ctx.fillStyle = rgba(palette[p.tint], Math.min(1, tw * dim));
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, TAU);
      ctx.fill();
    }

    // 3. Rings behind the core (back halves + back-side nodes)
    const ringRot = (r, i) => r.rot + mo.wobble * Math.sin(t * 1.4 + i * 1.7) + Math.sin(t * 0.18 + i) * 0.05;
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      if (state === 'unavailable') {
        strokeBrokenRing(r, rot, false, mo, palette, dim);
      } else {
        strokeRingHalf(r, rot, false, mo, palette, dim);
      }
    }
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      const theta = t * r.speed * 0.55 * mo.orbit + r.phase;
      drawNode(r, rot, theta, false, mo, palette, dim);
    }

    // 4. The luminous core
    drawCore(t, mo, palette, dim);

    // 5. Rings in front of the core (front halves + front-side nodes)
    for (let i = 0; i < RINGS.length; i += 1) {
      const r = RINGS[i];
      const rot = ringRot(r, i);
      if (state === 'unavailable') {
        strokeBrokenRing(r, rot, true, mo, palette, dim);
      } else {
        strokeRingHalf(r, rot, true, mo, palette, dim);
      }
      const theta = t * r.speed * 0.55 * mo.orbit + r.phase;
      drawNode(r, rot, theta, true, mo, palette, dim);
    }

    // 6. Expanding pings / pulses
    drawPings(t, mo, palette, dim);

    // 7. Attention focus beam
    drawFocus(t, mo, palette, dim);

    // 8. Success burst (first moments of the success state)
    if (state === 'success' && stateAge < 1.15) {
      const e = 1 - stateAge / 1.15;
      for (const [delay, span] of [[0, 1], [0.35, 0.8]]) {
        const p0 = Math.min(1, Math.max(0, (stateAge * 1.15 / (delay + 0.01)) ));
        const rad = 20 + p0 * 26;
        ctx.strokeStyle = rgba(palette.a, Math.min(1, e * span * 0.65));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, TAU);
        ctx.stroke();
      }
      const flash = ctx.createRadialGradient(cx, cy, 2, cx, cy, 40);
      flash.addColorStop(0, rgba([255, 255, 255], Math.min(1, e * 0.35)));
      flash.addColorStop(1, rgba(palette.a, 0));
      ctx.fillStyle = flash;
      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  };

  // "Unavailable": the orbital rings break into visible segments.
  const strokeBrokenRing = (r, rot, front, mo, pal, dim) => {
    const segs = 3;
    const gap = 0.55;
    const per = Math.PI / segs;
    ctx.save();
    ctx.strokeStyle = rgba(pal[r.tint], Math.min(1, (front ? 0.4 : 0.2) * mo.glow * dim));
    ctx.lineWidth = r.width;
    for (let s = 0; s < segs; s += 1) {
      const a0 = front ? s * per * 2 + gap / 2 : Math.PI + s * per * 2 + gap / 2;
      const a1 = a0 + per * 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r.rx, r.ry, rot, a0, a1);
      ctx.stroke();
    }
    ctx.restore();
  };

  const nowFn = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());

  const tick = (now) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (stateStart === 0) stateStart = now;
    const t = Math.max(0, (now - t0) / 1000);
    const age = Math.max(0, (now - stateStart) / 1000);
    if (toPalette && blendStart > 0) {
      const k = Math.min(1, (now - blendStart) / 420);
      const e = k * k * (3 - 2 * k);
      palette = lerpPalette(fromPalette, toPalette, e);
      if (k >= 1) blendStart = 0;
    }
    paint(t, age);
  };

  const drawStatic = () => {
    palette = copyPalette(PALETTES[state]);
    blendStart = 0;
    paint(1.3, 0.45); // a fixed representative frame for reduced-motion
  };

  const instance = {
    tick,
    drawStatic,
    setState(next) {
      const safe = isValidIntelligenceState(next) ? next : 'idle';
      if (safe === state) return;
      fromPalette = copyPalette(palette);
      toPalette = PALETTES[safe];
      state = safe;
      blendStart = prefersReducedMotion() ? 0 : nowFn();
      stateStart = 0;
      if (prefersReducedMotion()) drawStatic();
      else ensureLoop();
    },
    destroy() {
      activeInstances.delete(instance);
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
  add('ellipse', { cx: 48, cy: 48, rx: 38, ry: 12.5, class: 'kc-fb-ring', transform: 'rotate(-24 48 48)' });
  add('ellipse', { cx: 48, cy: 48, rx: 29, ry: 9, class: 'kc-fb-ring kc-fb-ring-2', transform: 'rotate(52 48 48)' });
  add('circle', { cx: 48, cy: 48, r: 12, class: 'kc-fb-core' });
  add('circle', { cx: 84, cy: 30, r: 2.4, class: 'kc-fb-node' });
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

  let unsub = subscribeIntelligenceState((next) => {
    if (typeof wrap.isConnected === 'boolean' && !wrap.isConnected) {
      if (unsub) { unsub(); unsub = null; }
      if (controller) controller.destroy();
      return;
    }
    setState(next);
  });
  wrap.__kcDispose = () => {
    if (unsub) { unsub(); unsub = null; }
    if (controller) controller.destroy();
  };
  return wrap;
}
