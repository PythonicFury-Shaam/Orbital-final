import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';

import {
  INTELLIGENCE_STATES,
  getIntelligenceState,
  resetIntelligenceState,
  pulseIntelligence,
  setIntelligenceBase,
  setIntelligenceActivity,
  subscribeIntelligenceState
} from '../orbital-debris-site/assets/js/orbital-intelligence.js';

const ROOT = process.cwd();
const SITE = path.join(ROOT, 'orbital-debris-site');
const readSite = (p) => fs.readFileSync(path.join(SITE, p), 'utf8');

// Stub the browser-only data layer for the AI Analyst module under test.
const stubHook = `
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === './orbital-core.js' && context.parentURL && context.parentURL.includes('ai-analyst.js')) {
      return { url: 'data:text/javascript,' + encodeURIComponent('export function askOrbitalAnalystStream(opts) { return globalThis.__aiTest.ask(opts); }'), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`;
register(`data:text/javascript;base64,${Buffer.from(stubHook).toString('base64')}`);

// ---------------------------------------------------------------------------
// Shared intelligence layer — one state system for every host
// ---------------------------------------------------------------------------

test('Shared intelligence: one state store drives every host (base < activity < pulse)', async () => {
  resetIntelligenceState();
  try {
    assert.equal(getIntelligenceState(), 'idle');
    setIntelligenceBase('explaining');
    assert.equal(getIntelligenceState(), 'explaining');
    setIntelligenceActivity('thinking');
    assert.equal(getIntelligenceState(), 'thinking');
    pulseIntelligence('success', 200);
    assert.equal(getIntelligenceState(), 'success');
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(getIntelligenceState(), 'thinking', 'pulse expires to the activity state');
    setIntelligenceActivity(null);
    assert.equal(getIntelligenceState(), 'explaining', 'then falls back to the resting state');

    const seen = [];
    const unsub = subscribeIntelligenceState((s) => seen.push(s));
    setIntelligenceBase('concern');
    setIntelligenceActivity('unavailable');
    unsub();
    setIntelligenceBase('idle');
    assert.deepEqual(seen, ['concern', 'unavailable']);
  } finally {
    resetIntelligenceState();
  }
});

test('Shared intelligence: the character module is the single source — Learn and AI Analyst both use it', () => {
  const intel = readSite('assets/js/orbital-intelligence.js');
  const learnUi = readSite('assets/js/learn-ui.js');
  const aiAnalyst = readSite('assets/js/ai-analyst.js');
  const companion = readSite('assets/js/learning-companion.js');

  // Learn dock/panel uses the shared module.
  assert.ok(learnUi.includes("from './orbital-intelligence.js'"));
  assert.ok(learnUi.includes('setIntelligenceBase'));
  assert.ok(learnUi.includes('pulseIntelligence'));
  assert.ok(learnUi.includes('getIntelligenceState'));

  // AI Analyst hosts the same character and the same state store.
  assert.ok(aiAnalyst.includes("from './orbital-intelligence.js'"));
  for (const token of ['createIntelligenceCharacter', 'ai-intel-band', 'ai-intel-status', 'subscribeIntelligenceState', "size: 'xl'"]) {
    assert.ok(aiAnalyst.includes(token), `ai-analyst.js missing intelligence integration: ${token}`);
  }

  // No second character implementation: learning-companion delegates.
  assert.ok(companion.includes('createIntelligenceCharacter'));
  assert.equal(companion.includes('createElementNS'), false, 'learning-companion must not draw its own character');
  assert.equal(learningCharMarkers(companion), false, 'no duplicated character primitives');

  // No duplicate backend: the shared intelligence layer makes no network/AI calls.
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon|askOrbitalAnalystStream/.test(intel), false,
    'the intelligence layer must not call any backend');
  assert.equal((aiAnalyst.match(/askOrbitalAnalystStream\(/g) || []).length, 1, 'AI Analyst keeps exactly one backend call site');
});

function learningCharMarkers(src) {
  return src.includes('kc-face') || src.includes('kc-eye') || src.includes('kc-pupil');
}

// ---------------------------------------------------------------------------
// AI Analyst lifecycle ↔ intelligence state
// ---------------------------------------------------------------------------

