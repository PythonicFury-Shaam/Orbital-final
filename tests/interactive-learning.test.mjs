import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

import {
  CONCEPTS,
  KNOWLEDGE_CHECKS,
  AI_LEARNING_PROMPTS,
  TERM_GLOSSARY_MAP,
  getKnowledgeChecks,
  getKnowledgeCheckById,
  findExplainableTerms,
  buildTeachingMoment
} from '../orbital-debris-site/assets/js/learn-content.js';
import { createLearnStore } from '../orbital-debris-site/assets/js/learn-state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SITE = path.join(ROOT, 'orbital-debris-site');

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

test('Interactive Learning: KNOWLEDGE_CHECKS integrity across all modules', () => {
  assert.equal(KNOWLEDGE_CHECKS.length, 14, 'Expected 14 curated knowledge checks');
  const validModules = new Set(['visualiser', 'traffic', 'trajectory', 'observatory', 'sustainability', 'ai']);
  const validEvidence = new Set(['Observed', 'Derived', 'Synthetic', 'Illustrative', 'Established Science', 'System Limit']);
  const seenIds = new Set();

  for (const chk of KNOWLEDGE_CHECKS) {
    assert.ok(chk.id && !seenIds.has(chk.id), `Duplicate or missing check id: ${chk.id}`);
    seenIds.add(chk.id);
    assert.ok(validModules.has(chk.module), `Invalid module ${chk.module} on ${chk.id}`);
    assert.ok(CONCEPTS[chk.conceptId], `Missing conceptId ${chk.conceptId} on ${chk.id}`);
    assert.ok(validEvidence.has(chk.evidenceTag), `Invalid evidenceTag ${chk.evidenceTag} on ${chk.id}`);
    assert.ok(typeof chk.prompt === 'string' && chk.prompt.trim().length > 10, `Empty prompt on ${chk.id}`);
    assert.ok(Array.isArray(chk.options) && chk.options.length >= 2 && chk.options.length <= 4, `Bad options count on ${chk.id}`);

    const correctCount = chk.options.filter((o) => o.isCorrect === true).length;
    assert.equal(correctCount, 1, `Check ${chk.id} must have exactly 1 correct option`);

    for (const opt of chk.options) {
      assert.ok(opt.id && opt.label?.trim(), `Invalid option on ${chk.id}`);
      assert.ok(typeof opt.feedback === 'string' && opt.feedback.trim().length > 10, `Missing feedback on ${chk.id}:${opt.id}`);
    }
    assert.equal(getKnowledgeCheckById(chk.id)?.id, chk.id);
  }

  for (const mod of validModules) {
    assert.ok(getKnowledgeChecks(mod).length >= 1, `Module ${mod} should have at least 1 check`);
  }
  assert.equal(getKnowledgeChecks().length, KNOWLEDGE_CHECKS.length);
  assert.equal(getKnowledgeCheckById('does-not-exist'), null);
});

test('Interactive Learning: TERM_GLOSSARY_MAP and AI_LEARNING_PROMPTS resolve cleanly', () => {
  assert.ok(Array.isArray(TERM_GLOSSARY_MAP) && TERM_GLOSSARY_MAP.length >= 30);
  for (const [phrase, conceptId] of TERM_GLOSSARY_MAP) {
    assert.ok(typeof phrase === 'string' && phrase.trim().length > 0, `Empty phrase in TERM_GLOSSARY_MAP`);
    assert.ok(CONCEPTS[conceptId], `TERM_GLOSSARY_MAP references missing concept: ${conceptId}`);
  }

  const requiredModules = ['visualiser', 'traffic', 'trajectory', 'observatory', 'sustainability'];
  for (const mod of requiredModules) {
    const prompts = AI_LEARNING_PROMPTS[mod];
    assert.ok(Array.isArray(prompts) && prompts.length >= 2, `Missing AI starter prompts for ${mod}`);
    for (const p of prompts) {
      assert.ok(typeof p === 'string' && p.trim().length > 12);
    }
  }
});

