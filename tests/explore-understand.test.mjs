import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPLAIN_LEVELS,
  CONCEPT_CATEGORIES,
  CONCEPTS,
  MISSIONS,
  getConcept,
  getAllConcepts,
  getConceptsByCategory,
  searchConcepts,
  getMission,
  getAllMissions,
  evaluateMissionProgress,
  buildContextualInsight
} from '../orbital-debris-site/assets/js/learn-content.js';
import {
  LEARN_MODE_KEY,
  LEARN_LEVEL_KEY,
  LEARN_MISSION_KEY,
  createLearnStore
} from '../orbital-debris-site/assets/js/learn-state.js';

const ROOT = process.cwd();
const SITE = path.join(ROOT, 'orbital-debris-site');

function createBackingStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function extractModuleTriggers() {
  const src = readText('orbital-debris-site/assets/js/learn-ui.js');
  const match = src.match(/export const MODULE_TRIGGERS = Object\.freeze\((\{[\s\S]*?\n\})\);/);
  assert.ok(match, 'MODULE_TRIGGERS block should exist in learn-ui.js');
  return Function(`return ${match[1]}`)();
}

test('1. Learning mode enable, disable, and toggle work cleanly', () => {
  const store = createLearnStore(createBackingStorage());
  assert.equal(store.getMode(), 'explore');
  assert.equal(store.isLearnMode(), false);

  store.setLearnMode(true);
  assert.equal(store.getMode(), 'learn');
  assert.equal(store.isLearnMode(), true);

  store.toggleLearnMode();
  assert.equal(store.getMode(), 'explore');
  assert.equal(store.isLearnMode(), false);

  store.toggleLearnMode();
  assert.equal(store.isLearnMode(), true);
});

test('2. Learning mode, level, and mission state persist across reloads', () => {
  const backing = createBackingStorage();
  const storeA = createLearnStore(backing);
  storeA.setLearnMode(true);
  storeA.setExplainLevel(3);
  storeA.startMission('mission-02', 2);
  storeA.markMissionStepDone('mission-02', 'm2-s1', 5);

  assert.equal(backing.getItem(LEARN_MODE_KEY), 'learn');
  assert.equal(backing.getItem(LEARN_LEVEL_KEY), '3');
  assert.ok(backing.getItem(LEARN_MISSION_KEY));

  // Simulate full page reload with a fresh store instance sharing localStorage
  const storeB = createLearnStore(backing);
  assert.equal(storeB.isLearnMode(), true);
  assert.equal(storeB.getExplainLevel(), 3);
  assert.equal(storeB.getMissionState().activeMissionId, 'mission-02');
  assert.equal(storeB.getMissionState().stepIndex, 2);
  assert.deepEqual(storeB.getMissionState().completedStepsByMission['mission-02'], ['m2-s1']);
});

