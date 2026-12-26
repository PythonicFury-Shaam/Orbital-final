import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  COMPOSITION_GROUP_DEFS,
  COMPOSITION_OTHER_DEF,
  WHEEL_GEOMETRY,
  computeComposition,
  buildCompositionArcs,
  describeRingSegment,
  polarToCartesian,
  getTopGroup,
  formatShare,
  formatCount
} from '../orbital-debris-site/assets/js/traffic-composition.js';
import {
  COMPANION_NAME,
  COMPANION_STATES,
  COMPANION_STATE_LABELS,
  isCompanionState,
  deriveCompanionState,
  companionSignalForEvent,
  companionSignalForAnswer,
  companionStatusText,
  createCompanionAvatar,
  setCompanionAvatarState
} from '../orbital-debris-site/assets/js/learning-companion.js';
import { createLearnStore, LEARN_COMPANION_KEY } from '../orbital-debris-site/assets/js/learn-state.js';

const ROOT = process.cwd();
const SITE = path.join(ROOT, 'orbital-debris-site');

function readSite(relPath) {
  return fs.readFileSync(path.join(SITE, relPath), 'utf8');
}

function makeObjects() {
  return [
    { name: 'SL-1', constellation: 'Starlink', objectType: 'PAYLOAD' },
    { name: 'SL-2', constellation: 'Starlink', objectType: 'PAYLOAD' },
    { name: 'SL-3', constellation: 'Starlink', objectType: 'PAYLOAD' },
    { name: 'OW-1', constellation: 'OneWeb', objectType: 'PAYLOAD' },
    { name: 'OW-2', constellation: 'OneWeb', objectType: 'PAYLOAD' },
    { name: 'G-1', constellation: 'Galileo', objectType: 'PAYLOAD' },
    { name: 'GPS-1', constellation: 'GPS', objectType: 'PAYLOAD' },
    { name: 'D-1', objectType: 'DEBRIS' },
    { name: 'R-1', objectType: 'ROCKET BODY' },
    { name: 'X-1', constellation: 'Other', objectType: 'PAYLOAD' }
  ];
}

function createMemoryStorage() {
  const map = new Map();
  let writes = 0;
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { writes += 1; map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    getWriteCount() { return writes; }
  };
}

// ---------------------------------------------------------------------------
// Traffic Analysis composition wheel — data model
// ---------------------------------------------------------------------------

test('Composition wheel: counts and shares are derived from the live catalogue (never hardcoded)', () => {
  const objects = makeObjects();
  const comp = computeComposition(objects);

  assert.equal(comp.total, 10);
  assert.deepEqual(comp.groups.map((g) => g.key), ['starlink', 'oneweb', 'gnss', 'debris-rb', 'other']);
  const byKey = Object.fromEntries(comp.groups.map((g) => [g.key, g]));
  assert.equal(byKey.starlink.count, 3);
  assert.equal(byKey.oneweb.count, 2);
  assert.equal(byKey.gnss.count, 2, 'GNSS aggregates GPS / Galileo / GLONASS / BeiDou');
  assert.equal(byKey['debris-rb'].count, 2);
  assert.equal(byKey.other.count, 1, 'Other is the remainder of the catalogue');
  assert.equal(comp.assigned, 9);

  // Shares always use the full catalogue length as denominator.
  for (const g of comp.groups) {
    assert.equal(g.share, g.count / comp.total, `share for ${g.key}`);
  }
  const shareSum = comp.groups.reduce((a, g) => a + g.share, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9, 'shares sum to the whole catalogue');

  // Categories are mutually exclusive: debris/rocket bodies take precedence over
  // constellation tags so a Starlink-launch fragment is counted in Debris & R/B only.
  const overlap = computeComposition([
    { constellation: 'Starlink', objectType: 'DEBRIS' },
    { constellation: 'GLONASS', objectType: 'ROCKET BODY' },
    { constellation: 'Starlink', objectType: 'DEBRIS' },
    { constellation: 'Starlink', objectType: 'DEBRIS' }
  ]);
  const overlapByKey = Object.fromEntries(overlap.groups.map((g) => [g.key, g]));
  assert.equal(overlapByKey.starlink.count, 0, 'Starlink debris records are not counted as Starlink satellites');
  assert.equal(overlapByKey['debris-rb'].count, 4, 'Debris & R/B contains every debris/rocket-body object once');
  assert.equal(overlapByKey.other.count, 0, 'Other is the exact remainder with no overlap');
  assert.equal(overlap.assigned, 4, 'mutually exclusive groups cover each object once');

  // Empty / malformed input stays honest.
  for (const bad of [[], null, undefined]) {
    const empty = computeComposition(bad);
    assert.equal(empty.total, 0);
    assert.ok(empty.groups.every((g) => g.count === 0 && g.share === 0));
    assert.equal(Number.isNaN(empty.groups[0].share), false);
  }
});

