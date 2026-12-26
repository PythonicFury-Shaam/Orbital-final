import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

import { sanitizeContext } from '../server/ai.js';
import {
  KNOWLEDGE_CHECKS,
  AI_LEARNING_PROMPTS,
  evaluateMissionProgress,
  buildTeachingMoment,
  getMission
} from '../orbital-debris-site/assets/js/learn-content.js';
import { createLearnStore, LEARN_COMPANION_KEY } from '../orbital-debris-site/assets/js/learn-state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SITE = path.join(ROOT, 'orbital-debris-site');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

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
    insertAdjacentElement(_pos, node) {
      if (this.parentElement) this.parentElement.append(node);
      return node;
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

test('H1: sanitizeContext preserves sustainabilityComparison nested scores while keeping MAX_CONTEXT_DEPTH=3', () => {
  const aiSrc = fs.readFileSync(path.join(ROOT, 'server/ai.js'), 'utf8');
  assert.ok(/const\s+MAX_CONTEXT_DEPTH\s*=\s*3\b/.test(aiSrc), 'MAX_CONTEXT_DEPTH must remain 3');

  const input = {
    module: 'sustainability',
    sustainabilityComparison: {
      baseline: {
        label: '25-Year Legacy Baseline',
        scores: { congestion: 72, legacy: 84, frag: 68, coord: 70, rogueNested: { deep: 1 } }
      },
      selected: {
        label: 'Scenario B (5-yr)',
        scores: { congestion: 48, legacy: 42, frag: 45, coord: 51 }
      },
      extraJunk: { a: { b: { c: { d: 'strip' } } } }
    },
    arbitraryDeep: { l1: { l2: { l3: { l4: { l5: 'must-not-survive' } } } } }
  };

  const out = sanitizeContext(input);
  assert.deepEqual(out.sustainabilityComparison.baseline.scores, {
    congestion: 72,
    legacy: 84,
    frag: 68,
    coord: 70
  });
  assert.deepEqual(out.sustainabilityComparison.selected.scores, {
    congestion: 48,
    legacy: 42,
    frag: 45,
    coord: 51
  });
  assert.equal('rogueNested' in out.sustainabilityComparison.baseline.scores, false);
  assert.equal('extraJunk' in out.sustainabilityComparison, false);
  assert.ok(!JSON.stringify(out).includes('must-not-survive'), 'Arbitrary nesting past depth 3 must still be stripped');
});

test('H2: audit patch archive is removed and server/vercel block archives, sql, bak, patch, and /tests/', () => {
  assert.equal(
    fs.existsSync(path.join(SITE, 'orbital-final-audit-patch.zip')),
    false,
    'orbital-final-audit-patch.zip must not exist in web root'
  );
  const serverJs = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const vercelJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  for (const ext of ['zip', 'sql', 'bak', 'patch']) {
    assert.ok(serverJs.includes(ext), `server.js must block .${ext} files`);
  }
  assert.ok(serverJs.includes('/tests/'), 'server.js must block /tests/');

  const denyRoutes = (vercelJson.routes || []).filter((r) => r.status === 404);
  assert.ok(denyRoutes.length >= 2, 'vercel.json must define 404 deny routes');
  const combinedSrc = denyRoutes.map((r) => r.src).join(' ');
  assert.ok(combinedSrc.includes('tests') && combinedSrc.includes('zip') && combinedSrc.includes('sql') && combinedSrc.includes('patch') && combinedSrc.includes('bak'));
});

test('H3 & M1 CSS: modules.css fixes box-sizing, breakpoints without .cr-page overflow masking, and [hidden] overrides .cr-btn', () => {
  const css = fs.readFileSync(path.join(SITE, 'modules.css'), 'utf8');
  assert.ok(css.includes('box-sizing:border-box'), 'Expected global box-sizing:border-box reset');
  assert.ok(css.includes('html,body{margin:0;padding:0}'), 'Expected zero html/body margin reset');
  assert.ok(css.includes('@media(max-width:1080px)'), 'Expected 1080px breakpoint for 820px tablet layout');
  assert.ok(css.includes('@media(max-width:920px)'), 'Expected 920px breakpoint');
  assert.ok(css.includes('@media(max-width:620px)'), 'Expected 620px breakpoint');
  assert.ok(css.includes('@media(max-width:360px)'), 'Expected 360px breakpoint');
  assert.ok(css.includes('.cr-btn[hidden]') && css.includes('display:none!important'), '[hidden] must override .cr-btn inline-flex');

  const crPageMatch = /\.cr-page\s*\{([^}]*)\}/.exec(css);
  assert.ok(crPageMatch, 'Expected .cr-page rule');
  assert.ok(!/overflow-x\s*:\s*hidden/i.test(crPageMatch[1]), '.cr-page must not mask overflow with overflow-x:hidden');
});