test('Interactive Learning: findExplainableTerms extracts, deduplicates, and caps matches locally', () => {
  const sample = 'Use SGP4 propagation with TLE orbital elements in LEO to examine inclination, TCA, Δv burns, and post-mission disposal (PMD). Also mention LEO and SGP4 again.';
  const matches = findExplainableTerms(sample, 8);
  assert.ok(matches.length > 0 && matches.length <= 8);

  const ids = matches.map((m) => m.conceptId);
  assert.equal(new Set(ids).size, ids.length, 'Matches must be deduplicated by conceptId');
  for (const m of matches) {
    assert.ok(CONCEPTS[m.conceptId], `Unknown concept match: ${m.conceptId}`);
    assert.ok(typeof m.phrase === 'string' && m.phrase.length > 0);
    assert.ok(typeof m.title === 'string' && m.title.length > 0);
  }
  assert.ok(ids.includes('sgp4'));
  assert.ok(ids.includes('tle'));
  assert.ok(ids.includes('leo'));
  assert.ok(ids.includes('inclination'));
  assert.ok(ids.includes('post-mission-disposal'));

  assert.equal(findExplainableTerms(sample, 3).length, 3);
  assert.deepEqual(findExplainableTerms(''), []);
  assert.deepEqual(findExplainableTerms(null), []);
  assert.deepEqual(findExplainableTerms(undefined), []);
});

test('Interactive Learning: learnStore persists companion prefs & knowledge check progress with no-op guards', () => {
  const storage = createMemoryStorage();
  const store = createLearnStore(storage);

  assert.equal(store.getCompanionMode(), 'explain');
  assert.equal(store.isCompanionMinimized(), false);
  assert.deepEqual(store.getCompletedCheckIds(), []);

  store.setCompanionMode('discover');
  assert.equal(store.getCompanionMode(), 'discover');
  const writesAfterDiscover = storage.getWriteCount();
  store.setCompanionMode('discover'); // no-op
  assert.equal(storage.getWriteCount(), writesAfterDiscover, 'Setting same companion mode must not rewrite storage');

  store.setCompanionMode('invalid-mode');
  assert.equal(store.getCompanionMode(), 'explain', 'Invalid mode should fall back safely to explain');

  store.setCompanionMinimized(true);
  assert.equal(store.isCompanionMinimized(), true);
  const writesAfterMin = storage.getWriteCount();
  store.setCompanionMinimized(true); // no-op
  assert.equal(storage.getWriteCount(), writesAfterMin, 'Setting same minimized flag must not rewrite storage');

  store.recordCheckAnswer('chk-vis-alt-speed', 'a', false);
  assert.equal(store.getCheckState('chk-vis-alt-speed')?.answered, true);
  assert.equal(store.getCheckState('chk-vis-alt-speed')?.correct, false);
  assert.equal(store.getCheckState('chk-vis-alt-speed')?.attempts, 1);
  assert.deepEqual(store.getCompletedCheckIds(), ['chk-vis-alt-speed']); // non-exam: explored checks count once answered

  store.recordCheckAnswer('chk-vis-alt-speed', 'b', true);
  assert.equal(store.getCheckState('chk-vis-alt-speed')?.correct, true);
  assert.equal(store.getCheckState('chk-vis-alt-speed')?.attempts, 2);
  assert.deepEqual(store.getCompletedCheckIds(), ['chk-vis-alt-speed']);

  // Reload from same storage verifies persistence across page navigations
  const reloaded = createLearnStore(storage);
  assert.equal(reloaded.getCompanionMode(), 'explain');
  assert.equal(reloaded.isCompanionMinimized(), true);
  assert.deepEqual(reloaded.getCompletedCheckIds(), ['chk-vis-alt-speed']);

  reloaded.resetChecks();
  assert.deepEqual(reloaded.getCompletedCheckIds(), []);
  assert.equal(reloaded.getCheckState('chk-vis-alt-speed'), null);
});

