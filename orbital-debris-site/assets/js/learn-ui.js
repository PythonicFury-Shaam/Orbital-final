/* ORBITAL — Explore & Understand: Site-Wide Learning Mode, Universal Explain Drawer,
 * Contextual Guidance Strip & Interactive Guided Mission Companion.
 * Works completely independently of the AI Analyst (zero network/LLM calls).
 * Safe DOM creation only (no innerHTML with dynamic values).
 */
import {
  EXPLAIN_LEVELS,
  CONCEPT_CATEGORIES,
  getConcept,
  getAllConcepts,
  searchConcepts,
  getMission,
  getAllMissions,
  evaluateMissionProgress,
  buildContextualInsight
} from './learn-content.js';
import { learnStore } from './learn-state.js';

export const MODULE_TRIGGERS = Object.freeze({
  visualiser: [
    { selector: '#statusPill', conceptId: 'live-status', label: 'Explain status' },
    { selector: '#leftRail .vis-panel:nth-of-type(1) .vis-panel-head h2', conceptId: 'catalogue-object', label: 'Categories' },
    { selector: '#advFilterDetails .vis-details-summary > span:first-child', conceptId: 'orbital-elements', label: 'Filters' },
    { selector: '#orbitModeGroup', conceptId: 'orbit', label: 'Orbit vs dot', after: true },
    { selector: '#toggleShells', conceptId: 'leo', label: 'Regions', wrapLabel: true },
    { selector: '#rightRail .vis-panel-head h2', conceptId: 'artificial-satellite', label: 'Object info' },
    { selector: '#objAlt', conceptId: 'altitude', label: 'Altitude', dtSibling: true },
    { selector: '#objApsides', conceptId: 'eccentricity', label: 'Perigee/Apogee', dtSibling: true },
    { selector: '#objSma', conceptId: 'semi-major-axis', label: 'Semi-major axis', dtSibling: true },
    { selector: '#objEcc', conceptId: 'eccentricity', label: 'Eccentricity', dtSibling: true },
    { selector: '#objInc', conceptId: 'inclination', label: 'Inclination', dtSibling: true },
    { selector: '#objRaan', conceptId: 'raan', label: 'RAAN', dtSibling: true },
    { selector: '#objArgp', conceptId: 'arg-perigee', label: 'Arg. Perigee', dtSibling: true },
    { selector: '#objMa', conceptId: 'mean-anomaly', label: 'Mean Anomaly', dtSibling: true },
    { selector: '#objMeanMotion', conceptId: 'mean-motion', label: 'Mean Motion', dtSibling: true },
    { selector: '#objPeriod', conceptId: 'orbital-period', label: 'Period', dtSibling: true },
    { selector: '#objSource', conceptId: 'data-source', label: 'Source', dtSibling: true },
    { selector: '#objAge', conceptId: 'data-freshness', label: 'Element Age', dtSibling: true },
    { selector: '#objPropStatus', conceptId: 'sgp4', label: 'SGP4', dtSibling: true },
    { selector: '#catalogueSnapshot .ov-snap-cell:nth-child(1) .ov-snap-label', conceptId: 'catalogue-coverage', label: 'Tracked' },
    { selector: '#catalogueSnapshot .ov-snap-cell:nth-child(2) .ov-snap-label', conceptId: 'data-freshness', label: 'Median age' },
    { selector: '#catalogueSnapshot .ov-snap-cell:nth-child(4) .ov-snap-label', conceptId: 'data-source', label: 'Source' },
    { selector: '#aiAnalyst', conceptId: 'ai-capabilities', label: 'Explain AI Analyst', aiCard: true }
  ],
  traffic: [
    { selector: '#statusPill', conceptId: 'live-status', label: 'Explain status' },
    { selector: '.ta-metrics-card .cr-card-title', conceptId: 'orbital-congestion', label: 'Key metrics' },
    { selector: '#kpiTotal', conceptId: 'catalogue-coverage', label: 'Total', afterInline: true },
    { selector: '#kpiActive', conceptId: 'artificial-satellite', label: 'Operational', afterInline: true },
    { selector: '#kpiDebrisPct', conceptId: 'space-debris', label: 'Debris share', afterInline: true },
    { selector: '#kpiClose', conceptId: 'conjunction', label: 'Upcoming alerts', afterInline: true },
    { selector: '.ta-hist-card .cr-card-title', conceptId: 'altitude', label: 'Altitude chart' },
    { selector: '.ta-donut-card .cr-card-title', conceptId: 'artificial-satellite', label: 'Constellations' },
    { selector: '.ta-socrates-card .cr-card-title', conceptId: 'socrates-feed', label: 'SOCRATES' },
    { selector: '.ta-ca-card .cr-card-title', conceptId: 'geometric-screening', label: 'Screening' },
    { selector: '#caMinDist', conceptId: 'miss-distance', label: 'Miss dist.', afterInline: true },
    { selector: '#caRelSpeed', conceptId: 'relative-velocity', label: 'Rel. speed', afterInline: true },
    { selector: '#caTca', conceptId: 'tca', label: 'TCA', afterInline: true },
    { selector: '#sepCard .cr-card-title', conceptId: 'close-approach', label: 'Separation' },
    { selector: '.ta-secondary-grid .ta-chart-card:nth-child(1) .cr-card-title', conceptId: 'inclination', label: 'Inclination' },
    { selector: '.ta-secondary-grid .ta-chart-card:nth-child(2) .cr-card-title', conceptId: 'space-debris', label: 'Debris by country' },
    { selector: '#aiAnalyst', conceptId: 'ai-capabilities', label: 'Explain AI Analyst', aiCard: true }
  ],
  trajectory: [
    { selector: '.lab-heading-block h1', conceptId: 'synthetic-scenario', label: 'About this lab' },
    { selector: '#dvRange', conceptId: 'delta-v', label: 'Δv', labelFor: 'dvRange' },
    { selector: '#dvDir', conceptId: 'prograde-burn', label: 'Direction', labelFor: 'dvDir' },
    { selector: '#elAlt', conceptId: 'altitude', label: 'Altitude', labelFor: 'elAlt' },
    { selector: '#elInc', conceptId: 'inclination', label: 'Inclination', labelFor: 'elInc' },
    { selector: '#elRaan', conceptId: 'raan', label: 'RAAN', labelFor: 'elRaan' },
    { selector: '#elEcc', conceptId: 'eccentricity', label: 'Eccentricity', labelFor: 'elEcc' },
    { selector: '#fragCount', conceptId: 'fragmentation-cloud', label: 'Fragmentation', labelFor: 'fragCount' },
    { selector: '#compScenario', conceptId: 'debris-mitigation', label: 'Mitigation', labelFor: 'compScenario' },
    { selector: '.lab-delta-card .cr-card-title', conceptId: 'velocity-changes-orbit', label: 'Deltas' },
    { selector: '.lab-scene-metrics', conceptId: 'orbital-maneuver', label: 'Outputs', appendTo: false, metricFirst: true },
    { selector: '#aiAnalyst', conceptId: 'ai-capabilities', label: 'Explain AI Analyst', aiCard: true }
  ],
  observatory: [
    { selector: '#statusPill', conceptId: 'live-status', label: 'Explain status' },
    { selector: '.obs-hero .obs-title', conceptId: 'observed-vs-estimated-vs-unknown', label: 'About Observatory' },
    { selector: '#doSource', conceptId: 'data-source', label: 'Source', parentLabel: true },
    { selector: '#doRaw', conceptId: 'catalogue-coverage', label: 'Raw', parentLabel: true },
    { selector: '#doUsable', conceptId: 'catalogue-object', label: 'Usable', parentLabel: true },
    { selector: '#doFetched', conceptId: 'data-freshness-obs', label: 'Retrieved', parentLabel: true },
    { selector: '#doSourceUpdated', conceptId: 'data-freshness-obs', label: 'Updated', parentLabel: true },
    { selector: '#doFreshness', conceptId: 'live-status', label: 'Freshness', parentLabel: true },
    { selector: '.pillar-known h2', conceptId: 'observed-data', label: 'Known' },
    { selector: '.pillar-estimated h2', conceptId: 'derived-data', label: 'Estimated' },
    { selector: '.pillar-unknown h2', conceptId: 'missing-value', label: 'Unknown' },
    { selector: '#accountingFunnel', conceptId: 'catalogue-coverage', label: 'Accounting', cardTitle: true },
    { selector: '#sourceBars', conceptId: 'data-source', label: 'Composition', cardTitle: true },
    { selector: '#socratesQualityGrid', conceptId: 'socrates-feed', label: 'SOCRATES audit', cardTitle: true },
    { selector: '#aiAnalyst', conceptId: 'ai-capabilities', label: 'Explain AI Analyst', aiCard: true }
  ],
  sustainability: [
    { selector: '#statusPill', conceptId: 'live-status', label: 'Explain status' },
    { selector: '.obs-hero .obs-title', conceptId: 'orbital-congestion', label: 'About Sustainability' },
    { selector: '#susLeoShare', conceptId: 'leo', label: 'LEO share', parentLabel: true },
    { selector: '#susInactiveDefunct', conceptId: 'artificial-satellite', label: 'Inactive/Defunct', parentLabel: true },
    { selector: '#susRocketBodies', conceptId: 'space-debris', label: 'Rocket bodies', parentLabel: true },
    { selector: '#susDebrisRatio', conceptId: 'sustainability-limitations', label: 'Ratio', parentLabel: true },
    { selector: '#susAltChart', conceptId: 'orbital-congestion', label: 'Shells', cardTitle: true },
    { selector: '#susCountryChart', conceptId: 'space-debris', label: 'Attribution', cardTitle: true },
    { selector: '.sus-pillars', conceptId: 'kessler-syndrome', label: 'Pillars', cardTitle: true },
    { selector: '.sus-scenario-card .cr-card-title', conceptId: 'sustainability-limitations', label: 'Model limits' },
    { selector: '#susPmdRule', conceptId: 'post-mission-disposal', label: 'PMD', fieldLabel: true },
    { selector: '#susAdr', conceptId: 'active-debris-removal', label: 'ADR', fieldLabel: true },
    { selector: '#aiAnalyst', conceptId: 'ai-capabilities', label: 'Explain AI Analyst', aiCard: true }
  ]
});