test('H4: mission skip, completion, resume, and progress consistency across store, evaluator, card, tracker, and drawer', async () => {
  const mission = getMission('mission-01');
  const total = mission.steps.length;
  const s = mission.steps.map((x) => x.id);

  // Store + evaluator unit checks
  const storage = createMemoryStorage();
  const store = createLearnStore(storage);
  store.startMission('mission-01', 0);

  // Skip 1 step — NOT complete
  store.skipMissionStep('mission-01', s[0], total);
  let snap = store.snapshot();
  let prog = evaluateMissionProgress('mission-01', snap.mission.completedStepsByMission['mission-01'], snap.mission.skippedStepsByMission['mission-01'], snap.mission.completedMissions);
  assert.equal(prog.done, 0);
  assert.equal(prog.skipped, 1);
  assert.equal(prog.resolved, 1);
  assert.equal(prog.isComplete, false);

  // Complete step 2, skip step 3 — partial progress
  store.markMissionStepDone('mission-01', s[1], total);
  store.skipMissionStep('mission-01', s[2], total);
  snap = store.snapshot();
  prog = evaluateMissionProgress('mission-01', snap.mission.completedStepsByMission['mission-01'], snap.mission.skippedStepsByMission['mission-01'], snap.mission.completedMissions);
  assert.equal(prog.done, 1);
  assert.equal(prog.skipped, 2);
  assert.equal(prog.resolved, 3);
  assert.equal(prog.isComplete, false);

  // Skipping the final step while an earlier step is still unresolved does NOT falsely complete
  store.skipMissionStep('mission-01', s[total - 1], total);
  snap = store.snapshot();
  prog = evaluateMissionProgress('mission-01', snap.mission.completedStepsByMission['mission-01'], snap.mission.skippedStepsByMission['mission-01'], snap.mission.completedMissions);
  assert.equal(prog.isComplete, false);

  // Completing a previously skipped step moves it from skipped -> done without double counting
  store.markMissionStepDone('mission-01', s[0], total);
  snap = store.snapshot();
  prog = evaluateMissionProgress('mission-01', snap.mission.completedStepsByMission['mission-01'], snap.mission.skippedStepsByMission['mission-01'], snap.mission.completedMissions);
  assert.equal(prog.done, 2);
  assert.equal(prog.skipped, 2);
  assert.equal(prog.resolved, 4);

  // Resolving every remaining step completes mission
  for (const id of s) store.markMissionStepDone('mission-01', id, total);
  snap = store.snapshot();
  prog = evaluateMissionProgress('mission-01', snap.mission.completedStepsByMission['mission-01'], snap.mission.skippedStepsByMission['mission-01'], snap.mission.completedMissions);
  assert.equal(prog.done, total);
  assert.equal(prog.skipped, 0);
  assert.equal(prog.resolved, total);
  assert.equal(prog.isComplete, true);

  // Reload persistence preserves skipped & completed cleanly, and reset clears both
  const reloaded = createLearnStore(storage);
  assert.equal(reloaded.getMissionState().completedMissions.includes('mission-01'), true);
  reloaded.resetMission('mission-01');
  const afterReset = reloaded.getMissionState();
  assert.equal(afterReset.completedStepsByMission['mission-01'], undefined);
  assert.equal(afterReset.skippedStepsByMission['mission-01'], undefined);
  assert.equal(afterReset.completedMissions.includes('mission-01'), false);

  // UI integration check: Skip button uses skipMissionStep and card/tracker match
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');
    learnStore.resetMission('mission-01');
    learnStore.setLearnMode(true);
    learnUi.cleanupExploreAndUnderstand();
    learnUi.initExploreAndUnderstand({ module: 'visualiser', getLiveContext: () => ({}) });
    learnStore.startMission('mission-01', 0);

    const card = body.querySelector('#euMissionCard');
    const skipBtn = card.querySelector('#euMissionSkipBtn');
    assert.ok(skipBtn);
    skipBtn.click();
    assert.deepEqual(learnStore.getMissionState().skippedStepsByMission['mission-01'], [s[0]]);
    assert.ok(card.allText().includes(`(1/${total})`), 'Card progress must reflect skipped step');

    // Toggle Learn off => tracker matches resolved/total
    learnStore.setLearnMode(false);
    assert.ok(card.allText().includes(`(1/${total})`), 'Tracker progress must match card');

    // Drawer Missions view matches skipped & resolved count
    learnUi.openMissionsDrawer();
    const drawerText = body.querySelector('#euDrawerDialog').allText();
    assert.ok(drawerText.includes(`1/${total} steps (1 skipped)`), `Drawer must show consistent progress, got: ${drawerText}`);
    learnUi.cleanupExploreAndUnderstand();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('H5 & M1 JS: AI prompts follow module and mode, and retryBtn is strictly gated to retryable errors', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => ({ error: 'API key missing', code: 'KEY_MISSING', retryable: false })
    };
  };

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

    // Every module + mode resolves cleanly without falling back to visualiser
    const cases = [
      { base: 'visualiser', mode: 'object', expected: AI_LEARNING_PROMPTS.object },
      { base: 'traffic', mode: 'conjunction', expected: AI_LEARNING_PROMPTS.conjunction },
      { base: 'traffic', mode: 'general', expected: AI_LEARNING_PROMPTS.traffic },
      { base: 'trajectory', mode: 'lab', expected: AI_LEARNING_PROMPTS.lab },
      { base: 'trajectory', mode: 'general', expected: AI_LEARNING_PROMPTS.trajectory },
      { base: 'observatory', mode: 'general', expected: AI_LEARNING_PROMPTS.observatory },
      { base: 'sustainability', mode: 'general', expected: AI_LEARNING_PROMPTS.sustainability }
    ];

    for (const c of cases) {
      const box = doc.createElement('div');
      body.append(box);
      const handle = mountAiAnalyst(box, {
        title: 'AI Analyst',
        mode: c.base,
        modes: [
          { key: c.mode, label: c.mode, env: 'observed', presets: ['p1'] },
          { key: c.base, label: c.base, env: 'observed', presets: ['p2'] },
          { key: 'general', label: 'general', env: 'observed', presets: ['p3'] }
        ]
      });
      const promptRow = box.querySelector('.eu-ai-prompt-row');
      assert.deepEqual(promptRow.children.map((n) => n.textContent), c.expected, `Mismatch for ${c.base}:${c.mode}`);
      handle.setMode('general');
      const fallbackExpect = AI_LEARNING_PROMPTS[c.base];
      assert.deepEqual(promptRow.children.map((n) => n.textContent), fallbackExpect, `general in ${c.base} must fall back to ${c.base}`);
    }
    assert.equal(fetchCalls, 0, 'Mounting and switching modes must make zero API calls');

    // M1: Retry button must stay hidden for KEY_MISSING / non-retryable error
    const retryHost = doc.createElement('div');
    body.append(retryHost);
    const retryHandle = mountAiAnalyst(retryHost, { title: 'AI Analyst', mode: 'observatory' });
    await retryHandle.runQuestion('Test question', 'observatory');
    const retryBtn = retryHost.querySelector('.ai-retry-btn');
    assert.ok(retryBtn);
    assert.equal(retryBtn.hidden, true, 'Retry button must be hidden on KEY_MISSING / non-retryable error');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});