test('Composition wheel: arc geometry is proportional, gap-safe and full-circle safe', () => {
  const comp = computeComposition(makeObjects());
  const arcs = buildCompositionArcs(comp);
  assert.equal(arcs.length, 5, 'one arc per non-empty category');

  let cursor = 0;
  for (const arc of arcs) {
    const expected = arc.share * 360;
    const drawn = arc.endAngle - arc.startAngle;
    assert.ok(drawn > 0 && drawn < expected, `${arc.key}: visual span stays inside its share (gap carved from span)`);
    assert.ok(arc.startAngle >= cursor - 1e-9, 'slices follow one another');
    assert.ok(arc.endAngle <= cursor + expected + 1e-9, 'slice stays inside its own share of the circle');
    assert.ok(arc.d.includes('M ') && arc.d.includes(' A '), 'arc path is an annular sector path');
    assert.equal(/NaN|undefined/.test(arc.d), false, 'no NaN in path data');
    cursor += expected;
  }
  assert.ok(Math.abs(cursor - 360) < 1e-6, 'arcs cover the circle exactly once');

  // Full-circle single slice: two 180° arcs instead of a degenerate 360° sweep.
  const single = computeComposition([{ objectType: 'PAYLOAD', constellation: 'Other' }, { objectType: 'PAYLOAD' }]);
  const singleArcs = buildCompositionArcs(single);
  assert.equal(singleArcs.length, 1);
  assert.ok(singleArcs[0].endAngle - singleArcs[0].startAngle >= 359.5);
  assert.equal((singleArcs[0].d.match(/ A /g) || []).length, 4, 'full ring drawn as two arcs (2 commands each)');

  // Geometry helpers.
  const top = polarToCartesian(100, 100, 50, 0);
  assert.ok(Math.abs(top.x - 100) < 1e-9 && Math.abs(top.y - 50) < 1e-9, '0° is 12 o\'clock');
  const right = polarToCartesian(100, 100, 50, 90);
  assert.ok(Math.abs(right.x - 150) < 1e-9 && Math.abs(right.y - 100) < 1e-9, 'angles increase clockwise');
  assert.equal(describeRingSegment(100, 100, 60, 94, 10, 10), '', 'zero sweep draws nothing');

  const g = WHEEL_GEOMETRY;
  assert.ok(g.rOuter < g.viewBox / 2 && g.rInner < g.rOuter, 'wheel bounds stay inside the viewBox');

  // Fill helpers.
  assert.equal(formatShare(0.375), '37.5%');
  assert.equal(formatCount(1234), '1,234');
  assert.equal(getTopGroup(comp).key, 'starlink');
  assert.equal(getTopGroup(computeComposition([])), null);
});

