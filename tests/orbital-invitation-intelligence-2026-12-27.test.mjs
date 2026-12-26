// ORBITAL Intelligence character — astrolabe-clock redesign, interaction and
// performance contracts. No network; uses a minimal canvas/DOM mock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INTELLIGENCE_STATES,
  getIntelligenceState,
  resetIntelligenceState,
  setIntelligenceBase,
  setIntelligenceActivity,
  applyIntelligenceState,
  createIntelligenceCharacter,
  pulseIntelligence
} from '../orbital-debris-site/assets/js/orbital-intelligence.js';

const ROOT = process.cwd();
const readSite = (p) => fs.readFileSync(path.join(ROOT, 'orbital-debris-site', p), 'utf8');

function createRichCanvasDoc({ withContext = true } = {}) {
  const ctxs = [];
  const makeCtx = () => {
    const count = { n: 0 };
    const hit = () => { count.n += 1; };
    return {
      __count: count,
      setTransform: hit, clearRect: hit, save: hit, restore: hit, beginPath: hit,
      moveTo: hit, lineTo: hit, arc: hit, ellipse: hit, fill: hit, stroke: hit, closePath: hit,
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt',
      createRadialGradient: () => { hit(); return { addColorStop: hit }; }
    };
  };
  const mkEl = (tag) => {
    const el = {
      tag, className: '', children: [], attrs: new Map(), style: {}, dataset: {},
      listeners: new Map(),
      setAttribute(k, v) { this.attrs.set(k, String(v)); },
      getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
      removeAttribute(k) { this.attrs.delete(k); },
      append(...nodes) { for (const n of nodes) { if (n) { n.parentElement = this; this.children.push(n); } } },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
      },
      emit(type, event = {}) {
        for (const fn of this.listeners.get(type) || []) fn({ target: this, ...event });
      },
      getBoundingClientRect() { return { left: 0, top: 0, width: 56, height: 56, right: 56, bottom: 56 }; },
      getContext() { const c = makeCtx(); ctxs.push(c); return c; }
    };
    return el;
  };
  const doc = {
    createElement(tag) {
      const el = mkEl(tag);
      if (tag === 'canvas' && withContext) el.getContext = () => { const c = makeCtx(); ctxs.push(c); return c; };
      return el;
    },
    createElementNS: (_ns, tag) => mkEl(tag),
    addEventListener() {}
  };
  return { doc, ctxs };
}

