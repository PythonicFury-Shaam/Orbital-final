import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