function createMiniDom() {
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
    click() { const list = this.listeners.get('click') || []; for (const fn of list) fn({ preventDefault() {}, stopPropagation() {}, target: this }); }
    focus() { if (docRef) docRef.activeElement = this; }
    scrollIntoView() {}
    getBoundingClientRect() { return { width: 320, height: 180, top: 0, left: 0, right: 320, bottom: 180 }; }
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
      const walk = (node) => { for (const ch of node.children || []) { if (ch.matches?.(sel)) out.push(ch); walk(ch); } };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    closest(sel) { let cur = this; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; } return null; }
    allText() {
      if (this.nodeType === 3) return this.textContent;
      return [this.textContent, ...this.children.map((c) => (c.allText ? c.allText() : (c.textContent || '')))].filter(Boolean).join(' ');
    }
  }
  const documentElement = new MiniElement('html');
  const body = new MiniElement('body');
  documentElement.append(body);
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
  const win = { localStorage: undefined, matchMedia: () => ({ matches: false, addEventListener() {} }), dispatchEvent() {} };
  return { doc, win, body };
}

test('AI Analyst lifecycle drives the intelligence: thinking → explaining → success, unavailable on error, one backend call per question', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;
  resetIntelligenceState();
  try {
    const ai = await import('../orbital-debris-site/assets/js/ai-analyst.js');
    const container = doc.createElement('section');
    body.append(container);
    const api = ai.mountAiAnalyst(container, { mode: 'traffic', title: 'AI Orbital Analyst', getContext: () => ({ totalObjects: 11 }) });
    assert.ok(api && typeof api.runQuestion === 'function');
    assert.equal(getIntelligenceState(), 'idle', 'mounting the AI Analyst must not trigger thinking without a real request');

    const band = container.querySelector('.ai-intel-band');
    assert.ok(band, 'intelligence band is rendered inside the AI Analyst');
    const status = band.querySelector('.ai-intel-status');
    assert.ok(status, 'status line exists');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(band.getAttribute('data-ai-phase'), 'idle');
    assert.ok(status.textContent.includes('Traffic Analysis'), 'module context is named honestly');
    assert.equal(band.getAttribute('data-state'), 'idle');
    assert.ok(band.children.some((c) => String(c.className).includes('kc-avatar')), 'character is hosted in the band');

    // Controllable upstream
    const calls = [];
    let pending = null;
    globalThis.__aiTest = {
      ask: (opts) => {
        calls.push(opts);
        return new Promise((resolve, reject) => { pending = { resolve, reject, opts }; });
      }
    };

    const p1 = api.runQuestion('What does the composition wheel show?');
    assert.equal(calls.length, 1, 'exactly one backend call for the question');
    assert.equal(getIntelligenceState(), 'thinking', 'submitting a question enters thinking');
    assert.equal(band.getAttribute('data-ai-phase'), 'thinking');
    assert.ok(/Analysing/.test(status.textContent));
    assert.equal(pending.opts.question, 'What does the composition wheel show?');

    pending.opts.onDelta('partial', 'The wheel shows');
    assert.equal(getIntelligenceState(), 'explaining', 'first response chunk enters explaining');
    assert.equal(band.getAttribute('data-ai-phase'), 'explaining');
    pending.resolve({ answer: 'The composition wheel shows the tracked catalogue split by constellation group.', model: 'analyst', source: 'platform', dataState: 'observed' });
    await p1;
    assert.equal(getIntelligenceState(), 'success', 'completed answer pulses success');
    assert.equal(band.getAttribute('data-ai-phase'), 'complete');

    // The success pulse settles back onto the explaining state (answer on screen).
    await new Promise((r) => setTimeout(r, 1900));
    assert.equal(getIntelligenceState(), 'explaining', 'state settles on explaining while the answer is shown');

    // Error path: the backend rejects — honest unavailable state, no fabrication.
    const p2 = api.runQuestion('What will collide next year?');
    assert.equal(calls.length, 2, 'one backend call for the second question');
    assert.equal(getIntelligenceState(), 'thinking');
    pending.reject(Object.assign(new Error('Analyst unavailable'), { code: 'KEY_MISSING' }));
    await p2;
    assert.equal(getIntelligenceState(), 'unavailable', 'failed request enters the unavailable state');
    assert.equal(band.getAttribute('data-ai-phase'), 'unavailable');
    assert.ok(/unavailable/i.test(status.textContent));
    assert.ok(/no analysis was produced/i.test(status.textContent), 'never pretends an analysis happened');

    // A retry starts cleanly from thinking again.
    const p3 = api.runQuestion('Retry question');
    assert.equal(getIntelligenceState(), 'thinking');
    pending.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    await p3.catch(() => {});
    assert.equal(calls.length, 3, 'no duplicate backend calls across the lifecycle');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    resetIntelligenceState();
  }
});