test('H6: aggregateInactiveDefunct handles Inactive-only, Defunct-only, both, and neither accurately', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 503,
    headers: { get: () => 'application/json' },
    json: async () => ({ error: 'offline test' })
  });
  const { doc, win, body } = createMiniDom();
  for (const [id, val] of [
    ['susPmdRule', '5yr'],
    ['susCadence', '2'],
    ['susFrag', '2'],
    ['susAdr', '1']
  ]) {
    const sel = doc.createElement('select');
    sel.id = id;
    sel.value = val;
    body.append(sel);
  }
  for (const id of [
    'susCadenceVal',
    'susFragVal',
    'susAdrVal',
    'susPressureList',
    'susPressureSummary',
    'susAssumptionsBody',
    'susMethodologyBody',
    'susAlertBanner',
    'susAlertText',
    'susLeoShare',
    'susInactiveDefunct',
    'susRocketBodies',
    'susDebrisRatio',
    'susOperational',
    'susAltChart',
    'susCountryChart',
    'susObservedNote',
    'susStatusText',
    'susSourceLabel',
    'susUpdatedLabel',
    'statusPill',
    'statusText',
    'susAltNote',
    'susStatusBars',
    'susError'
  ]) {
    const node = doc.createElement('div');
    node.id = id;
    body.append(node);
  }
  win.location = { pathname: '/sustainability-observatory', search: '', hash: '', href: 'http://localhost:3000/sustainability-observatory' };
  win.addEventListener = () => {};
  win.removeEventListener = () => {};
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
    const { aggregateInactiveDefunct } = await import(
      pathToFileURL(path.join(SITE, 'assets/js/sustainability-observatory.js')).href
    );
    await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(aggregateInactiveDefunct({ Inactive: 42 }), { count: 42, breakdown: ['Inactive'] });
    assert.deepEqual(aggregateInactiveDefunct({ Defunct: 18 }), { count: 18, breakdown: ['Defunct'] });
    assert.deepEqual(aggregateInactiveDefunct({ Inactive: 42, Defunct: 18 }), { count: 60, breakdown: ['Inactive', 'Defunct'] });
    assert.deepEqual(aggregateInactiveDefunct({ Active: 100 }), { count: null, breakdown: [] });
    assert.deepEqual(aggregateInactiveDefunct({ Inactive: NaN, Defunct: -3 }), { count: null, breakdown: [] });
    assert.deepEqual(aggregateInactiveDefunct({ Inactive: 0 }), { count: 0, breakdown: ['Inactive'] });
    assert.deepEqual(aggregateInactiveDefunct(null), { count: null, breakdown: [] });
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});