test('Composition wheel: static contract (arc paths, tooltip, keyboard, no transform hover, legend counts)', () => {
  const js = readSite('assets/js/traffic-analysis.js');
  const css = readSite('modules.css');
  const html = readSite('traffic-analysis/index.html');

  // The hover-bounce root cause is removed: no transform-origin / scale on slices.
  assert.equal(js.includes('transform-origin'), false, 'traffic-analysis.js must not set transform-origin');
  assert.equal(/\.ta-donut-slice\b/.test(css), false, 'old donut slice selector must be gone');
  assert.equal(/\.ta-wheel-slice[^{]*\{[^}]*transform\s*:/.test(css), false, 'wheel slices must not use CSS transforms');

  // Slices are data-derived <path> elements with accessible names and keyboard support.
  for (const token of [
    'buildCompositionArcs(wheelComposition)',
    "class: 'ta-wheel-slice'",
    "data-wheel-key",
    "'aria-label'",
    'handleWheelSliceKeydown',
    'ArrowRight',
    'focusWheelSliceByOffset',
    'constellation-filtered',
    'wheelCenterValue',
    'setWheelActive',
    'donutTooltip'
  ]) {
    assert.ok(js.includes(token), `traffic-analysis.js missing wheel contract token: ${token}`);
  }
  assert.ok(/role:\s*'link'/.test(js), 'wheel slices expose a link role');
  assert.ok(js.includes('if (total === 0)'), 'empty catalogue is handled explicitly');

  // Tooltip is anchored, never pointer-interactive, never layout-affecting.
  assert.ok(css.includes('.ta-wheel-tooltip'), 'tooltip styles exist');
  const tooltipBlock = css.slice(css.indexOf('.ta-wheel-tooltip{'), css.indexOf('.ta-wheel-tooltip strong'));
  assert.ok(tooltipBlock.includes('position:absolute'), 'tooltip is out of flow');
  assert.ok(tooltipBlock.includes('pointer-events:none'), 'tooltip cannot steal pointer events');
  assert.equal(css.includes('.ta-wheel-tooltip:hover'), false, 'tooltip is not interactive');
  assert.ok(css.includes('.ta-wheel-slice:focus-visible'), 'keyboard focus is visible');
  assert.ok(css.includes('.ta-wheel-highlight'), 'focus/hover outline overlay exists');

  // Reduced motion: wheel transitions are disabled.
  const rmBlock = css.slice(css.indexOf('@media(prefers-reduced-motion:reduce)'));
  assert.ok(rmBlock.includes('.ta-wheel-slice'), 'wheel transitions are listed in reduced-motion rules');

  // Legend carries count + share; markup exposes stage, labelled svg and tooltip.
  assert.ok(css.includes('.ta-legend-count') && css.includes('.ta-legend-pct'));
  assert.ok(html.includes('id="donutTooltip"'));
  assert.ok(html.includes('id="wheelStage"'));
  assert.ok(/id="donutSvg"[^>]*role="group"/.test(html));
  assert.ok(html.includes('Traffic Composition Wheel'));

  // Group definitions preserve the original category rule: Starlink, OneWeb, GNSS set, Debris & R/B, Other.
  assert.deepEqual(COMPOSITION_GROUP_DEFS.map((d) => d.label), ['Starlink', 'OneWeb', 'GNSS', 'Debris & R/B']);
  assert.equal(COMPOSITION_OTHER_DEF.label, 'Other');
});

// ---------------------------------------------------------------------------
// Animated learning companion — pure logic, prefs, wiring
// ---------------------------------------------------------------------------

test('Learning companion: the shared intelligence exposes seven states with pure, priority-ordered derivation', () => {
  assert.deepEqual(Object.values(COMPANION_STATES).sort(), ['attention', 'concern', 'explaining', 'idle', 'success', 'thinking', 'unavailable']);
  for (const s of Object.values(COMPANION_STATES)) {
    assert.ok(isCompanionState(s));
    assert.ok(COMPANION_STATE_LABELS[s], `label for ${s}`);
    assert.ok(companionStatusText(s).includes(COMPANION_NAME));
  }
  assert.equal(isCompanionState('dancing'), false);
  assert.equal(deriveCompanionState({ transient: 'dancing' }), 'idle', 'unknown transients fall back safely');

  // Transient signals always win over the resting state.
  assert.equal(deriveCompanionState({ transient: 'success', drawerOpen: true, panelOpen: true, mode: 'explain' }), 'success');
  assert.equal(deriveCompanionState({ transient: 'thinking' }), 'thinking');
  // Drawer open => explaining; open panel in explain mode => explaining; otherwise idle.
  assert.equal(deriveCompanionState({ drawerOpen: true }), 'explaining');
  assert.equal(deriveCompanionState({ panelOpen: true, mode: 'explain' }), 'explaining');
  assert.equal(deriveCompanionState({ panelOpen: true, mode: 'challenge' }), 'idle');
  assert.equal(deriveCompanionState({ panelOpen: false, mode: 'explain' }), 'idle');
  assert.equal(deriveCompanionState(), 'idle');
  assert.equal(deriveCompanionState(null), 'idle');
});

test('Learning companion: learning events map to signals and hints can be switched off', () => {
  assert.equal(companionSignalForEvent('object-selected').state, 'attention');
  assert.equal(companionSignalForEvent('object-selected', { proactive: false }), null, 'hints off suppresses unprompted attention');
  assert.equal(companionSignalForEvent('init'), null);
  assert.equal(companionSignalForEvent('ai-interacted').state, 'thinking');
  assert.equal(companionSignalForEvent('ai-unavailable').state, 'unavailable');
  assert.equal(companionSignalForEvent('catalogue-unavailable').state, 'unavailable');
  assert.equal(companionSignalForEvent('ai-answer-received').state, 'explaining');
  assert.equal(companionSignalForEvent('chart-selected', { evidenceTag: 'System Limit' }).state, 'concern');
  assert.equal(companionSignalForEvent('object-selected', { missionAdvanced: true }).state, 'success');
  assert.equal(companionSignalForEvent('object-selected', { missionAdvanced: true, proactive: false }).state, 'success',
    'mission progress is always acknowledged');

  for (const sig of [companionSignalForEvent('object-selected'), companionSignalForAnswer(true), companionSignalForAnswer(false)]) {
    assert.ok(sig.ttlMs >= 400 && sig.ttlMs <= 5000, 'signals are brief and interruptible');
  }
  assert.equal(companionSignalForAnswer(true).state, 'success');
  assert.equal(companionSignalForAnswer(false).state, 'attention');
});

test('Learning companion: avatar builder is safe for minimal DOMs and updates state in place', () => {
  assert.equal(createCompanionAvatar(null), null, 'no document => no avatar, no crash');

  // Minimal document without SVG support: plain span with the state attribute.
  const created = [];
  const miniDoc = {
    createElement(tag) {
      const el = { tag, attrs: new Map(), children: [], setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; }, append(...n) { this.children.push(...n); } };
      created.push(el);
      return el;
    }
  };
  const bare = createCompanionAvatar(miniDoc, { state: 'success' });
  assert.ok(bare, 'fallback avatar exists');
  assert.equal(bare.getAttribute('data-state'), 'success');
  assert.ok(String(bare.className || '').includes('kc-avatar'));

  // Document with SVG support: builds the emblem and wraps it.
  const svgDoc = {
    createElement: miniDoc.createElement,
    createElementNS(ns, tag) {
      const el = { tag, ns, attrs: new Map(), children: [], setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; }, append(...n) { this.children.push(...n); } };
      return el;
    }
  };
  const full = createCompanionAvatar(svgDoc, { state: 'thinking', size: 'md' });
  assert.equal(full.getAttribute('data-state'), 'thinking');
  assert.ok(String(full.className).includes('kc-avatar-md'));
  assert.equal(full.getAttribute('aria-hidden'), 'true', 'decorative emblem is hidden from screen readers');
  assert.equal(full.children.length, 1);
  assert.equal(full.children[0].tag, 'svg');
  assert.equal(full.children[0].ns, 'http://www.w3.org/2000/svg');

  setCompanionAvatarState(full, 'concern');
  assert.equal(full.getAttribute('data-state'), 'concern');
  setCompanionAvatarState(full, 'not-a-state');
  assert.equal(full.getAttribute('data-state'), 'idle', 'invalid state resets to idle');
  setCompanionAvatarState(null, 'success');
});