test('Interactive Learning: buildTeachingMoment responds accurately across all 5 modules + AI Analyst', () => {
  const cases = [
    // Visualiser
    {
      module: 'visualiser',
      event: 'object-selected',
      context: { selectedObject: { name: 'ISS (ZARYA)', id: '25544', objectType: 'PAYLOAD', status: 'Active', altKm: 418, incDeg: 51.64, ecc: 0.0005, periodMin: 92.9 } },
      expectConcept: 'artificial-satellite',
      expectText: 'ISS (ZARYA)'
    },
    {
      module: 'visualiser',
      event: 'shells-toggled',
      detail: { enabled: true },
      expectConcept: 'leo'
    },
    {
      module: 'visualiser',
      event: 'plane-toggled',
      detail: { enabled: true },
      expectConcept: 'inclination'
    },
    {
      module: 'visualiser',
      event: 'orbit-mode-changed',
      detail: { mode: 'orbits' },
      expectConcept: 'orbit'
    },
    {
      module: 'visualiser',
      event: 'filter-changed',
      detail: { summary: 'Debris only' },
      expectConcept: 'catalogue-object'
    },
    {
      module: 'visualiser',
      event: 'inspect-3d',
      context: { selectedObject: { name: 'HUBBLE' } },
      expectConcept: 'artificial-satellite'
    },
    {
      module: 'visualiser',
      event: 'time-mode-toggled',
      detail: { live: false },
      expectConcept: 'data-freshness'
    },
    {
      module: 'visualiser',
      event: 'catalogue-unavailable',
      expectConcept: 'missing-value'
    },
    // Traffic Analysis
    {
      module: 'traffic',
      event: 'ca-computed',
      context: { activePair: { nameA: 'STARLINK-1', nameB: 'COSMOS DEB', minDistKm: 4.25, relSpeedKmS: 13.8 } },
      expectConcept: 'screening-vs-pc',
      expectText: '4.25'
    },
    {
      module: 'traffic',
      event: 'socrates-opened',
      expectConcept: 'socrates-feed'
    },
    {
      module: 'traffic',
      event: 'socrates-event-selected',
      detail: { pair: 'OBJ A vs OBJ B' },
      expectConcept: 'socrates-feed'
    },
    {
      module: 'traffic',
      event: 'alt-mode-toggled',
      detail: { mode: 'mean' },
      expectConcept: 'altitude'
    },
    {
      module: 'traffic',
      event: 'chart-selected',
      detail: { chartTitle: 'Inclination distribution chart', conceptId: 'inclination' },
      expectConcept: 'inclination'
    },
    // Trajectory Lab
    {
      module: 'trajectory',
      event: 'maneuver-run',
      detail: { dvMs: 120, direction: 'prograde', deltaPeKm: 1.4, deltaApKm: 425.2, deltaIncDeg: 0, deltaPeriodMin: 4.5, peKm: 150 },
      expectConcept: 'prograde-burn',
      expectText: '425'
    },
    {
      module: 'trajectory',
      event: 'dir-changed',
      detail: { direction: 'normal' },
      expectConcept: 'normal-antinormal'
    },
    {
      module: 'trajectory',
      event: 'dv-changed',
      detail: { dvMs: 85 },
      expectConcept: 'delta-v',
      expectText: '85'
    },
    {
      module: 'trajectory',
      event: 'elements-applied',
      expectConcept: 'orbital-elements'
    },
    {
      module: 'trajectory',
      event: 'fragmentation-run',
      detail: { count: 40, spread: 120 },
      expectConcept: 'fragmentation-cloud',
      expectText: '40'
    },
    {
      module: 'trajectory',
      event: 'comparison-changed',
      detail: { scenario: 'Active mitigation' },
      expectConcept: 'debris-mitigation'
    },
    // Data Observatory
    {
      module: 'observatory',
      event: 'card-inspected',
      detail: { section: 'known' },
      expectConcept: 'observed-data'
    },
    {
      module: 'observatory',
      event: 'card-inspected',
      detail: { section: 'unknown' },
      expectConcept: 'missing-value'
    },
    {
      module: 'observatory',
      event: 'card-inspected',
      detail: { section: 'socrates' },
      expectConcept: 'socrates-feed'
    },
    // Sustainability Observatory
    {
      module: 'sustainability',
      event: 'pmd-changed',
      detail: { pmdLabel: '5-year rule', valueLabel: '5-year rule', avgDelta: -18.4 },
      expectConcept: 'post-mission-disposal'
    },
    {
      module: 'sustainability',
      event: 'adr-changed',
      detail: { pmdLabel: '25-year rule', valueLabel: 'High', avgDelta: -12.0 },
      expectConcept: 'active-debris-removal'
    },
    {
      module: 'sustainability',
      event: 'preset-selected',
      detail: { pmdLabel: '5-year rule', valueLabel: 'Strong mitigation', avgDelta: -24.5 },
      expectConcept: 'debris-mitigation'
    },
    {
      module: 'sustainability',
      event: 'chart-selected',
      detail: { chartTitle: 'Altitude shell congestion snapshot', conceptId: 'orbital-congestion' },
      expectConcept: 'orbital-congestion'
    },
    // AI Analyst
    {
      module: 'visualiser',
      event: 'ai-interacted',
      detail: { moduleKey: 'visualiser' },
      expectConcept: 'ai-capabilities'
    },
    {
      module: 'traffic',
      event: 'ai-answer-received',
      detail: { terms: [{ conceptId: 'tca', label: 'TCA' }] },
      expectConcept: 'ai-verification'
    },
    {
      module: 'trajectory',
      event: 'ai-unavailable',
      detail: { code: 'KEY_MISSING' },
      expectConcept: 'ai-failures'
    }
  ];

  for (const c of cases) {
    const m = buildTeachingMoment({
      module: c.module,
      event: c.event,
      detail: c.detail || {},
      context: c.context || {},
      level: 1
    });
    assert.ok(m.title?.trim(), `Missing title for ${c.module}:${c.event}`);
    assert.ok(m.badge?.trim(), `Missing badge for ${c.module}:${c.event}`);
    assert.ok(m.explain?.trim(), `Missing explain for ${c.module}:${c.event}`);
    assert.ok(CONCEPTS[m.conceptId], `Invalid conceptId ${m.conceptId} for ${c.module}:${c.event}`);
    assert.equal(m.conceptId, c.expectConcept, `Unexpected conceptId for ${c.module}:${c.event}`);
    assert.ok(m.explore?.text, `Missing explore text for ${c.module}:${c.event}`);
    assert.ok(m.discover?.text && CONCEPTS[m.discover.relatedConceptId], `Invalid discover block for ${c.module}:${c.event}`);
    if (c.expectText) {
      const combined = `${m.title} ${m.explain} ${m.explore.text} ${m.discover.text}`;
      assert.ok(combined.includes(c.expectText), `Expected live value "${c.expectText}" in teaching moment for ${c.module}:${c.event}`);
    }
  }
});