test('M2 & M3: companion defaults minimized on narrow screens without saved pref and preserves keyboard focus', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body, storage } = createMiniDom({ narrow: true });
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');
    storage.removeItem(LEARN_COMPANION_KEY);
    learnStore.setLearnMode(true);
    learnUi.cleanupExploreAndUnderstand();
    learnUi.initExploreAndUnderstand({ module: 'observatory', getLiveContext: () => ({}) });

    const bar = body.querySelector('#euGuidanceBar');
    assert.equal(bar.classList.contains('is-minimized'), true, 'Narrow screen with no saved pref should start minimized');

    // Expand and verify focus moves smoothly to control inside companion
    const expandBtn = bar.querySelector('#euCompanionExpandBtn');
    expandBtn.focus();
    expandBtn.click();
    assert.equal(bar.classList.contains('is-minimized'), false);
    assert.equal(doc.activeElement.id, 'euCompanionMinBtn', 'Focus must remain on toggle button after expand');

    // Clicking tab keeps focus on that tab after DOM rebuild
    const exploreTab = bar.querySelector('[data-eu-comp-tab="explore"]');
    exploreTab.focus();
    exploreTab.click();
    assert.equal(doc.activeElement.getAttribute('data-eu-comp-tab'), 'explore', 'Focus must stay on selected tab after rebuild');

    // Clicking L2 keeps focus on L2 after DOM rebuild
    const l2Btn = bar.querySelector('[data-eu-level="2"]');
    l2Btn.focus();
    l2Btn.click();
    assert.equal(doc.activeElement.getAttribute('data-eu-level'), '2', 'Focus must stay on selected level button after rebuild');

    // External focus must never be stolen on refresh
    const external = doc.createElement('button');
    external.id = 'externalControl';
    body.append(external);
    external.focus();
    learnUi.reportLearnInteraction('card-inspected', { section: 'known' });
    assert.equal(doc.activeElement.id, 'externalControl', 'Companion rebuild must not steal focus from outside controls');

    learnUi.cleanupExploreAndUnderstand();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('M4, M5, M6: reset wording, distinct L1/L2/L3 across events, and balanced knowledge check option lengths', () => {
  // M4
  const resetMoment = buildTeachingMoment({
    module: 'sustainability',
    event: 'sustainability-scenario-reset',
    detail: { pmdLabel: '5-year rule', avgDelta: -6.25 },
    level: 1
  });
  assert.equal(resetMoment.title, 'Scenario reset to default settings');
  assert.ok(!/default baseline/i.test(resetMoment.title));

  // M5: Every core event yields distinct L1, L2, and L3 text
  const events = [
    { module: 'visualiser', event: 'ai-unavailable' },
    { module: 'visualiser', event: 'ai-answer-received', detail: { terms: [{ title: 'TCA' }] } },
    { module: 'visualiser', event: 'inspect-3d', context: { selectedObject: { name: 'ISS' } } },
    { module: 'visualiser', event: 'time-mode-toggled', detail: { mode: 'utc' } },
    { module: 'visualiser', event: 'catalogue-unavailable' },
    { module: 'traffic', event: 'alt-mode-toggled', detail: { mode: 'leo' } },
    { module: 'traffic', event: 'constellation-filtered', detail: { label: 'Starlink' } },
    { module: 'traffic', event: 'chart-selected', detail: { chartTitle: 'Alt histogram' } },
    { module: 'trajectory', event: 'dir-changed', detail: { direction: 'normal' } },
    { module: 'trajectory', event: 'elements-applied' },
    { module: 'trajectory', event: 'comparison-changed', detail: { scenario: '5-yr' } },
    { module: 'observatory', event: 'card-inspected', detail: { section: 'known' } },
    { module: 'observatory', event: 'card-inspected', detail: { section: 'unknown' } },
    { module: 'observatory', event: 'card-inspected', detail: { section: 'socrates' } },
    { module: 'sustainability', event: 'sustainability-scenario-reset', detail: { pmdLabel: '5-year rule', avgDelta: -5 } },
    { module: 'sustainability', event: 'pmd-changed', detail: { pmdLabel: '5-year rule', avgDelta: -10 } },
    { module: 'sustainability', event: 'cadence-changed', detail: { valueLabel: 'High', avgDelta: 4 } },
    { module: 'sustainability', event: 'frag-sensitivity-changed', detail: { valueLabel: 'High', avgDelta: 8 } },
    { module: 'sustainability', event: 'adr-changed', detail: { valueLabel: 'High', avgDelta: -9 } },
    { module: 'sustainability', event: 'preset-selected', detail: { valueLabel: 'Strong', avgDelta: -12 } },
    { module: 'sustainability', event: 'chart-selected', detail: { chartTitle: 'Shells' } }
  ];
  for (const e of events) {
    const l1 = buildTeachingMoment({ ...e, level: 1 }).explain;
    const l2 = buildTeachingMoment({ ...e, level: 2 }).explain;
    const l3 = buildTeachingMoment({ ...e, level: 3 }).explain;
    assert.notEqual(l1, l2, `L1 and L2 must differ for ${e.module}:${e.event}`);
    assert.notEqual(l2, l3, `L2 and L3 must differ for ${e.module}:${e.event}`);
    assert.notEqual(l1, l3, `L1 and L3 must differ for ${e.module}:${e.event}`);
  }

  // M6: Correct option is NOT systematically the longest
  let correctIsLongest = 0;
  for (const chk of KNOWLEDGE_CHECKS) {
    const maxLen = Math.max(...chk.options.map((o) => o.label.length));
    const correct = chk.options.find((o) => o.isCorrect);
    if (correct.label.length === maxLen) correctIsLongest += 1;
  }
  assert.ok(correctIsLongest >= 3 && correctIsLongest <= 6, `Expected 3–6/14 checks with longest option correct, got ${correctIsLongest}/14`);
});