test('Learning companion prefs: dismiss and proactive hints persist with no-op guards and legacy defaults', () => {
  const storage = createMemoryStorage();
  const store = createLearnStore(storage);

  assert.equal(store.isCompanionDismissed(), false);
  assert.equal(store.isCompanionProactive(), true);
  assert.equal(store.snapshot().companion.dismissed, false);
  assert.equal(store.snapshot().companion.proactive, true);

  store.setCompanionDismissed(true);
  assert.equal(store.isCompanionDismissed(), true);
  const afterDismiss = storage.getWriteCount();
  store.setCompanionDismissed(true);
  assert.equal(storage.getWriteCount(), afterDismiss, 'same dismissed value must not rewrite storage');

  store.setCompanionProactive(false);
  assert.equal(store.isCompanionProactive(), false);
  const afterHints = storage.getWriteCount();
  store.setCompanionProactive(false);
  assert.equal(storage.getWriteCount(), afterHints, 'same proactive value must not rewrite storage');

  // Prefs coexist with the existing companion mode / minimised flags.
  store.setCompanionMode('discover');
  store.setCompanionMinimized(true);
  const reloaded = createLearnStore(storage);
  assert.equal(reloaded.getCompanionMode(), 'discover');
  assert.equal(reloaded.isCompanionMinimized(), true);
  assert.equal(reloaded.isCompanionDismissed(), true);
  assert.equal(reloaded.isCompanionProactive(), false);

  // Legacy stored prefs (written before dismissed/proactive existed) normalise safely.
  const legacyStorage = createMemoryStorage();
  legacyStorage.setItem(LEARN_COMPANION_KEY, JSON.stringify({ mode: 'explore', minimized: true }));
  const legacy = createLearnStore(legacyStorage);
  const snap = legacy.snapshot().companion;
  assert.equal(snap.minimized, true);
  assert.equal(snap.dismissed, false, 'missing dismissed defaults to false');
  assert.equal(snap.proactive, true, 'missing proactive defaults to on');
});