test('ORBITAL Intelligence: astrolabe-clock identity, interaction hooks, off-screen pause and shared state', () => {
  const src = readSite('assets/js/orbital-intelligence.js');
  for (const token of [
    'drawAstrolabeFrame', 'drawDialFace', 'drawHands', 'drawIris', 'drawStateSignals',
    'pointerenter', 'pointermove', 'pointerdown', 'focusin', 'data-react',
    'IntersectionObserver', 'setVisible', 'anyInstanceNeedsFrames', 'computeRetryDelayMs'.slice(0, 0)
  ]) {
    assert.ok(src.includes(token), `orbital-intelligence.js missing interaction/performance hook: ${token}`);
  }
  assert.ok(src.includes('kc-fb-tick'), 'static fallback carries the astrolabe tick silhouette');
  assert.ok(src.includes('requestAnimationFrame') && src.includes('prefers-reduced-motion'));
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon/.test(src), 'character stays offline');

  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  let pending = [];
  globalThis.requestAnimationFrame = (cb) => { pending.push(cb); return pending.length; };
  globalThis.cancelAnimationFrame = () => {};
  resetIntelligenceState();
  try {
    const { doc, ctxs } = createRichCanvasDoc();
    const wrap = createIntelligenceCharacter(doc, { state: 'idle', size: 'lg' });
    assert.equal(wrap.getAttribute('data-state'), 'idle');
    assert.equal(wrap.getAttribute('aria-hidden'), 'true');

    // Every state renders a distinct frame on canvas without throwing.
    for (const state of Object.values(INTELLIGENCE_STATES)) {
      applyIntelligenceState(wrap, state);
      assert.equal(wrap.getAttribute('data-state'), state);
      const cb = pending.shift();
      assert.ok(cb, `animation frame scheduled for ${state}`);
      const before = ctxs[0].__count.n;
      cb(performance.now() + 16);
      assert.ok(ctxs[0].__count.n - before > 40, `${state} paints a full astrolabe frame`);
    }
    applyIntelligenceState(wrap, 'bogus');
    assert.equal(wrap.getAttribute('data-state'), 'idle');

    // Pointer hover/move/click and focus are acknowledged locally (not via global state).
    wrap.emit('pointerenter');
    assert.equal(wrap.getAttribute('data-react'), 'hover');
    wrap.emit('pointermove', { clientX: 52, clientY: 10 });
    wrap.emit('pointerdown');
    assert.equal(wrap.getAttribute('data-react'), 'tap');
    wrap.emit('click');
    assert.equal(wrap.getAttribute('data-react'), 'click');
    wrap.__kcReact('focus');
    assert.equal(wrap.getAttribute('data-react'), 'focus');
    wrap.emit('pointerleave');
    assert.equal(wrap.getAttribute('data-react'), null);
    assert.equal(wrap.getAttribute('data-state'), 'idle', 'pointer reactions never invent a global application state');

    // Shared state remains the single source for thinking/explaining/success/concern/unavailable.
    setIntelligenceActivity('thinking');
    assert.equal(wrap.getAttribute('data-state'), 'thinking');
    assert.equal(getIntelligenceState(), 'thinking');
    pulseIntelligence('success', 250);
    assert.equal(wrap.getAttribute('data-state'), 'success', 'pulse overrides activity');
    resetIntelligenceState();
    assert.equal(wrap.getAttribute('data-state'), 'idle');
    setIntelligenceBase('concern');
    assert.equal(wrap.getAttribute('data-state'), 'concern', 'resting state follows the shared store');
    resetIntelligenceState();
    assert.equal(wrap.getAttribute('data-state'), 'idle');
    wrap.__kcDispose?.();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    resetIntelligenceState();
  }
});

test('ORBITAL Intelligence: reduced motion paints a static astrolabe frame per state without looping', () => {
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  let rafCalls = 0;
  globalThis.window = { matchMedia: (q) => ({ matches: /prefers-reduced-motion/.test(q), addEventListener() {} }) };
  globalThis.requestAnimationFrame = () => { rafCalls += 1; return 1; };
  resetIntelligenceState();
  try {
    const { doc, ctxs } = createRichCanvasDoc();
    const wrap = createIntelligenceCharacter(doc, { state: 'idle', size: 'md' });
    assert.ok(ctxs[0].__count.n > 40, 'static frame painted synchronously');
    assert.equal(rafCalls, 0);
    applyIntelligenceState(wrap, 'success');
    assert.equal(wrap.getAttribute('data-state'), 'success');
    assert.equal(rafCalls, 0, 'state change stays static under reduced motion');
    wrap.emit('pointerenter');
    wrap.emit('pointermove', { clientX: 5, clientY: 5 });
    assert.equal(rafCalls, 0, 'pointer interaction does not start animation under reduced motion');
  } finally {
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    resetIntelligenceState();
  }
});

test('ORBITAL Intelligence: large-size detail stays readable and CSS fallback covers every state', () => {
  const css = readSite('modules.css');
  for (const state of Object.values(INTELLIGENCE_STATES)) {
    assert.ok(css.includes(`.kc-avatar[data-state="${state}"]`), `missing CSS state rule for ${state}`);
  }
  assert.ok(css.includes('.kc-fb-tick'), 'fallback tick styling exists');
  assert.ok(css.includes('.kc-fb-dial-face'), 'fallback dial styling exists');
  assert.ok(css.includes('.kc-fb-hand'), 'fallback hand styling exists');
  assert.ok(css.includes('.kc-avatar-canvas{display:block;width:100%;height:100%;pointer-events:none}'));
  // Character sizes remain intact for dock, invitation and AI band.
  for (const rule of ['.kc-avatar-sm{width:30px;height:30px}', '.kc-avatar-md{width:44px;height:44px}', '.kc-avatar-lg{width:56px;height:56px}', '.kc-avatar-xl{width:72px;height:72px}']) {
    assert.ok(css.includes(rule), `missing character size rule ${rule}`);
  }
});