test('S1, S2, S3, S4: scientific accuracy fixes across physics copy, baseline score, jet speed ratio, and period rounding', () => {
  // S1: dir-changed discover text cites 2v sin(Δi/2) and speed/angle dependence
  const dirMoment = buildTeachingMoment({ module: 'trajectory', event: 'dir-changed', detail: { direction: 'normal' }, level: 2 });
  assert.ok(dirMoment.discover.text.includes('2v sin'), 'dir-changed must cite plane-change equation');
  assert.ok(!/same percentage of fuel/i.test(dirMoment.discover.text));

  // S2: trajectory-lab.js no longer hardcodes '38%'
  const trajJs = fs.readFileSync(path.join(SITE, 'assets/js/trajectory-lab.js'), 'utf8');
  assert.ok(!/'38%'/.test(trajJs), 'trajectory-lab.js must not hardcode 38% compliance score');
  const trajHtml = fs.readFileSync(path.join(SITE, 'trajectory-lab/index.html'), 'utf8');
  assert.ok(trajHtml.includes('25-Yr Legacy Baseline'), 'trajectory-lab/index.html must identify the 25-Yr Legacy Baseline');

  // S3: ca-computed discover text uses ~56× for ~900 km/h (0.25 km/s)
  const caMoment = buildTeachingMoment({
    module: 'traffic',
    event: 'ca-computed',
    context: { activePair: { nameA: 'A', nameB: 'B', minDistKm: 2.1, relSpeedKmS: 14.0 } },
    level: 1
  });
  assert.ok(caMoment.discover.text.includes('56×') && caMoment.discover.text.includes('900 km/h'));
  assert.ok(!caMoment.discover.text.includes('15×'));

  // S4: periodMin uses 1 decimal place in visualiser.js and deltaPeriodMin uses 1 decimal place in learn-content.js
  const visJs = fs.readFileSync(path.join(SITE, 'assets/js/visualiser.js'), 'utf8');
  assert.ok(visJs.includes('periodMin') && !/periodMin\.toFixed\(2\)/.test(visJs), 'visualiser.js must not format periodMin to 2 decimals');
  const manMoment = buildTeachingMoment({
    module: 'trajectory',
    event: 'maneuver-run',
    detail: { dvMs: 50, direction: 'prograde', deltaApKm: 100, deltaPeKm: 0, deltaIncDeg: 0, deltaPeriodMin: 1.84 },
    level: 1
  });
  assert.ok(manMoment.explain.includes('+1.8 min') && !manMoment.explain.includes('+1.84 min'));
});