test('Learning companion: dismiss, reopen, hints and reduced-motion are wired in the UI and CSS', () => {
  const ui = readSite('assets/js/learn-ui.js');
  const css = readSite('modules.css');

  for (const token of [
    "from './learning-companion.js'",
    'createCompanionAvatar',
    'signalCompanion',
    'companionSignalForEvent',
    'companionSignalForAnswer',
    'currentCompanionState',
    'mountCompanionLauncher',
    'applyCompanionState',
    'euCompanionLauncher',
    'euCompanionDismissBtn',
    'euCompanionHintsBtn',
    'euCompanionStatus',
    "aria-live': 'polite'",
    'setCompanionDismissed',
    'setCompanionProactive',
    'companionMissionProgressOf'
  ]) {
    assert.ok(ui.includes(token), `learn-ui.js missing companion wiring: ${token}`);
  }

  for (const token of [
    '.kc-avatar',
    '.kc-avatar-canvas',
    '.kc-avatar-xl',
    '.kc-avatar[data-state="attention"]',
    '.kc-avatar[data-state="explaining"]',
    '.kc-avatar[data-state="thinking"]',
    '.kc-avatar[data-state="success"]',
    '.kc-avatar[data-state="concern"]',
    '.kc-avatar[data-state="unavailable"]',
    '.kc-launcher',
    '.kc-launcher[hidden]'
  ]) {
    assert.ok(css.includes(token), `modules.css missing companion rule: ${token}`);
  }
  const intelligenceSrc = readSite('assets/js/orbital-intelligence.js');
  assert.ok(/prefers-reduced-motion/.test(intelligenceSrc), 'reduced-motion preference is honoured by the character renderer');
  const rmBlock = css.slice(css.lastIndexOf('@media(prefers-reduced-motion:reduce)'));
  assert.ok(rmBlock.includes('.kc-avatar'), 'companion animations are disabled under prefers-reduced-motion');

  // No network calls or unsafe HTML in the companion module.
  const companionSrc = readSite('assets/js/learning-companion.js');
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon/.test(companionSrc), 'companion must stay offline');
  assert.ok(!/\.innerHTML\s*=/.test(companionSrc), 'companion must build DOM safely');
});