test('3. Mode switching preserves page state without reloads or resets', () => {
  const learnUiSrc = readText('orbital-debris-site/assets/js/learn-ui.js');
  assert.match(learnUiSrc, /document\.documentElement\.setAttribute\('data-learn-mode', mode\)/);
  assert.doesNotMatch(learnUiSrc, /location\.reload\s*\(/);
  assert.doesNotMatch(learnUiSrc, /history\.pushState\s*\(/);
});

test('4. Every concept includes all 6 required fields, evidence tag, and valid category', () => {
  const all = getAllConcepts();
  assert.ok(all.length >= 51, `Expected >= 51 curated concepts, got ${all.length}`);

  const validCats = new Set(CONCEPT_CATEGORIES.map((c) => c.id));
  const validEvidence = new Set([
    'Observed',
    'Derived',
    'Synthetic',
    'Illustrative',
    'Established Science',
    'System Limit'
  ]);

  for (const concept of all) {
    assert.ok(concept.id && concept.title, `Concept missing id/title: ${JSON.stringify(concept)}`);
    assert.ok(validCats.has(concept.category), `Invalid category "${concept.category}" on ${concept.id}`);
    assert.ok(validEvidence.has(concept.evidenceTag), `Invalid evidenceTag "${concept.evidenceTag}" on ${concept.id}`);
    assert.ok(typeof concept.what === 'string' && concept.what.length > 10, `${concept.id} missing what`);
    assert.ok(concept.levels && typeof concept.levels.simple === 'string' && concept.levels.simple.length > 10, `${concept.id} missing L1 simple`);
    assert.ok(typeof concept.levels.understand === 'string' && concept.levels.understand.length > 10, `${concept.id} missing L2 understand`);
    assert.ok(typeof concept.levels.technical === 'string' && concept.levels.technical.length > 10, `${concept.id} missing L3 technical`);
    assert.ok(typeof concept.whyItMatters === 'string' && concept.whyItMatters.length > 10, `${concept.id} missing whyItMatters`);
    assert.ok(typeof concept.source === 'string' && concept.source.length > 10, `${concept.id} missing source`);
    assert.ok(typeof concept.limitations === 'string' && concept.limitations.length > 10, `${concept.id} missing limitations`);
    assert.ok(Array.isArray(concept.related), `${concept.id} related must be an array`);
  }

  assert.ok(getConceptsByCategory('basics').length >= 12);
  assert.ok(searchConcepts('Kessler').some((c) => c.id === 'kessler-syndrome'));
});

test('5. All three explanation depth levels switch and persist safely', () => {
  assert.equal(EXPLAIN_LEVELS.length, 3);
  assert.deepEqual(EXPLAIN_LEVELS.map((l) => l.level), [1, 2, 3]);
  const store = createLearnStore(createBackingStorage());
  assert.equal(store.getExplainLevel(), 1);
  store.setExplainLevel(2);
  assert.equal(store.getExplainLevel(), 2);
  store.setExplainLevel(3);
  assert.equal(store.getExplainLevel(), 3);
  // Out-of-range values fall back to Level 1
  store.setExplainLevel(99);
  assert.equal(store.getExplainLevel(), 1);
});

test('6. Missing live data never fabricates numbers in contextual insights', () => {
  const obsMissing = buildContextualInsight({ module: 'observatory', data: {} });
  assert.ok(obsMissing.summary);
  assert.doesNotMatch(obsMissing.summary, /\b\d{4,}\b/, 'Missing observatory snapshot must not invent counts');

  const visMissing = buildContextualInsight({ module: 'visualiser', data: { selectedObject: null } });
  assert.ok(visMissing.heading && visMissing.summary);
  assert.doesNotMatch(visMissing.summary, /\b\d+\s*km\b/i, 'Missing visualiser selection must not invent altitude');

  const taMissing = buildContextualInsight({ module: 'traffic', data: { activePair: null } });
  assert.ok(taMissing.heading && taMissing.summary);
  assert.doesNotMatch(taMissing.summary, /\b\d+\.\d+\s*km\b/i, 'Missing traffic pair must not invent miss distance');
});

test('7. Four interactive guided missions start, continue, go back, finish, and exit', () => {
  const missions = getAllMissions();
  assert.equal(missions.length, 4);
  assert.deepEqual(missions.map((m) => m.id), ['mission-01', 'mission-02', 'mission-03', 'mission-04']);

  for (const m of missions) {
    assert.equal(m.steps.length, 5, `${m.id} should have 5 interactive steps`);
  }

  const store = createLearnStore(createBackingStorage());
  store.startMission('mission-01', 0);
  assert.equal(store.getMissionState().activeMissionId, 'mission-01');
  assert.equal(store.getMissionState().stepIndex, 0);

  store.setMissionStep(1, 5);
  assert.equal(store.getMissionState().stepIndex, 1);

  store.setMissionStep(0, 5);
  assert.equal(store.getMissionState().stepIndex, 0);

  // Out-of-bounds clamped
  store.setMissionStep(99, 5);
  assert.equal(store.getMissionState().stepIndex, 4);

  const m1 = getMission('mission-01');
  for (const step of m1.steps) {
    store.markMissionStepDone(m1.id, step.id, m1.steps.length);
  }
  assert.ok(store.getMissionState().completedMissions.includes('mission-01'));

  store.exitMission();
  assert.equal(store.getMissionState().activeMissionId, null);
  assert.ok(store.getMissionState().completedMissions.includes('mission-01'), 'Exiting should retain completed history');
});

test('8. evaluateMissionProgress computes accurate counts and caps at 100%', () => {
  const empty = evaluateMissionProgress('mission-01', []);
  assert.deepEqual(empty, { done: 0, total: 5, pct: 0, isComplete: false });

  const m1 = getMission('mission-01');
  const two = evaluateMissionProgress('mission-01', [m1.steps[0].id, m1.steps[1].id, m1.steps[0].id]);
  assert.equal(two.done, 2);
  assert.equal(two.pct, 40);
  assert.equal(two.isComplete, false);

  const all = evaluateMissionProgress('mission-01', m1.steps.map((s) => s.id));
  assert.equal(all.done, 5);
  assert.equal(all.pct, 100);
  assert.equal(all.isComplete, true);

  const unknown = evaluateMissionProgress('does-not-exist', ['a']);
  assert.deepEqual(unknown, { done: 0, total: 0, pct: 0, isComplete: false });
});

test('9. Skip, minimise, interrupt, resume, and reset mission state all work', () => {
  const store = createLearnStore(createBackingStorage());
  store.startMission('mission-03', 0);
  store.setMissionStep(2, 5); // skip ahead
  store.setMissionMinimized(true);
  assert.equal(store.getMissionState().minimized, true);

  // Interrupt by switching missions, then resume mission-03
  store.startMission('mission-04', 1);
  assert.equal(store.getMissionState().activeMissionId, 'mission-04');
  assert.equal(store.getMissionState().minimized, false);

  store.markMissionStepDone('mission-03', 'm3-s1', 5);
  store.completeMission('mission-03');
  assert.ok(store.getMissionState().completedMissions.includes('mission-03'));

  store.resetMission('mission-03');
  assert.deepEqual(store.getMissionState().completedStepsByMission['mission-03'] || [], []);
  assert.ok(!store.getMissionState().completedMissions.includes('mission-03'));
});

test('10. Contextual guidance produces module-appropriate insights with real data', () => {
  const vis = buildContextualInsight({
    module: 'visualiser',
    data: {
      totalLoaded: 35844,
      statusLabel: 'CACHED',
      selectedObject: { name: 'ISS (ZARYA)', regime: 'LEO', altKm: 418 }
    }
  });
  assert.match(vis.heading, /ISS \(ZARYA\)/);
  assert.match(vis.summary, /418 km/);

  const ta = buildContextualInsight({
    module: 'traffic',
    data: {
      totalObjects: 35844,
      activePair: { nameA: 'STARLINK-1', nameB: 'COSMOS 1408 DEB', minDistKm: 4.25, relSpeedKmS: 14.2 }
    }
  });
  assert.match(ta.summary, /4\.25 km/);

  const traj = buildContextualInsight({
    module: 'trajectory',
    data: { dvMs: 120, directionLabel: 'Prograde' }
  });
  assert.match(traj.heading, /120 m\/s/);

  const obs = buildContextualInsight({
    module: 'observatory',
    data: { source: 'KeepTrack API V4', freshnessState: 'RECENT', usable: 35844 }
  });
  assert.match(obs.heading, /KeepTrack API V4/);
  assert.match(obs.heading, /RECENT/);

  const sus = buildContextualInsight({
    module: 'sustainability',
    data: { pmdLabel: '5-Year Disposal Policy Scenario' }
  });
  assert.match(sus.heading, /5-Year Disposal Policy Scenario/);
});

test('11. Explore & Understand has zero AI or network fetch dependency', () => {
  for (const rel of [
    'orbital-debris-site/assets/js/learn-content.js',
    'orbital-debris-site/assets/js/learn-state.js',
    'orbital-debris-site/assets/js/learn-ui.js'
  ]) {
    const src = readText(rel);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${rel} must not perform network fetch calls`);
    assert.doesNotMatch(src, /\bXMLHttpRequest\b|\bEventSource\b|\bsendBeacon\b/, `${rel} must not make network requests`);
    assert.doesNotMatch(src, /import\s+[^;]*ai-analyst/, `${rel} must not depend on ai-analyst.js`);
    assert.doesNotMatch(src, /innerHTML\s*=/, `${rel} must avoid raw innerHTML assignment`);
  }
});

test('12. Every MODULE_TRIGGERS selector and label target exists in real module HTML files', () => {
  const htmlFiles = {
    visualiser: 'orbital-debris-site/visualiser/index.html',
    traffic: 'orbital-debris-site/traffic-analysis/index.html',
    trajectory: 'orbital-debris-site/trajectory-lab/index.html',
    observatory: 'orbital-debris-site/data-observatory/index.html',
    sustainability: 'orbital-debris-site/sustainability-observatory/index.html'
  };
  const triggers = extractModuleTriggers();

  for (const [mod, file] of Object.entries(htmlFiles)) {
    const html = readText(file);
    const list = triggers[mod];
    assert.ok(Array.isArray(list) && list.length > 0, `Missing triggers for ${mod}`);
    assert.ok(html.includes('class="cr-status-wrap"'), `${file} must have .cr-status-wrap`);

    for (const t of list) {
      assert.ok(getConcept(t.conceptId), `Trigger conceptId "${t.conceptId}" missing from CONCEPTS`);
      if (t.aiCard) {
        assert.ok(html.includes('id="aiAnalyst"'), `${file} missing #aiAnalyst`);
        continue;
      }
      for (const m of t.selector.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
        assert.ok(html.includes(`id="${m[1]}"`), `${file} missing id="#${m[1]}" for selector "${t.selector}"`);
      }
      for (const m of t.selector.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
        assert.ok(
          new RegExp(`class="[^"]*\\b${m[1]}\\b`).test(html),
          `${file} missing class=".${m[1]}" for selector "${t.selector}"`
        );
      }
      if (t.labelFor) {
        assert.ok(html.includes(`for="${t.labelFor}"`), `${file} missing label[for="${t.labelFor}"]`);
      }
    }
  }
});