test('Interactive Learning: L1, L2, and L3 explanations are distinct and never fabricate missing numbers', () => {
  const scenarios = [
    {
      module: 'visualiser',
      event: 'object-selected',
      context: { selectedObject: { name: 'ISS (ZARYA)', id: '25544', altKm: 418, incDeg: 51.64, ecc: 0.0005, periodMin: 92.9 } }
    },
    {
      module: 'traffic',
      event: 'ca-computed',
      context: { activePair: { nameA: 'SAT-A', nameB: 'DEB-B', minDistKm: 6.1, relSpeedKmS: 14.2 } }
    },
    {
      module: 'trajectory',
      event: 'maneuver-run',
      detail: { dvMs: 50, direction: 'prograde', deltaPeKm: 0.5, deltaApKm: 170.3, deltaIncDeg: 0, deltaPeriodMin: 1.8 }
    }
  ];

  for (const s of scenarios) {
    const l1 = buildTeachingMoment({ ...s, level: 1 }).explain;
    const l2 = buildTeachingMoment({ ...s, level: 2 }).explain;
    const l3 = buildTeachingMoment({ ...s, level: 3 }).explain;
    assert.notEqual(l1, l2, `L1 and L2 must differ for ${s.event}`);
    assert.notEqual(l2, l3, `L2 and L3 must differ for ${s.event}`);
    assert.notEqual(l1, l3, `L1 and L3 must differ for ${s.event}`);
  }

  // Missing-data honesty checks
  const missingSel = buildTeachingMoment({ module: 'visualiser', event: 'object-selected', context: {}, level: 1 });
  const missingPair = buildTeachingMoment({ module: 'traffic', event: 'ca-computed', context: {}, level: 1 });
  const missingBurn = buildTeachingMoment({ module: 'trajectory', event: 'maneuver-run', detail: {}, level: 1 });

  for (const m of [missingSel, missingPair, missingBurn]) {
    const all = `${m.title} ${m.explain} ${m.explore.text} ${m.discover.text}`;
    assert.ok(!/NaN|undefined|null/i.test(all), `Found unguarded missing token in: ${all}`);
  }
});