export function getRegisteredTriggerSelectors(moduleName) {
  return (MODULE_TRIGGERS[moduleName] || []).map((t) => ({ ...t }));
}

const EVIDENCE_CLASS_MAP = {
  Observed: 'eu-ev-observed',
  Derived: 'eu-ev-derived',
  Synthetic: 'eu-ev-synthetic',
  Illustrative: 'eu-ev-illustrative',
  'Established Science': 'eu-ev-science',
  'System Limit': 'eu-ev-limit'
};

let initialized = false;
let currentModule = 'visualiser';
let liveContextGetter = () => ({});
let drawerEl = null;
let drawerBodyEl = null;
let drawerTitleEl = null;
let drawerTab = 'explain'; // 'explain' | 'missions' | 'glossary'
let activeConceptId = 'orbit';
let glossaryQuery = '';
let glossaryCategory = 'all';
let lastOpener = null;
let guidanceBarEl = null;
let missionCardEl = null;
let modeToggleBtn = null;
let highlightedTarget = null;
let pendingAiTriggerObserver = null;

function mk(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'hidden') node.hidden = Boolean(v);
    else if (k === 'disabled') node.disabled = Boolean(v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function makeExplainBtn(conceptId, ariaLabel, compact = true) {
  const concept = getConcept(conceptId);
  const title = concept ? `Explain: ${concept.title}` : 'Explain this';
  const btn = mk('button', {
    type: 'button',
    className: compact ? 'eu-explain-btn eu-explain-compact' : 'eu-explain-btn',
    'data-eu-concept': conceptId,
    'aria-label': ariaLabel || title,
    title
  }, compact ? '?' : 'Explain');
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openExplainDrawer(conceptId, { opener: btn });
  });
  return btn;
}

function applyRootModeAttribute(learnEnabled) {
  if (typeof document === 'undefined') return;
  const mode = learnEnabled ? 'learn' : 'explore';
  if (typeof document.documentElement?.setAttribute === 'function') {
    document.documentElement.setAttribute('data-learn-mode', mode);
  }
  if (typeof document.body?.setAttribute === 'function') {
    document.body.setAttribute('data-learn-mode', mode);
  }
}

function clearMissionHighlight() {
  if (highlightedTarget) {
    highlightedTarget.classList.remove('eu-mission-target');
    highlightedTarget = null;
  }
}