// ---------------------------------------------------------------------------
// Behavioural check with a minimal DOM harness
// ---------------------------------------------------------------------------

function createMiniDom({ narrow = false } = {}) {
  class MiniClassList {
    constructor() { this.set = new Set(); }
    add(...cls) { cls.forEach((c) => { if (c) this.set.add(c); }); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); }
    toggle(c, force) {
      const next = force === undefined ? !this.set.has(c) : Boolean(force);
      if (next) this.set.add(c); else this.set.delete(c);
      return next;
    }
    contains(c) { return this.set.has(c); }
    toString() { return Array.from(this.set).join(' '); }
  }

  let docRef = null;
  class MiniElement {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.classList = new MiniClassList();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.textContent = '';
      this.parentElement = null;
      this.dataset = {};
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) {
      this.classList = new MiniClassList();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    append(...nodes) {
      for (const n of nodes) {
        if (n === null || n === undefined) continue;
        if (typeof n === 'object') { n.parentElement = this; this.children.push(n); }
        else { this.children.push({ nodeType: 3, textContent: String(n) }); }
      }
    }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
    }
    insertBefore(node, ref) {
      node.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
    }
    insertAdjacentElement(_pos, node) { if (this.parentElement) this.parentElement.append(node); return node; }
    get firstChild() { return this.children[0] || null; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((f) => f !== fn));
    }
    click() {
      const list = this.listeners.get('click') || [];
      for (const fn of list) fn({ preventDefault() {}, stopPropagation() {}, target: this });
    }
    focus() { if (docRef) docRef.activeElement = this; }
    scrollIntoView() {}
    getBoundingClientRect() { return { width: 320, height: 180, top: 0, left: 0, right: 320, bottom: 180 }; }
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fill() {}, fillText() {}, save() {}, restore() {},
        scale() {}, translate() {}, measureText: () => ({ width: 20 })
      };
    }
    showModal() { this.open = true; this.setAttribute('open', ''); }
    close() { this.open = false; this.removeAttribute('open'); }
    matches(sel) {
      if (sel.startsWith('#')) return this.id === sel.slice(1);
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
      const attrMatch = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel);
      if (attrMatch) {
        const [, name, val] = attrMatch;
        if (!this.attrs.has(name)) return false;
        return val === undefined ? true : this.attrs.get(name) === val;
      }
      return this.tagName === sel.toUpperCase();
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    allText() {
      if (this.nodeType === 3) return this.textContent;
      return [this.textContent, ...this.children.map((c) => (c.allText ? c.allText() : (c.textContent || '')))].filter(Boolean).join(' ');
    }
  }

  const documentElement = new MiniElement('html');
  const body = new MiniElement('body');
  documentElement.append(body);
  const storage = createMemoryStorage();
  const doc = {
    documentElement,
    body,
    activeElement: body,
    createElement: (tag) => new MiniElement(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };
  docRef = doc;
  const win = {
    localStorage: storage,
    matchMedia: (q) => ({ matches: narrow && /max-width:\s*920px/.test(q) }),
    dispatchEvent() {}
  };
  return { doc, win, body, storage };
}