test('Interactive Learning: listener cleanup, debouncing, offline safety, CSS responsiveness, and untouched homepage', () => {
  const learnContent = fs.readFileSync(path.join(SITE, 'assets/js/learn-content.js'), 'utf8');
  const learnState = fs.readFileSync(path.join(SITE, 'assets/js/learn-state.js'), 'utf8');
  const learnUi = fs.readFileSync(path.join(SITE, 'assets/js/learn-ui.js'), 'utf8');
  const modulesCss = fs.readFileSync(path.join(SITE, 'modules.css'), 'utf8');

  // Exports & lifecycle hygiene in learn-ui.js
  for (const token of [
    'export function getLastTeachingMoment',
    'export function reportLearnInteraction',
    'export function cleanupExploreAndUnderstand',
    'DEBOUNCED_EVENTS',
    'removeEventListener',
    '.disconnect()'
  ]) {
    assert.ok(learnUi.includes(token), `learn-ui.js missing expected guard/export: ${token}`);
  }

  // Zero network/AI calls and zero unsafe innerHTML assignment in learning core
  for (const [name, src] of [['learn-content.js', learnContent], ['learn-state.js', learnState], ['learn-ui.js', learnUi]]) {
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon/.test(src), `${name} must not perform network calls`);
    assert.ok(!/\.innerHTML\s*=/.test(src), `${name} must not assign innerHTML directly`);
  }

  // CSS companion, pulse, reduced motion, mobile sheet coordination
  for (const token of [
    '.eu-companion',
    '.eu-learn-pulse',
    'prefers-reduced-motion',
    '@media(max-width:920px)',
    '@media(max-width:620px)',
    '@media(max-width:390px)',
    '@media(max-width:360px)',
    '#euGuidanceBar:not([hidden]).is-minimized ~ .eu-mission-card',
    '.eu-ai-guide',
    '.eu-ai-terms'
  ]) {
    assert.ok(modulesCss.includes(token), `modules.css missing expected rule: ${token}`);
  }

  // Homepage must remain completely untouched
  for (const file of ['index.html', 'styles.css', 'app.js']) {
    const src = fs.readFileSync(path.join(SITE, file), 'utf8');
    for (const marker of ['learn-ui', 'learn-content', 'learn-state', 'eu-companion', 'eu-ai-guide', 'euGuidanceBar']) {
      assert.ok(!src.includes(marker), `Homepage file ${file} must not contain ${marker}`);
    }
  }
});

// ---------------- Minimal DOM harness for behavioral regression tests ----------------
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
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    insertBefore(node, ref) {
      node.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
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
    click() {
      const list = this.listeners.get('click') || [];
      for (const fn of list) fn({ preventDefault() {}, stopPropagation() {}, target: this });
    }
    focus() {}
    scrollIntoView() {}
    matches(sel) {
      if (sel.startsWith('#')) return this.id === sel.slice(1);
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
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
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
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
      return [this.textContent, ...this.children.map((c) => c.allText ? c.allText() : (c.textContent || ''))].filter(Boolean).join(' ');
    }
  }

  const documentElement = new MiniElement('html');
  const body = new MiniElement('body');
  documentElement.append(body);
  const storage = createMemoryStorage();
  const doc = {
    documentElement,
    body,
    createElement: (tag) => new MiniElement(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };
  const win = {
    localStorage: storage,
    matchMedia: () => ({ matches: false }),
    dispatchEvent() {}
  };
  return { doc, win, body, storage, MiniElement };
}