function highlightSelector(selector) {
  clearMissionHighlight();
  if (!selector || typeof document === 'undefined') return;
  const node = document.querySelector(selector);
  if (!node) return;
  highlightedTarget = node;
  node.classList.add('eu-mission-target');
  try {
    node.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  } catch {}
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatLiveSnapshotForConcept(conceptId) {
  let ctx = {};
  try { ctx = liveContextGetter() || {}; } catch { ctx = {}; }
  const rows = [];
  if (currentModule === 'visualiser' && ctx.selectedObject) {
    const o = ctx.selectedObject;
    if (['altitude', 'semi-major-axis'].includes(conceptId) && o.altKm !== null && o.altKm !== undefined) {
      rows.push(['Selected object', o.name || 'Unavailable']);
      rows.push(['Current altitude', Number.isFinite(Number(o.altKm)) ? `${Number(o.altKm).toLocaleString()} km` : 'Unavailable']);
      if (o.perigeeKm !== undefined && o.apogeeKm !== undefined && Number.isFinite(Number(o.perigeeKm)) && Number.isFinite(Number(o.apogeeKm))) {
        rows.push(['Perigee / Apogee', `${Math.round(o.perigeeKm).toLocaleString()} / ${Math.round(o.apogeeKm).toLocaleString()} km`]);
      }
    } else if (conceptId === 'inclination' && o.incDeg !== undefined) {
      rows.push(['Selected object', o.name || 'Unavailable']);
      rows.push(['Inclination', Number.isFinite(Number(o.incDeg)) ? `${Number(o.incDeg).toFixed(2)}°` : 'Unavailable']);
    } else if (conceptId === 'eccentricity' && o.ecc !== undefined) {
      rows.push(['Selected object', o.name || 'Unavailable']);
      rows.push(['Eccentricity', Number.isFinite(Number(o.ecc)) ? Number(o.ecc).toFixed(5) : 'Unavailable']);
    } else if (conceptId === 'orbital-period' && o.periodMin !== undefined) {
      rows.push(['Selected object', o.name || 'Unavailable']);
      rows.push(['Orbital period', Number.isFinite(Number(o.periodMin)) ? `${Number(o.periodMin).toFixed(1)} min` : 'Unavailable']);
    } else if (['artificial-satellite', 'catalogue-object', 'sgp4', 'data-freshness'].includes(conceptId)) {
      rows.push(['Selected object', `${o.name || 'Unavailable'}${o.id ? ` (${o.id})` : ''}`]);
      rows.push(['Type / Status', `${o.objectType || 'Unavailable'} · ${o.status || 'Unknown'}`]);
      if (o.elementAge) rows.push(['Element age', String(o.elementAge)]);
    }
  } else if (currentModule === 'traffic' && ctx.activePair && ['close-approach', 'miss-distance', 'relative-velocity', 'tca', 'geometric-screening', 'screening-vs-pc'].includes(conceptId)) {
    rows.push(['Selected pair', `${ctx.activePair.nameA || 'Object A'} ↔ ${ctx.activePair.nameB || 'Object B'}`]);
    rows.push(['Min distance', Number.isFinite(Number(ctx.activePair.minDistKm)) ? `${Number(ctx.activePair.minDistKm).toFixed(2)} km` : 'Not computed yet']);
    rows.push(['Relative speed', Number.isFinite(Number(ctx.activePair.relSpeedKmS)) ? `${Number(ctx.activePair.relSpeedKmS).toFixed(2)} km/s` : 'Unavailable']);
  } else if (currentModule === 'trajectory' && ['delta-v', 'prograde-burn', 'retrograde-burn', 'normal-antinormal', 'orbital-maneuver', 'velocity-changes-orbit'].includes(conceptId)) {
    rows.push(['Active Δv', Number.isFinite(Number(ctx.dvMs)) ? `${Number(ctx.dvMs)} m/s` : 'Unavailable']);
    rows.push(['Burn direction', ctx.directionLabel || ctx.direction || 'Unavailable']);
    rows.push(['Environment', 'Synthetic idealised two-body model']);
  } else if (currentModule === 'observatory' && ['live-status', 'data-freshness-obs', 'data-source', 'catalogue-coverage', 'observed-vs-estimated-vs-unknown'].includes(conceptId)) {
    rows.push(['Active provider', ctx.source || 'Unavailable']);
    rows.push(['Freshness state', ctx.freshnessState || 'UNKNOWN']);
    rows.push(['Usable elements', Number.isFinite(Number(ctx.usable)) ? Number(ctx.usable).toLocaleString() : 'Unavailable']);
  } else if (currentModule === 'sustainability' && ['debris-mitigation', 'post-mission-disposal', 'active-debris-removal', 'sustainability-limitations'].includes(conceptId)) {
    rows.push(['Selected PMD rule', ctx.pmdLabel || 'Unavailable']);
    rows.push(['Model basis', 'Illustrative qualitative pressure index (not a forecast)']);
  }
  return rows;
}

// ---------- Topbar Toggle Injection ----------
function mountTopbarToggle() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function' || typeof document.createElement !== 'function') return;
  const wrap = document.querySelector('.cr-status-wrap');
  if (!wrap || wrap.querySelector?.('#euLearnToggleBtn')) return;

  modeToggleBtn = mk('button', {
    type: 'button',
    id: 'euLearnToggleBtn',
    className: 'eu-mode-toggle',
    'aria-pressed': String(learnStore.isLearnMode()),
    title: 'Toggle Learn as you explore mode (Alt+L)'
  });
  const dot = mk('span', { className: 'eu-mode-dot', 'aria-hidden': 'true' });
  const textFull = mk('span', { className: 'eu-mode-label-full' }, 'Learn as you explore');
  const textShort = mk('span', { className: 'eu-mode-label-short' }, 'Learn');
  modeToggleBtn.append(dot, textFull, textShort);
  modeToggleBtn.addEventListener('click', () => {
    learnStore.toggleLearnMode();
  });

  const homeLink = wrap.querySelector('.cr-home-link');
  if (homeLink) wrap.insertBefore(modeToggleBtn, homeLink);
  else wrap.insertBefore(modeToggleBtn, wrap.firstChild);
}