test('AI Analyst lifecycle: a new question resets a previous unavailable state and mode changes return to idle', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;
  resetIntelligenceState();
  try {
    const ai = await import('../orbital-debris-site/assets/js/ai-analyst.js');
    const container = doc.createElement('section');
    body.append(container);
    const api = ai.mountAiAnalyst(container, {
      mode: 'traffic',
      modes: [
        { key: 'traffic', label: 'Traffic', env: 'observed' },
        { key: 'object', label: 'Object', env: 'observed' }
      ]
    });
    const band = container.querySelector('.ai-intel-band');

    let pending = null;
    globalThis.__aiTest = { ask: (opts) => new Promise((resolve, reject) => { pending = { resolve, reject, opts }; }) };

    const p1 = api.runQuestion('q1');
    pending.reject(Object.assign(new Error('unavailable'), { code: 'KEY_MISSING' }));
    await p1;
    assert.equal(band.getAttribute('data-ai-phase'), 'unavailable');
    assert.equal(getIntelligenceState(), 'unavailable');
    setIntelligenceActivity('unavailable'); // remains unavailable until the next request

    const p2 = api.runQuestion('q2');
    assert.equal(getIntelligenceState(), 'thinking', 'a new question clears unavailable and thinks again');
    assert.equal(band.getAttribute('data-ai-phase'), 'thinking');
    pending.opts.onDelta('chunk', 'ok');
    pending.resolve({ answer: 'ok', provenance: null });
    await p2;
    await new Promise((r) => setTimeout(r, 1900));
    assert.equal(getIntelligenceState(), 'explaining', 'settles on explaining after the success pulse');

    api.setMode('object');
    assert.equal(getIntelligenceState(), 'idle', 'changing analysis mode returns the intelligence to idle');
    assert.equal(band.getAttribute('data-ai-phase'), 'idle');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    resetIntelligenceState();
  }
});

test('AI Analyst UX: duplicate submission while busy is ignored; timeout/rate-limit states clear busy and never fabricate an answer', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;
  resetIntelligenceState();
  try {
    const ai = await import('../orbital-debris-site/assets/js/ai-analyst.js');
    const container = doc.createElement('section');
    body.append(container);
    const api = ai.mountAiAnalyst(container, { mode: 'traffic', title: 'AI Orbital Analyst' });
    const status = container.querySelector('.ai-status');
    const output = container.querySelector('.ai-output');
    const retryBtn = container.querySelector('.ai-retry-btn');

    const calls = [];
    let pending = null;
    globalThis.__aiTest = { ask: (opts) => { calls.push(opts); return new Promise((resolve, reject) => { pending = { resolve, reject, opts }; }); } };

    const p1 = api.runQuestion('First question');
    const duplicate = api.runQuestion('Second question while busy');
    await duplicate;
    assert.equal(calls.length, 1, 'second submission while busy must not start another backend request');
    assert.equal(pending.opts.question, 'First question');

    pending.reject(Object.assign(new Error('AI rate limit reached upstream. Please wait briefly and retry.'), {
      code: 'RATE_LIMIT', retryable: true, retryAfterSeconds: 30
    }));
    await p1;
    assert.equal(getIntelligenceState(), 'unavailable');
    assert.match(status.textContent, /Suggested wait: ~30s/);
    assert.equal(retryBtn.hidden, false, 'retry is offered for a retryable rate limit');
    assert.equal(output.hidden, true, 'no fabricated or stale answer is shown after failure');
    assert.equal(output.children.length, 0, 'failed request leaves the output empty');

    // A subsequent question starts cleanly (busy state was cleared) and timeout is shown truthfully.
    const p2 = api.runQuestion('Timeout question');
    assert.equal(calls.length, 2, 'busy state clears after failure');
    pending.reject(Object.assign(new Error('AI request timed out. Please retry.'), { code: 'TIMEOUT', retryable: true }));
    await p2;
    assert.equal(status.getAttribute('role'), 'alert');
    assert.match(status.textContent, /timed out/i);
    assert.equal(getIntelligenceState(), 'unavailable');
    assert.equal(retryBtn.hidden, false);
    assert.equal(output.hidden, true);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    resetIntelligenceState();
  }
});