test('Fix 1: active mission becomes compact tracker when Learn mode is off and resumes at the same step', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  const targetNode = doc.createElement('button');
  targetNode.id = 'searchInput';
  body.append(targetNode);
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');
    learnStore.exitMission();
    learnStore.resetMission('mission-01');
    learnStore.setLearnMode(false);
    learnUi.cleanupExploreAndUnderstand();
    learnUi.initExploreAndUnderstand({ module: 'visualiser', getLiveContext: () => ({}) });

    const companion = body.querySelector('#euGuidanceBar');
    const card = body.querySelector('#euMissionCard');
    assert.ok(companion && card);

    // No active mission => no tracker shown
    assert.equal(card.hidden, true);
    assert.equal(card.classList.contains('is-tracker'), false);

    // Start mission, advance to step 2 (index 1), enable Learn mode
    learnStore.setLearnMode(true);
    learnStore.startMission('mission-01', 1);
    learnStore.markMissionStepDone('mission-01', 'm1-s1', 5);
    assert.equal(companion.hidden, false);
    assert.equal(card.hidden, false);
    assert.equal(card.classList.contains('is-tracker'), false);
    assert.equal(card.getAttribute('data-mission-mode'), 'full');
    assert.ok(card.allText().includes('Step 2 of'));

    // Disable Learn mode while mission is active
    targetNode.classList.add('eu-learn-pulse');
    learnStore.setLearnMode(false);
    assert.equal(companion.hidden, true, 'Teaching companion must hide in Explore mode');
    assert.equal(card.hidden, false, 'Active mission must stay available as a compact tracker');
    assert.equal(card.classList.contains('is-tracker'), true);
    assert.equal(card.getAttribute('data-mission-mode'), 'tracker');
    assert.equal(targetNode.classList.contains('eu-mission-target'), false, 'Mission highlight must clear when Learn mode is off');
    assert.ok(card.allText().includes('Step 2/'), 'Tracker must preserve current step');
    const snapOff = learnStore.snapshot();
    assert.equal(snapOff.mission.activeMissionId, 'mission-01');
    assert.equal(snapOff.mission.stepIndex, 1);
    assert.deepEqual(snapOff.mission.completedStepsByMission['mission-01'], ['m1-s1']);

    // Resume via tracker button => restores full companion and full mission card at exact same step
    const resumeBtn = card.querySelector('#euMissionResumeBtn');
    assert.ok(resumeBtn, 'Tracker must expose a Resume button');
    resumeBtn.click();
    assert.equal(learnStore.isLearnMode(), true);
    assert.equal(companion.hidden, false);
    assert.equal(card.classList.contains('is-tracker'), false);
    assert.equal(card.getAttribute('data-mission-mode'), 'full');
    assert.ok(card.allText().includes('Step 2 of'));

    // Explicit exit removes the tracker completely
    learnStore.setLearnMode(false);
    const exitBtn = card.querySelector('#euMissionExitBtn');
    assert.ok(exitBtn, 'Tracker must expose an Exit button');
    exitBtn.click();
    assert.equal(learnStore.getMissionState().activeMissionId, null);
    assert.equal(card.hidden, true);
    assert.equal(card.classList.contains('is-tracker'), false);
    learnUi.cleanupExploreAndUnderstand();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Fix 2: sustainability scenario reset updates learning context with actual reset values', () => {
  const susSrc = fs.readFileSync(path.join(SITE, 'assets/js/sustainability-observatory.js'), 'utf8');
  const resetStart = susSrc.indexOf("el('susResetScenarioBtn')?.addEventListener('click'");
  assert.ok(resetStart >= 0, 'Expected susResetScenarioBtn click handler');
  const resetSnippet = susSrc.slice(resetStart, resetStart + 900);
  assert.ok(resetSnippet.includes("reportLearnInteraction('sustainability-scenario-reset'"), 'Reset handler must emit sustainability-scenario-reset');
  assert.ok(resetSnippet.includes('sc.selected.pmdRule') && resetSnippet.includes('avgDelta'), 'Reset handler must pass actual computed values');
  assert.ok(resetSnippet.includes('if (!pmdEl || !cadEl || !fragEl || !adrEl) return;'), 'Reset handler must guard missing controls before notifying');

  // Verify teaching moment replaces a stale pre-reset explanation with actual reset values
  const stale = buildTeachingMoment({
    module: 'sustainability',
    event: 'frag-sensitivity-changed',
    detail: { pmdLabel: 'Low Compliance', valueLabel: 'Very High', avgDelta: 19.5 },
    level: 1
  });
  assert.ok(stale.title.includes('Very High'));

  const resetMoment = buildTeachingMoment({
    module: 'sustainability',
    event: 'sustainability-scenario-reset',
    detail: {
      pmdLabel: '5-year rule',
      cadenceLevel: 'Moderate',
      fragSensitivity: 'Baseline',
      adrEffort: 'Moderate (targeted)',
      avgDelta: -6.25
    },
    level: 1
  });
  assert.equal(resetMoment.badge, 'SCENARIO RESET');
  assert.equal(resetMoment.conceptId, 'debris-mitigation');
  assert.ok(resetMoment.explain.includes('5-year rule'));
  assert.ok(resetMoment.explain.includes('-6.3'));
  assert.ok(!resetMoment.explain.includes('Very High'), 'Stale pre-reset explanation must not remain');
  assert.ok(!/NaN|undefined|null/i.test(resetMoment.explain));
});