// ---------- Contextual Guidance Strip ----------
function mountGuidanceStrip() {
  if (guidanceBarEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  guidanceBarEl = mk('aside', {
    id: 'euGuidanceBar',
    className: 'eu-guidance-bar',
    role: 'region',
    'aria-label': 'Explore and Understand contextual learning guide',
    hidden: !learnStore.isLearnMode()
  });
  if (currentModule === 'visualiser') {
    guidanceBarEl.classList.add('eu-guidance-visualiser');
  }
  document.body.append(guidanceBarEl);
  renderGuidanceStrip();
}

function renderGuidanceStrip() {
  if (!guidanceBarEl) return;
  const enabled = learnStore.isLearnMode();
  guidanceBarEl.hidden = !enabled;
  if (!enabled) return;

  let ctxData = {};
  try { ctxData = liveContextGetter() || {}; } catch { ctxData = {}; }
  const insight = buildContextualInsight({ module: currentModule, data: ctxData });
  const snap = learnStore.snapshot();
  const completedCount = snap.mission.completedMissions.length;

  guidanceBarEl.replaceChildren();

  const inner = mk('div', { className: 'eu-guidance-inner' });
  const copy = mk('div', { className: 'eu-guidance-copy' });
  const headRow = mk('div', { className: 'eu-guidance-head' });
  headRow.append(
    mk('span', { className: 'eu-kicker' }, 'LEARN MODE'),
    mk('strong', { className: 'eu-guidance-title' }, insight.heading)
  );
  copy.append(headRow, mk('p', { className: 'eu-guidance-text' }, insight.summary));

  const chips = mk('div', { className: 'eu-guidance-chips' });
  for (const cid of insight.suggestedConcepts.slice(0, 4)) {
    const concept = getConcept(cid);
    if (!concept) continue;
    const chip = mk('button', {
      type: 'button',
      className: 'eu-chip-btn'
    }, concept.title);
    chip.addEventListener('click', () => openExplainDrawer(cid, { opener: chip }));
    chips.append(chip);
  }
  copy.append(chips);

  const actions = mk('div', { className: 'eu-guidance-actions' });
  const missionsBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm cr-btn-primary eu-btn-nowrap',
    id: 'euOpenMissionsBtn'
  }, `Missions (${completedCount}/${getAllMissions().length})`);
  missionsBtn.addEventListener('click', () => openMissionsDrawer({ opener: missionsBtn }));

  const glossaryBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-btn-nowrap',
    id: 'euOpenGlossaryBtn'
  }, 'Glossary');
  glossaryBtn.addEventListener('click', () => openGlossaryDrawer({ opener: glossaryBtn }));

  const exitBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-btn-nowrap',
    id: 'euExitLearnBtn',
    title: 'Return to clean technical Explore mode (keeps your current state)'
  }, 'Explore');
  exitBtn.addEventListener('click', () => learnStore.setLearnMode(false));

  actions.append(missionsBtn, glossaryBtn, exitBtn);
  inner.append(copy, actions);
  guidanceBarEl.append(inner);
}

// ---------- Universal Explain Triggers ----------
function attachAiTriggerWhenReady() {
  const aiEl = document.getElementById('aiAnalyst');
  if (!aiEl) return;
  const attach = () => {
    const heading = aiEl.querySelector('.card-heading');
    if (heading && !heading.querySelector('[data-eu-concept="ai-capabilities"]')) {
      const btn = makeExplainBtn('ai-capabilities', 'Explain how the AI Analyst works', false);
      heading.append(btn);
    }
  };
  attach();
  if (typeof MutationObserver === 'function' && !pendingAiTriggerObserver) {
    pendingAiTriggerObserver = new MutationObserver(() => attach());
    pendingAiTriggerObserver.observe(aiEl, { childList: true, subtree: true });
  }
}