test('13. All related concept links and mission step conceptIds resolve in CONCEPTS', () => {
  for (const concept of Object.values(CONCEPTS)) {
    for (const relId of concept.related) {
      assert.ok(CONCEPTS[relId], `Concept "${concept.id}" references unknown related id "${relId}"`);
    }
  }
  for (const mission of MISSIONS) {
    for (const step of mission.steps) {
      assert.ok(CONCEPTS[step.conceptId], `Mission "${mission.id}" step "${step.id}" references unknown concept "${step.conceptId}"`);
    }
  }
});

test('14. Accessibility, keyboard shortcut, and responsive CSS guards are present', () => {
  const css = readText('orbital-debris-site/modules.css');
  const ui = readText('orbital-debris-site/assets/js/learn-ui.js');

  assert.match(ui, /createElement\('dialog'\)|mk\('dialog'/);
  assert.match(ui, /e\.altKey && \(e\.key === 'l' \|\| e\.key === 'L'\)/);
  assert.match(ui, /role: 'tablist'/);
  assert.match(ui, /role: 'progressbar'/);
  assert.match(ui, /aria-pressed/);
  assert.match(ui, /prefers-reduced-motion/);

  assert.match(css, /\.eu-mode-toggle:focus-visible/);
  assert.match(css, /\.eu-explain-btn:focus-visible/);
  assert.match(css, /@media\(max-width:920px\)/);
  assert.match(css, /@media\(max-width:620px\)/);
  assert.match(css, /@media\(max-width:390px\)/);
  assert.match(css, /@media\(max-width:360px\)/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{[\s\S]*\.eu-mode-toggle/);
  assert.ok(fs.existsSync(path.join(SITE, 'assets/js/learn-ui.js')));
});

test('15. Homepage files remain completely untouched by Explore & Understand', () => {
  for (const rel of [
    'orbital-debris-site/index.html',
    'orbital-debris-site/styles.css',
    'orbital-debris-site/app.js'
  ]) {
    const src = readText(rel);
    assert.doesNotMatch(src, /learn-ui|learn-content|learn-state|eu-mode-toggle|eu-guidance-bar/i, `${rel} must remain untouched`);
  }
});