test('Fix 3: AI learning prompts update immediately on mode change without resetting question or making API calls', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error('Should not call API on mode switch'); };

  const { doc, win, body } = createMiniDom();
  const host = doc.createElement('div');
  host.id = 'aiAnalyst';
  body.append(host);
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const vendorSatUrl = pathToFileURL(path.join(SITE, 'assets/vendor/satellite.es.js')).href;
    const hookSource = `
      export async function resolve(specifier, context, nextResolve) {
        if (specifier === 'satellite.js') {
          return { url: ${JSON.stringify(vendorSatUrl)}, shortCircuit: true };
        }
        return nextResolve(specifier, context);
      }
    `;
    register(`data:text/javascript;base64,${Buffer.from(hookSource).toString('base64')}`);
    const { mountAiAnalyst } = await import(pathToFileURL(path.join(SITE, 'assets/js/ai-analyst.js')).href);
    const handle = mountAiAnalyst(host, {
      title: 'AI Orbital Analyst',
      mode: 'sustainability',
      modes: [
        { key: 'sustainability', label: 'Sustainability', env: 'mixed', presets: ['Preset S'] },
        { key: 'observatory', label: 'Data Limits', env: 'observed', presets: ['Preset O'] }
      ]
    });

    const promptRow = host.querySelector('.eu-ai-prompt-row');
    const modeBar = host.querySelector('.ai-mode-bar');
    const input = host.querySelector('.ai-input');
    const output = host.querySelector('.ai-output');

    const getPromptTexts = () => promptRow.children.map((c) => c.textContent);
    assert.deepEqual(getPromptTexts(), AI_LEARNING_PROMPTS.sustainability);

    // Simulate an in-progress question & displayed answer
    input.value = 'Keep my custom question';
    output.hidden = false;
    const savedAnswerNode = doc.createElement('p');
    savedAnswerNode.textContent = 'Existing answer stays put';
    output.append(savedAnswerNode);

    // Click the Data Limits (observatory) mode tab
    const obsTab = modeBar.children.find((b) => b.textContent === 'Data Limits');
    assert.ok(obsTab);
    obsTab.click();

    assert.deepEqual(getPromptTexts(), AI_LEARNING_PROMPTS.observatory, 'Prompts must update to observatory mode immediately');
    assert.equal(input.value, 'Keep my custom question', 'User question must not be reset on mode change');
    assert.equal(output.hidden, false, 'Existing conversation output must remain intact');
    assert.ok(output.allText().includes('Existing answer stays put'));
    assert.equal(fetchCalls, 0, 'Mode switch must not trigger any API calls');

    // Programmatic setMode back to sustainability keeps prompts synced without duplicating chips/listeners
    handle.setMode('sustainability');
    assert.deepEqual(getPromptTexts(), AI_LEARNING_PROMPTS.sustainability);
    assert.equal(promptRow.children.length, AI_LEARNING_PROMPTS.sustainability.length);
    assert.equal(modeBar.children.length, 2, 'Mode tabs must not duplicate');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});