test('Learning companion behaviour: learn mode shows the avatar, dismiss hides into a launcher, launcher reopens, hints toggle persists', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');
    learnUi.cleanupExploreAndUnderstand();
    learnStore.setLearnMode(false);
    learnStore.setCompanionDismissed(false);
    learnStore.setCompanionProactive(true);
    learnStore.setCompanionMinimized(false);
    learnStore.setCompanionMode('explain');

    learnUi.initExploreAndUnderstand({ module: 'observatory', getLiveContext: () => ({}) });
    const bar = body.querySelector('#euGuidanceBar');
    const launcher = body.querySelector('#euCompanionLauncher');
    assert.ok(bar, 'companion bar mounted');
    assert.ok(launcher, 'companion launcher mounted');
    assert.equal(launcher.hidden, true, 'launcher hidden until the companion is dismissed');
    assert.equal(bar.hidden, true, 'companion stays hidden in Explore mode');

    learnStore.setLearnMode(true);
    assert.equal(bar.hidden, false);
    const avatar = bar.querySelector('.kc-avatar');
    assert.ok(avatar, 'animated companion emblem is rendered in the strip');
    assert.equal(avatar.getAttribute('data-state'), 'explaining', 'open explain strip => EXPLAINING state');
    const live = bar.querySelector('#euCompanionStatus');
    assert.ok(live, 'aria-live status region exists');
    assert.ok(String(live.textContent).includes(COMPANION_NAME));

    // Dismiss via the × control: bar hides, launcher appears, focus moves to the launcher.
    bar.querySelector('#euCompanionDismissBtn').click();
    assert.equal(learnStore.isCompanionDismissed(), true);
    assert.equal(bar.hidden, true);
    assert.equal(launcher.hidden, false);
    assert.equal(doc.activeElement, launcher, 'focus lands on the launcher after dismissing');

    // Reopen through the launcher.
    launcher.click();
    assert.equal(learnStore.isCompanionDismissed(), false);
    assert.equal(bar.hidden, false);
    assert.equal(launcher.hidden, true);
    assert.equal(doc.activeElement, bar.querySelector('#euCompanionMinBtn'), 'focus lands on the companion after reopening');

    // Hints toggle flips the persisted preference and its pressed state.
    const hints = bar.querySelector('#euCompanionHintsBtn');
    assert.equal(hints.getAttribute('aria-pressed'), 'true');
    hints.click();
    assert.equal(learnStore.isCompanionProactive(), false);
    const hintsAfter = body.querySelector('#euCompanionHintsBtn');
    assert.equal(hintsAfter.getAttribute('aria-pressed'), 'false');
    hintsAfter.click();
    assert.equal(learnStore.isCompanionProactive(), true);

    // Arrow-key navigation between companion tabs starts from the focused tab.
    const tabRow = bar.querySelector('.eu-comp-tabs');
    const tabKeydown = (tabRow.listeners.get('keydown') || [])[0];
    assert.ok(tabKeydown, 'tablist has a keyboard handler');
    const challengeTab = bar.querySelector('[data-eu-comp-tab="challenge"]');
    tabKeydown({ key: 'ArrowLeft', target: challengeTab, preventDefault() {} });
    assert.equal(learnStore.getCompanionMode(), 'discover', 'ArrowLeft selects the previous companion tab');
    assert.equal(doc.activeElement.getAttribute('data-eu-comp-tab'), 'discover', 'focus follows the selected tab');
    learnStore.setCompanionMode('explain');

    learnUi.cleanupExploreAndUnderstand();
    assert.equal(body.querySelector('#euCompanionLauncher'), null, 'cleanup removes the launcher');
  } finally {
    learnStoreCleanup();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }

  function learnStoreCleanup() {
    // The shared store singleton is re-used by later tests in this file.
  }
});