function attachModuleExplainTriggers() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function' || typeof document.createElement !== 'function') return;
  const list = MODULE_TRIGGERS[currentModule] || [];
  for (const cfg of list) {
    if (cfg.aiCard) {
      attachAiTriggerWhenReady();
      continue;
    }
    const target = document.querySelector(cfg.selector);
    if (!target) continue;
    const markerAttr = `data-eu-bound-${cfg.conceptId}`;
    if (target.hasAttribute(markerAttr)) continue;

    if (cfg.dtSibling) {
      const dt = target.closest('div')?.querySelector('dt');
      if (dt && !dt.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        dt.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.afterInline) {
      const container = target.parentElement;
      const span = container?.querySelector('span');
      if (span && !span.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        span.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.labelFor) {
      const lbl = document.querySelector(`label[for="${cfg.labelFor}"]`);
      if (lbl && !lbl.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        lbl.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.fieldLabel) {
      const wrap = target.closest('label.vis-field');
      const lbl = wrap?.querySelector('.vis-slider-head > span') || wrap?.querySelector(':scope > span');
      if (lbl && !lbl.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        lbl.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.wrapLabel) {
      const lbl = target.closest('label')?.querySelector('.vis-toggle-name');
      if (lbl && !lbl.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        lbl.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.parentLabel) {
      const lbl = target.closest('.ov-snap-cell')?.querySelector('.ov-snap-label');
      if (lbl && !lbl.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        lbl.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.cardTitle) {
      const title = target.closest('.cr-card')?.querySelector('.cr-card-title');
      if (title && !title.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        title.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.metricFirst) {
      const span = target.querySelector('.lab-scene-metric span');
      if (span && !span.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        span.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (cfg.after) {
      const lbl = target.parentElement?.querySelector(':scope > span');
      if (lbl && !lbl.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        lbl.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
        target.setAttribute(markerAttr, '1');
      }
    } else if (target.id === 'statusPill') {
      if (!target.parentElement?.querySelector(`[data-eu-concept="${cfg.conceptId}"]`)) {
        const btn = makeExplainBtn(cfg.conceptId, 'Explain catalogue freshness status');
        btn.classList.add('eu-topbar-explain');
        target.insertAdjacentElement('afterend', btn);
        target.setAttribute(markerAttr, '1');
      }
    } else {
      target.append(document.createTextNode(' '), makeExplainBtn(cfg.conceptId, `Explain ${cfg.label}`));
      target.setAttribute(markerAttr, '1');
    }
  }
}

// ---------- Accessible Explanation / Missions / Glossary Drawer ----------
function ensureDrawer() {
  if (drawerEl) return drawerEl;
  drawerEl = mk('dialog', {
    id: 'euDrawerDialog',
    className: 'eu-drawer',
    'aria-labelledby': 'euDrawerTitle'
  });

  const shell = mk('div', { className: 'eu-drawer-shell' });
  const head = mk('div', { className: 'eu-drawer-head' });
  const titleWrap = mk('div', { className: 'eu-drawer-title-wrap' });
  titleWrap.append(mk('span', { className: 'eu-kicker' }, 'EXPLORE & UNDERSTAND'));
  drawerTitleEl = mk('h2', { id: 'euDrawerTitle', className: 'eu-drawer-title' }, 'Concept Guide');
  titleWrap.append(drawerTitleEl);

  const closeBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm',
    id: 'euDrawerCloseBtn',
    'aria-label': 'Close Explore and Understand panel'
  }, 'Close');
  closeBtn.addEventListener('click', closeDrawer);
  head.append(titleWrap, closeBtn);

  const tabBar = mk('div', { className: 'eu-tabs', role: 'tablist', 'aria-label': 'Learning sections' });
  for (const t of [
    { key: 'explain', label: 'Explain' },
    { key: 'missions', label: 'Missions' },
    { key: 'glossary', label: 'Glossary' }
  ]) {
    const b = mk('button', {
      type: 'button',
      role: 'tab',
      className: 'eu-tab-btn',
      'data-eu-tab': t.key,
      'aria-selected': String(drawerTab === t.key)
    }, t.label);
    b.addEventListener('click', () => {
      drawerTab = t.key;
      renderDrawer();
    });
    tabBar.append(b);
  }

  drawerBodyEl = mk('div', { className: 'eu-drawer-body' });

  const foot = mk('div', { className: 'eu-drawer-foot' });
  foot.append(mk('span', { className: 'eu-drawer-offline-note' }, 'Curated scientific guide — works offline without the AI Analyst.'));
  shell.append(head, tabBar, drawerBodyEl, foot);
  drawerEl.append(shell);

  drawerEl.addEventListener('close', () => {
    if (lastOpener && typeof lastOpener.focus === 'function') {
      try { lastOpener.focus(); } catch {}
    }
    lastOpener = null;
  });

  // Backdrop click closes dialog safely
  drawerEl.addEventListener('click', (e) => {
    if (e.target === drawerEl) closeDrawer();
  });

  document.body.append(drawerEl);
  return drawerEl;
}

function showDrawerDialog(opener) {
  const dlg = ensureDrawer();
  if (opener) lastOpener = opener;
  renderDrawer();
  if (typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  } else {
    dlg.setAttribute('open', '');
  }
}

function closeDrawer() {
  if (!drawerEl) return;
  if (typeof drawerEl.close === 'function' && drawerEl.open) drawerEl.close();
  else drawerEl.removeAttribute('open');
}

function renderExplainView() {
  const concept = getConcept(activeConceptId) || getConcept('orbit');
  drawerTitleEl.textContent = concept.title;
  const currentLevel = learnStore.getExplainLevel();
  const levelObj = EXPLAIN_LEVELS.find((l) => l.level === currentLevel) || EXPLAIN_LEVELS[0];

  const topMeta = mk('div', { className: 'eu-meta-row' });
  const cat = CONCEPT_CATEGORIES.find((c) => c.id === concept.category);
  if (cat) topMeta.append(mk('span', { className: 'eu-cat-tag' }, cat.label));
  topMeta.append(mk('span', {
    className: `eu-ev-tag ${EVIDENCE_CLASS_MAP[concept.evidenceTag] || 'eu-ev-science'}`
  }, concept.evidenceTag));
  drawerBodyEl.append(topMeta);

  // 1. What am I looking at?
  const secWhat = mk('section', { className: 'eu-section' });
  secWhat.append(
    mk('h3', { className: 'eu-sec-title' }, 'What am I looking at?'),
    mk('p', { className: 'eu-lead-text' }, concept.what)
  );
  drawerBodyEl.append(secWhat);

  // Live contextual snapshot (only real available values; never fabricated)
  const liveRows = formatLiveSnapshotForConcept(concept.id);
  if (liveRows.length) {
    const liveBox = mk('section', { className: 'eu-live-box', 'aria-label': 'Current values on this page' });
    liveBox.append(mk('span', { className: 'eu-kicker' }, 'LIVE ON YOUR SCREEN'));
    const dl = mk('dl', { className: 'eu-live-dl' });
    for (const [k, v] of liveRows) {
      const row = mk('div');
      row.append(mk('dt', {}, k), mk('dd', {}, v));
      dl.append(row);
    }
    liveBox.append(dl);
    drawerBodyEl.append(liveBox);
  }

  // Progressive 3-level switcher
  const levelBar = mk('div', { className: 'eu-level-bar', role: 'tablist', 'aria-label': 'Explanation depth level' });
  for (const lv of EXPLAIN_LEVELS) {
    const btn = mk('button', {
      type: 'button',
      role: 'tab',
      className: lv.level === currentLevel ? 'eu-level-btn active' : 'eu-level-btn',
      'aria-selected': String(lv.level === currentLevel),
      title: lv.description
    }, `L${lv.level} · ${lv.label}`);
    btn.addEventListener('click', () => {
      learnStore.setExplainLevel(lv.level);
      renderDrawer();
    });
    levelBar.append(btn);
  }
  drawerBodyEl.append(levelBar);

  // 2. Meaning at chosen level
  const secMeaning = mk('section', { className: 'eu-section eu-level-panel', role: 'tabpanel' });
  secMeaning.append(
    mk('h3', { className: 'eu-sec-title' }, levelObj.level === 1 ? 'In simple language' : (levelObj.level === 2 ? 'Understanding the idea' : 'Technical definition & assumptions')),
    mk('p', { className: 'eu-body-text' }, concept.levels[levelObj.key])
  );
  drawerBodyEl.append(secMeaning);

  // 3. Why it matters
  const secWhy = mk('section', { className: 'eu-section' });
  secWhy.append(
    mk('h3', { className: 'eu-sec-title' }, 'Why it matters'),
    mk('p', { className: 'eu-body-text' }, concept.whyItMatters)
  );
  drawerBodyEl.append(secWhy);

  // 4. How is this information obtained?
  const secSrc = mk('section', { className: 'eu-section' });
  secSrc.append(
    mk('h3', { className: 'eu-sec-title' }, 'How this information is obtained'),
    mk('p', { className: 'eu-body-text eu-muted-text' }, concept.source)
  );
  drawerBodyEl.append(secSrc);

  // 5. Limitations
  const secLim = mk('section', { className: 'eu-section eu-lim-box' });
  secLim.append(
    mk('h3', { className: 'eu-sec-title' }, 'Limitations'),
    mk('p', { className: 'eu-body-text' }, concept.limitations)
  );
  drawerBodyEl.append(secLim);

  // 6. What should I look at next?
  const secNext = mk('section', { className: 'eu-section' });
  secNext.append(mk('h3', { className: 'eu-sec-title' }, 'What to look at next'));
  if (Array.isArray(concept.related) && concept.related.length) {
    const relWrap = mk('div', { className: 'eu-rel-chips' });
    for (const rid of concept.related) {
      const rel = getConcept(rid);
      if (!rel) continue;
      const chip = mk('button', { type: 'button', className: 'eu-chip-btn' }, rel.title);
      chip.addEventListener('click', () => {
        activeConceptId = rid;
        renderDrawer();
      });
      relWrap.append(chip);
    }
    secNext.append(relWrap);
  }
  if (concept.nextModule?.href) {
    const link = mk('a', { href: concept.nextModule.href, className: 'cr-btn cr-btn-sm cr-btn-primary eu-next-link' }, `${concept.nextModule.label} →`);
    secNext.append(link);
  }
  drawerBodyEl.append(secNext);
}

function renderMissionsView() {
  drawerTitleEl.textContent = 'Guided Explorations';
  drawerBodyEl.append(mk('p', { className: 'eu-body-text eu-muted-text' },
    'Interactive step-by-step missions using the real ORBITAL modules. Start, pause, resume, or exit anytime without losing your place.'
  ));
  const snap = learnStore.snapshot();
  const list = mk('div', { className: 'eu-mission-list' });
  for (const m of getAllMissions()) {
    const doneIds = snap.mission.completedStepsByMission[m.id] || [];
    const prog = evaluateMissionProgress(m.id, doneIds);
    const isActive = snap.mission.activeMissionId === m.id;
    const card = mk('article', { className: isActive ? 'eu-mission-item is-active' : 'eu-mission-item' });

    const top = mk('div', { className: 'eu-mission-item-top' });
    top.append(
      mk('span', { className: 'eu-kicker' }, `${m.code} · ~${m.estimatedMinutes} min`),
      mk('span', { className: prog.isComplete ? 'eu-ev-tag eu-ev-observed' : 'eu-cat-tag' },
        prog.isComplete ? 'Completed' : `${prog.done}/${prog.total} steps`
      )
    );
    card.append(
      top,
      mk('h3', { className: 'eu-mission-item-title' }, m.title),
      mk('p', { className: 'eu-body-text' }, m.objective)
    );

    const track = mk('div', { className: 'eu-prog-track', role: 'progressbar', 'aria-valuenow': String(prog.pct), 'aria-valuemin': '0', 'aria-valuemax': '100' });
    const fill = mk('i', { className: 'eu-prog-fill' });
    fill.style.width = `${prog.pct}%`;
    track.append(fill);
    card.append(track);

    const btnRow = mk('div', { className: 'eu-mission-item-actions' });
    const startBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm cr-btn-primary'
    }, isActive ? 'Resume here' : (prog.isComplete ? 'Replay mission' : (prog.done > 0 ? 'Resume mission' : 'Start mission')));
    startBtn.addEventListener('click', () => {
      if (prog.isComplete) learnStore.resetMission(m.id);
      const startIdx = isActive ? snap.mission.stepIndex : (prog.isComplete ? 0 : Math.min(m.steps.length - 1, prog.done));
      learnStore.setLearnMode(true);
      learnStore.startMission(m.id, startIdx);
      closeDrawer();
      const targetStep = m.steps[startIdx];
      if (targetStep && targetStep.module !== currentModule) {
        const dest = targetStep.optionalNavHref || m.startHref;
        if (dest) window.location.href = dest;
      }
    });
    btnRow.append(startBtn);

    if (m.module !== currentModule) {
      btnRow.append(mk('a', { href: m.startHref, className: 'cr-btn cr-btn-sm' }, 'Open module →'));
    }
    if (prog.done > 0 || prog.isComplete) {
      const resetBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, 'Reset');
      resetBtn.addEventListener('click', () => {
        learnStore.resetMission(m.id);
        renderDrawer();
      });
      btnRow.append(resetBtn);
    }
    card.append(btnRow);
    list.append(card);
  }
  drawerBodyEl.append(list);
}

function renderGlossaryView() {
  drawerTitleEl.textContent = `Scientific Glossary (${getAllConcepts().length} concepts)`;
  const search = mk('input', {
    type: 'search',
    id: 'euGlossarySearch',
    className: 'cr-input eu-glossary-search',
    placeholder: 'Search orbit, TLE, Kessler, Δv, LIVE…',
    'aria-label': 'Search orbital science glossary',
    value: glossaryQuery
  });
  const catRow = mk('div', { className: 'eu-rel-chips eu-cat-filter-row' });
  const listWrap = mk('div', { className: 'eu-glossary-list' });

  const paintList = () => {
    listWrap.replaceChildren();
    let items = searchConcepts(glossaryQuery);
    if (glossaryCategory !== 'all') items = items.filter((i) => i.category === glossaryCategory);
    if (!items.length) {
      listWrap.append(mk('p', { className: 'eu-muted-text' }, 'No matching concepts found. Try a broader term.'));
      return;
    }
    for (const item of items) {
      const btn = mk('button', { type: 'button', className: 'eu-glossary-row' });
      const top = mk('div', { className: 'eu-glossary-row-top' });
      top.append(
        mk('strong', {}, item.title),
        mk('span', { className: `eu-ev-tag ${EVIDENCE_CLASS_MAP[item.evidenceTag] || 'eu-ev-science'}` }, item.evidenceTag)
      );
      btn.append(top, mk('span', { className: 'eu-glossary-row-sub' }, item.what));
      btn.addEventListener('click', () => {
        activeConceptId = item.id;
        drawerTab = 'explain';
        renderDrawer();
      });
      listWrap.append(btn);
    }
  };

  for (const cat of [{ id: 'all', short: 'All' }, ...CONCEPT_CATEGORIES]) {
    const b = mk('button', {
      type: 'button',
      className: glossaryCategory === cat.id ? 'eu-chip-btn active' : 'eu-chip-btn'
    }, cat.short);
    b.addEventListener('click', () => {
      glossaryCategory = cat.id;
      catRow.querySelectorAll('button').forEach((el) => el.classList.remove('active'));
      b.classList.add('active');
      paintList();
    });
    catRow.append(b);
  }

  search.addEventListener('input', (e) => {
    glossaryQuery = e.target.value;
    paintList();
  });

  drawerBodyEl.append(search, catRow, listWrap);
  paintList();
}

function renderDrawer() {
  if (!drawerEl || !drawerBodyEl) return;
  drawerEl.querySelectorAll('.eu-tab-btn').forEach((b) => {
    const active = b.getAttribute('data-eu-tab') === drawerTab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  drawerBodyEl.replaceChildren();
  if (drawerTab === 'missions') renderMissionsView();
  else if (drawerTab === 'glossary') renderGlossaryView();
  else renderExplainView();
}

// ---------- Interactive Guided Mission Companion ----------
function mountMissionCard() {
  if (missionCardEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  missionCardEl = mk('section', {
    id: 'euMissionCard',
    className: 'eu-mission-card',
    role: 'region',
    'aria-label': 'Guided mission companion',
    hidden: true
  });
  document.body.append(missionCardEl);
  renderMissionCard();
}

function renderMissionCard() {
  if (!missionCardEl) return;
  const snap = learnStore.snapshot();
  const missionId = snap.mission.activeMissionId;
  const mission = missionId ? getMission(missionId) : null;
  if (!mission) {
    missionCardEl.hidden = true;
    clearMissionHighlight();
    return;
  }

  missionCardEl.hidden = false;
  missionCardEl.replaceChildren();

  const doneIds = snap.mission.completedStepsByMission[mission.id] || [];
  const prog = evaluateMissionProgress(mission.id, doneIds);

  if (snap.mission.minimized) {
    clearMissionHighlight();
    const mini = mk('div', { className: 'eu-mission-mini' });
    mini.append(mk('span', { className: 'eu-kicker' }, `${mission.code} · ${prog.done}/${prog.total}`));
    const expBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm cr-btn-primary' }, 'Expand');
    expBtn.addEventListener('click', () => learnStore.setMissionMinimized(false));
    const exitBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, 'Exit');
    exitBtn.addEventListener('click', () => learnStore.exitMission());
    mini.append(expBtn, exitBtn);
    missionCardEl.append(mini);
    return;
  }

  // Mission complete view
  if (prog.isComplete) {
    clearMissionHighlight();
    const head = mk('div', { className: 'eu-mc-head' });
    head.append(
      mk('span', { className: 'eu-ev-tag eu-ev-observed' }, `${mission.code} COMPLETE`),
      mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionExitBtn' }, 'Close')
    );
    head.querySelector('#euMissionExitBtn').addEventListener('click', () => learnStore.exitMission());
    const actions = mk('div', { className: 'eu-mc-actions' });
    if (mission.techLink?.href) {
      actions.append(mk('a', { href: mission.techLink.href, className: 'cr-btn cr-btn-sm cr-btn-primary' }, `${mission.techLink.label} →`));
    }
    const allM = getAllMissions();
    const nextIdx = (allM.findIndex((m) => m.id === mission.id) + 1) % allM.length;
    const nextM = allM[nextIdx];
    if (nextM && nextM.id !== mission.id) {
      const nextBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, `Next: ${nextM.code}`);
      nextBtn.addEventListener('click', () => {
        learnStore.startMission(nextM.id, 0);
        if (nextM.module !== currentModule) window.location.href = nextM.startHref;
      });
      actions.append(nextBtn);
    }
    missionCardEl.append(
      head,
      mk('h3', { className: 'eu-mc-title' }, `You completed: ${mission.title}`),
      mk('p', { className: 'eu-body-text' }, mission.objective),
      actions
    );
    return;
  }

  const idx = Math.max(0, Math.min(mission.steps.length - 1, snap.mission.stepIndex));
  const step = mission.steps[idx];
  const stepDone = doneIds.includes(step.id);
  const wrongModule = step.module && step.module !== currentModule;

  if (!wrongModule && step.targetSelector) highlightSelector(step.targetSelector);
  else clearMissionHighlight();

  const head = mk('div', { className: 'eu-mc-head' });
  head.append(mk('span', { className: 'eu-kicker' }, `${mission.code} · Step ${idx + 1} of ${mission.steps.length}`));
  const headBtns = mk('div', { className: 'eu-mc-head-btns' });
  const minBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionMinBtn', 'aria-label': 'Minimise mission card' }, '–');
  minBtn.addEventListener('click', () => learnStore.setMissionMinimized(true));
  const exitBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionExitBtn' }, 'Exit');
  exitBtn.addEventListener('click', () => learnStore.exitMission());
  headBtns.append(minBtn, exitBtn);
  head.append(headBtns);

  const track = mk('div', { className: 'eu-prog-track', role: 'progressbar', 'aria-valuenow': String(prog.pct), 'aria-valuemin': '0', 'aria-valuemax': '100' });
  const fill = mk('i', { className: 'eu-prog-fill' });
  fill.style.width = `${prog.pct}%`;
  track.append(fill);

  const statusLine = mk('div', { className: stepDone ? 'eu-mc-hint is-done' : 'eu-mc-hint' },
    stepDone ? '✓ Interaction completed — ready for the next step.' : `Try it: ${step.actionHint}`
  );

  const actions = mk('div', { className: 'eu-mc-actions' });
  if (idx > 0) {
    const backBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionBackBtn' }, 'Back');
    backBtn.addEventListener('click', () => learnStore.setMissionStep(idx - 1, mission.steps.length));
    actions.append(backBtn);
  }
  if (step.conceptId) {
    const expBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionExplainBtn' }, 'Explain concept');
    expBtn.addEventListener('click', () => openExplainDrawer(step.conceptId, { opener: expBtn }));
    actions.append(expBtn);
  }
  if (wrongModule) {
    const navHref = step.optionalNavHref || mission.startHref;
    actions.append(mk('a', { href: navHref, className: 'cr-btn cr-btn-sm cr-btn-primary' }, 'Open module →'));
  } else {
    const skipBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm', id: 'euMissionSkipBtn' }, 'Skip');
    skipBtn.addEventListener('click', () => {
      if (idx + 1 < mission.steps.length) learnStore.setMissionStep(idx + 1, mission.steps.length);
      else {
        learnStore.markMissionStepDone(mission.id, step.id, mission.steps.length);
        learnStore.completeMission(mission.id);
      }
    });
    actions.append(skipBtn);

    const nextBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm cr-btn-primary',
      id: 'euMissionNextBtn'
    }, idx + 1 >= mission.steps.length ? 'Finish mission' : 'Continue →');
    nextBtn.addEventListener('click', () => {
      learnStore.markMissionStepDone(mission.id, step.id, mission.steps.length);
      if (idx + 1 < mission.steps.length) {
        learnStore.setMissionStep(idx + 1, mission.steps.length);
      } else {
        learnStore.completeMission(mission.id);
      }
    });
    actions.append(nextBtn);
  }

  missionCardEl.append(
    head,
    track,
    mk('h3', { className: 'eu-mc-title' }, step.title),
    mk('p', { className: 'eu-body-text' }, step.body),
    statusLine,
    actions
  );
}

// ---------- Public API ----------
export function openExplainDrawer(conceptId, { opener = null } = {}) {
  activeConceptId = getConcept(conceptId) ? conceptId : 'orbit';
  drawerTab = 'explain';
  showDrawerDialog(opener);
  notifyLearnAction('explain-opened', { conceptId: activeConceptId });
}

export function openMissionsDrawer({ opener = null } = {}) {
  drawerTab = 'missions';
  showDrawerDialog(opener);
}

export function openGlossaryDrawer({ opener = null } = {}) {
  drawerTab = 'glossary';
  showDrawerDialog(opener);
}

export function notifyLearnAction(actionEvent, _meta = {}) {
  const snap = learnStore.snapshot();
  const mission = snap.mission.activeMissionId ? getMission(snap.mission.activeMissionId) : null;
  if (!mission) return;
  const idx = Math.max(0, Math.min(mission.steps.length - 1, snap.mission.stepIndex));
  const step = mission.steps[idx];
  if (!step || step.module !== currentModule) return;
  if (step.actionEvent === actionEvent) {
    learnStore.markMissionStepDone(mission.id, step.id, mission.steps.length);
  }
}

export function refreshLearnContext() {
  renderGuidanceStrip();
  if (drawerEl?.open && drawerTab === 'explain') {
    renderDrawer();
  }
}

function bindPassiveDomActions() {
  if (typeof document === 'undefined') return;
  const canvasHost = document.getElementById?.('canvasHost');
  if (canvasHost?.addEventListener) {
    canvasHost.addEventListener('pointerdown', () => notifyLearnAction('canvas-interacted'), { passive: true });
  }
  const catBox = document.getElementById?.('categoryToggles');
  if (catBox?.addEventListener) {
    catBox.addEventListener('change', () => notifyLearnAction('category-toggled'));
    catBox.addEventListener('click', () => notifyLearnAction('category-toggled'));
  }
  for (const id of ['catsAllBtn', 'catsNoneBtn']) {
    document.getElementById?.(id)?.addEventListener?.('click', () => notifyLearnAction('category-toggled'));
  }
  document.getElementById?.('toggleShells')?.addEventListener?.('change', () => notifyLearnAction('shells-toggled'));
  document.getElementById?.('orbitModeGroup')?.addEventListener?.('click', (e) => {
    if (e.target?.closest?.('button[data-orbit-mode]')) notifyLearnAction('orbit-mode-changed');
  });
  document.getElementById?.('focusObjBtn')?.addEventListener?.('click', () => notifyLearnAction('inspect-3d'));
  document.querySelectorAll?.('[data-alt-mode]')?.forEach((btn) => {
    btn.addEventListener?.('click', () => notifyLearnAction('alt-mode-toggled'));
  });
  document.getElementById?.('socViewAllBtn')?.addEventListener?.('click', () => notifyLearnAction('socrates-opened'));
  document.getElementById?.('dvRange')?.addEventListener?.('input', () => notifyLearnAction('dv-changed'));
  document.getElementById?.('dvDir')?.addEventListener?.('change', () => notifyLearnAction('dir-changed'));
  document.getElementById?.('runManeuverBtn')?.addEventListener?.('click', () => notifyLearnAction('maneuver-run'));
  for (const id of ['susPmdRule', 'susCadence', 'susFrag', 'susAdr']) {
    document.getElementById?.(id)?.addEventListener?.('input', () => notifyLearnAction('scenario-adjusted'));
    document.getElementById?.(id)?.addEventListener?.('change', () => notifyLearnAction('scenario-adjusted'));
  }
  document.querySelectorAll?.('[data-sus-preset]')?.forEach((b) => {
    b.addEventListener?.('click', () => notifyLearnAction('scenario-adjusted'));
  });
}

export function initExploreAndUnderstand({ module = 'visualiser', getLiveContext = null } = {}) {
  currentModule = module;
  if (typeof getLiveContext === 'function') liveContextGetter = getLiveContext;
  if (initialized) {
    applyRootModeAttribute(learnStore.isLearnMode());
    refreshLearnContext();
    renderMissionCard();
    return;
  }
  initialized = true;

  applyRootModeAttribute(learnStore.isLearnMode());
  mountTopbarToggle();
  attachModuleExplainTriggers();
  mountGuidanceStrip();
  mountMissionCard();
  bindPassiveDomActions();

  learnStore.subscribe((snap) => {
    applyRootModeAttribute(snap.learnEnabled);
    if (modeToggleBtn) {
      modeToggleBtn.setAttribute('aria-pressed', String(snap.learnEnabled));
      modeToggleBtn.classList.toggle('is-active', snap.learnEnabled);
    }
    renderGuidanceStrip();
    renderMissionCard();
  });

  if (modeToggleBtn) {
    modeToggleBtn.classList.toggle('is-active', learnStore.isLearnMode());
  }

  // Accessible keyboard shortcut: Alt+L toggles Learn mode
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === 'l' || e.key === 'L')) {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        learnStore.toggleLearnMode();
      }
    });
  }
}
