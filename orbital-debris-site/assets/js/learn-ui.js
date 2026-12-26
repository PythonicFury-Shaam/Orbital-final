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
  getKnowledgeChecks,
  getKnowledgeCheckById,
  evaluateMissionProgress,
  buildContextualInsight,
  buildTeachingMoment
} from './learn-content.js';
import { learnStore, LEARN_COMPANION_KEY } from './learn-state.js';
import {
  COMPANION_NAME,
  COMPANION_STATES,
  createCompanionAvatar,
  deriveCompanionState,
  companionSignalForEvent,
  companionSignalForAnswer,
  companionStatusText,
  isCompanionState,
  shouldShowLearnInvite,
  LEARN_INVITE_COPY
} from './learning-companion.js';
import {
  setIntelligenceBase,
  pulseIntelligence,
  getIntelligenceState,
  subscribeIntelligenceState,
  resetIntelligenceState
} from './orbital-intelligence.js';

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
let pulseTarget = null;
let pulseTimer = null;
let pendingAiTriggerObserver = null;
let unsubscribeStore = null;
let keydownHandler = null;
let lastEventName = 'init';
let lastEventDetail = {};
let lastTeachingMoment = null;
let challengeFeedback = null; // { checkId, optionId, isCorrect, text }
let challengeOverrideId = null;
let interactionDebounceTimer = null;
let companionStateUnsub = null;
let companionLauncherEl = null;
let companionLiveEl = null;
let inviteCanvasObserver = null;
let companionMissionProgress = null;
let pendingCompanionTabFocus = null;
let learnInviteEl = null;
const BOUND_LISTENER_CLEANUPS = [];

const DEBOUNCED_EVENTS = new Set([
  'dv-changed',
  'element-changed',
  'cadence-changed',
  'frag-sensitivity-changed',
  'adr-changed'
]);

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
    if (learnStore.isLearnMode()) signalCompanion({ state: COMPANION_STATES.ATTENTION, ttlMs: 1500 });
  });

  const homeLink = wrap.querySelector('.cr-home-link');
  if (homeLink) wrap.insertBefore(modeToggleBtn, homeLink);
  else wrap.insertBefore(modeToggleBtn, wrap.firstChild);
}

function clearPulseHighlight() {
  if (pulseTimer) {
    clearTimeout(pulseTimer);
    pulseTimer = null;
  }
  if (pulseTarget) {
    pulseTarget.classList.remove('eu-learn-pulse');
    pulseTarget = null;
  }
}

function pulseSelector(selector) {
  clearPulseHighlight();
  if (!selector || typeof document === 'undefined') return;
  const node = document.querySelector(selector);
  if (!node) return;
  pulseTarget = node;
  node.classList.add('eu-learn-pulse');
  try {
    node.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  } catch {}
  pulseTimer = setTimeout(() => {
    clearPulseHighlight();
  }, 3600);
}

function computeCurrentTeachingMoment() {
  let ctxData = {};
  try { ctxData = liveContextGetter() || {}; } catch { ctxData = {}; }
  const level = learnStore.getExplainLevel();
  lastTeachingMoment = buildTeachingMoment({
    module: currentModule,
    event: lastEventName,
    detail: lastEventDetail,
    context: ctxData,
    level
  });
  return { ctxData, insight: buildContextualInsight({ module: currentModule, data: ctxData }), moment: lastTeachingMoment };
}

function renderChallengeBody(container, moment) {
  const override = challengeOverrideId ? getKnowledgeCheckById(challengeOverrideId) : null;
  const check = override || moment.challenge;
  if (!check) {
    container.append(mk('p', { className: 'eu-companion-text' }, 'No quick challenge available for this view yet — try interacting with another control.'));
    return;
  }
  const saved = learnStore.getCheckState(check.id);
  const metaRow = mk('div', { className: 'eu-comp-meta-row' });
  metaRow.append(mk('span', { className: 'eu-ev-tag ' + (EVIDENCE_CLASS_MAP[check.evidenceTag] || 'eu-ev-science') }, check.evidenceTag || 'Established Science'));
  const doneCount = learnStore.getCompletedCheckIds().length;
  const totalChecks = getKnowledgeChecks().length;
  metaRow.append(mk('span', { className: 'eu-comp-progress-txt' }, `${doneCount}/${totalChecks} explored`));
  container.append(metaRow);

  container.append(mk('p', { className: 'eu-challenge-prompt' }, check.prompt));
  if (check.tryActionHint) {
    container.append(mk('p', { className: 'eu-challenge-hint' }, `Hint: ${check.tryActionHint}`));
  }

  const optsWrap = mk('div', { className: 'eu-challenge-opts', role: 'group', 'aria-label': 'Knowledge check choices' });
  const activeFeedback = challengeFeedback?.checkId === check.id
    ? challengeFeedback
    : (saved?.answered ? (() => {
      const opt = check.options.find((o) => o.id === saved.lastOptionId);
      return opt ? { checkId: check.id, optionId: opt.id, isCorrect: Boolean(opt.isCorrect), text: opt.feedback } : null;
    })() : null);

  for (const opt of check.options) {
    const isPicked = activeFeedback?.optionId === opt.id;
    const cls = ['eu-challenge-opt'];
    if (isPicked) cls.push(opt.isCorrect ? 'is-correct' : 'is-try-again');
    const btn = mk('button', {
      type: 'button',
      className: cls.join(' '),
      'aria-pressed': String(Boolean(isPicked))
    }, opt.label);
    btn.addEventListener('click', () => {
      challengeFeedback = {
        checkId: check.id,
        optionId: opt.id,
        isCorrect: Boolean(opt.isCorrect),
        text: opt.feedback
      };
      learnStore.recordCheckAnswer(check.id, opt.id, opt.isCorrect);
      renderGuidanceStrip();
      signalCompanion(companionSignalForAnswer(Boolean(opt.isCorrect)));
    });
    optsWrap.append(btn);
  }
  container.append(optsWrap);

  if (activeFeedback) {
    const fb = mk('div', {
      className: activeFeedback.isCorrect ? 'eu-challenge-fb is-correct' : 'eu-challenge-fb is-try-again',
      role: 'status'
    });
    fb.append(
      mk('strong', {}, activeFeedback.isCorrect ? 'Nice insight — ' : 'Close — let’s clarify: '),
      document.createTextNode(activeFeedback.text)
    );
    container.append(fb);
  }

  const rowBtns = mk('div', { className: 'eu-comp-inline-actions' });
  const skipBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, 'Try another question');
  skipBtn.addEventListener('click', () => {
    const pool = getKnowledgeChecks(currentModule);
    const allPool = pool.length > 1 ? pool : getKnowledgeChecks();
    const curIdx = allPool.findIndex((c) => c.id === check.id);
    const next = allPool[(curIdx + 1) % allPool.length];
    if (next) {
      challengeOverrideId = next.id;
      challengeFeedback = null;
      renderGuidanceStrip();
    }
  });
  const deepBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, 'Explain concept');
  deepBtn.addEventListener('click', () => openExplainDrawer(check.conceptId, { opener: deepBtn }));
  rowBtns.append(skipBtn, deepBtn);
  container.append(rowBtns);
}

// ---------- Real-Time 4-Mode Learning Companion ----------
function mountGuidanceStrip() {
  if (guidanceBarEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  guidanceBarEl = mk('aside', {
    id: 'euGuidanceBar',
    className: 'eu-guidance-bar eu-companion',
    role: 'region',
    'aria-label': 'Real-time Explore and Understand Learning Companion',
    hidden: !learnStore.isLearnMode()
  });
  if (currentModule === 'visualiser') {
    guidanceBarEl.classList.add('eu-guidance-visualiser');
  }
  document.body.append(guidanceBarEl);
  mountCompanionLauncher();
  renderGuidanceStrip();
}

function getFocusedInside(root) {
  if (!root || typeof document === 'undefined') return null;
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  let cur = active;
  let inside = false;
  while (cur) {
    if (cur === root) { inside = true; break; }
    cur = cur.parentElement;
  }
  if (!inside) return null;
  return {
    id: active.id || active.getAttribute?.('id') || '',
    compTab: active.getAttribute?.('data-eu-comp-tab') || '',
    level: active.getAttribute?.('data-eu-level') || ''
  };
}

function restoreFocusedInside(root, prev) {
  if (!root || !prev) return;
  let target = null;
  if (prev.id === 'euCompanionMinBtn') {
    target = root.querySelector('#euCompanionMinBtn') || root.querySelector('#euCompanionExpandBtn');
  } else if (prev.id === 'euCompanionExpandBtn') {
    target = root.querySelector('#euCompanionExpandBtn') || root.querySelector('#euCompanionMinBtn');
  } else if (prev.id) {
    target = root.querySelector(`#${prev.id}`);
  } else if (prev.compTab) {
    target = root.querySelector(`[data-eu-comp-tab="${prev.compTab}"]`);
  } else if (prev.level) {
    target = root.querySelector(`[data-eu-level="${prev.level}"]`);
  }
  if (target && typeof target.focus === 'function') {
    try { target.focus(); } catch {}
  }
}

function hasSavedCompanionPref() {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage?.getItem?.(LEARN_COMPANION_KEY));
  } catch {
    return false;
  }
}

function isNarrowViewport() {
  try {
    return typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      Boolean(window.matchMedia('(max-width: 920px)')?.matches);
  } catch {
    return false;
  }
}

// ---------- Animated learning companion (Kepler) ----------
function companionMissionProgressOf(snap) {
  const mission = snap?.mission;
  if (!mission || typeof mission !== 'object') return 0;
  let steps = 0;
  for (const arr of Object.values(mission.completedStepsByMission || {})) {
    if (Array.isArray(arr)) steps += arr.length;
  }
  const done = Array.isArray(mission.completedMissions) ? mission.completedMissions.length : 0;
  return steps + done;
}

function refreshCompanionUi() {
  const state = getIntelligenceState();
  if (companionLiveEl && typeof companionLiveEl === 'object') {
    companionLiveEl.textContent = companionStatusText(state);
  }
  if (companionLauncherEl) {
    companionLauncherEl.setAttribute('data-state', state);
    companionLauncherEl.setAttribute('aria-label', `${companionStatusText(state)} — open the learning companion`);
  }
}

function applyCompanionState() {
  let snap = null;
  try { snap = learnStore.snapshot(); } catch { snap = null; }
  const companion = snap?.companion || {};
  const base = deriveCompanionState({
    drawerOpen: Boolean(drawerEl && drawerEl.open),
    panelOpen: Boolean(snap?.learnEnabled) && !companion.minimized && !companion.dismissed,
    mode: companion.mode || 'explain'
  });
  setIntelligenceBase(base);
  refreshCompanionUi();
}

function currentCompanionState() {
  return getIntelligenceState();
}

function signalCompanion(signal) {
  if (!signal || !isCompanionState(signal.state)) return;
  pulseIntelligence(signal.state, signal.ttlMs || 1600);
  refreshCompanionUi();
}

function companionAfterEvent(evt) {
  // The AI Analyst's own lifecycle drives the shared intelligence state
  // (thinking → explaining → success / unavailable), so AI events do not also
  // raise a competing learning pulse here.
  if (String(evt || '').startsWith('ai-')) return;
  let snap = null;
  try { snap = learnStore.snapshot(); } catch { snap = null; }
  const proactive = snap?.companion?.proactive !== false;
  const evidenceTag = snap?.learnEnabled ? (lastTeachingMoment?.evidenceTag || null) : null;
  const signal = companionSignalForEvent(evt, { evidenceTag, proactive });
  if (signal) signalCompanion(signal);
}

// ---------- First-visit invitation (Learn as You Explore is strictly opt-in) ----------
function mountLearnInvite() {
  if (learnInviteEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  learnInviteEl = mk('aside', {
    id: 'euLearnInvite',
    className: 'eu-invite eu-signal',
    role: 'region',
    'aria-label': 'Learn as You Explore invitation',
    hidden: true
  });
  document.body.append(learnInviteEl);
  renderLearnInvite();
}

function inviteWideDefault() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(min-width: 1200px) and (min-height: 660px)').matches;
  } catch { return false; }
}

function renderLearnInvite() {
  if (!learnInviteEl) return;
  let snap = null;
  try { snap = learnStore.snapshot(); } catch { snap = null; }
  const show = shouldShowLearnInvite({
    learnEnabled: Boolean(snap?.learnEnabled),
    inviteDismissed: snap?.invite?.dismissed === true,
    hasChosenMode: snap?.modeChosen === true
  });
  if (!show) {
    if (!learnInviteEl.hidden) learnInviteEl.hidden = true;
    return;
  }
  if (!learnInviteEl.hidden && learnInviteEl.children && learnInviteEl.children.length) return;
  learnInviteEl.hidden = false;
  learnInviteEl.replaceChildren();
  learnInviteEl.dataset.open = inviteWideDefault() ? 'true' : 'false';

  // A small celestial signal: the shared ORBITAL Intelligence inside a quiet
  // orbital mechanism, with a whisper of copy — discovered, never advertised.
  const preview = createCompanionAvatar(document, { state: COMPANION_STATES.IDLE, size: 'md' });
  const rings = mk('span', { className: 'eu-signal-rings', 'aria-hidden': 'true' });
  const beacon = mk('button', {
    type: 'button',
    id: 'euInviteBeaconBtn',
    className: 'eu-signal-beacon',
    'aria-expanded': learnInviteEl.dataset.open === 'true' ? 'true' : 'false',
    'aria-controls': 'euInviteCard',
    'aria-label': `${LEARN_INVITE_COPY.title} ${LEARN_INVITE_COPY.body} Open the learning invitation`
  });
  const beaconCopy = mk('span', { className: 'eu-signal-beacon-copy' });
  beaconCopy.append(
    mk('span', { className: 'eu-signal-kicker' }, LEARN_INVITE_COPY.kicker),
    mk('span', { className: 'eu-signal-beacon-label' }, LEARN_INVITE_COPY.title)
  );
  const beaconStage = mk('span', { className: 'eu-signal-stage', 'aria-hidden': 'true' });
  beaconStage.append(rings, preview || mk('span', {}));
  beacon.append(beaconStage, beaconCopy);

  const body = mk('div', { className: 'eu-invite-body' });
  body.append(
    mk('strong', { id: 'euInviteTitle', className: 'eu-invite-title' }, LEARN_INVITE_COPY.title),
    mk('p', { className: 'eu-invite-text' }, LEARN_INVITE_COPY.body)
  );
  const actions = mk('div', { className: 'eu-invite-actions' });
  const acceptBtn = mk('button', {
    type: 'button',
    id: 'euInviteAcceptBtn',
    className: 'cr-btn cr-btn-sm cr-btn-primary eu-btn-nowrap eu-invite-accept'
  }, LEARN_INVITE_COPY.accept);
  acceptBtn.addEventListener('click', () => {
    // Explicit activation only — the compact Kepler dock appears, expandable on request.
    learnStore.setLearnMode(true);
    signalCompanion({ state: COMPANION_STATES.ATTENTION, ttlMs: 1500 });
    try { guidanceBarEl?.querySelector?.('#euCompanionExpandBtn')?.focus?.(); } catch {}
  });
  const dismissBtn = mk('button', {
    type: 'button',
    id: 'euInviteDismissBtn',
    className: 'cr-btn cr-btn-sm eu-comp-icon-btn eu-invite-dismiss',
    'aria-label': 'Dismiss the Learn as You Explore invitation',
    title: 'Dismiss — learning stays off; you can still turn it on from the top bar'
  }, '×');
  dismissBtn.addEventListener('click', () => {
    learnStore.dismissLearnInvite();
    try { document.getElementById?.('euLearnToggleBtn')?.focus?.(); } catch {}
  });
  actions.append(acceptBtn, dismissBtn);
  const content = mk('div', { id: 'euInviteCard', className: 'eu-invite-content' });
  content.append(body, actions);
  learnInviteEl.append(beacon, content);

  const setOpen = (open) => {
    learnInviteEl.dataset.open = open ? 'true' : 'false';
    beacon.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  beacon.addEventListener('click', () => {
    const next = learnInviteEl.dataset.open !== 'true';
    setOpen(next);
    if (next) { try { acceptBtn.focus?.(); } catch {} }
    else { try { beacon.focus?.(); } catch {} }
  });
  // Keyboard users can always reveal the full card; focus moving into the
  // card keeps it open. Hover peek is CSS-only on wide pointers (see modules.css).
  learnInviteEl.addEventListener('focusin', (event) => {
    // Focusing the signal itself leaves it collapsed until activated; focus landing
    // on the revealed card (or returning into it) keeps the card open.
    if (event?.target?.id === 'euInviteBeaconBtn' && learnInviteEl.dataset.open !== 'true') return;
    setOpen(true);
  });
  learnInviteEl.addEventListener('focusout', (event) => {
    const next = event?.relatedTarget;
    if (next && learnInviteEl.contains?.(next)) return;
    if (!inviteWideDefault()) setOpen(false);
  });
  learnInviteEl.addEventListener('pointerdown', () => {
    if (inviteWideDefault()) return;
    if (learnInviteEl.dataset.open !== 'true') setOpen(true);
  });
  guardInviteOverCanvas();
}

// On narrow stacked layouts, fade the corner signal out once the Visualiser
// canvas leaves view so it never sits over the categories/data panels below.
function guardInviteOverCanvas() {
  if (inviteCanvasObserver) {
    try { inviteCanvasObserver.disconnect(); } catch {}
    inviteCanvasObserver = null;
  }
  if (!learnInviteEl) return;
  learnInviteEl.classList.remove('eu-invite-away');
  if (currentModule !== 'visualiser' || typeof IntersectionObserver !== 'function' || typeof window === 'undefined') return;
  const narrow = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1199px)').matches;
  if (!narrow) return;
  const canvas = document.querySelector?.('#canvasHost');
  if (!canvas) return;
  try {
    inviteCanvasObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!learnInviteEl) return;
        learnInviteEl.classList.toggle('eu-invite-away', !entry.isIntersecting);
      }
    }, { threshold: 0.04 });
    inviteCanvasObserver.observe(canvas);
  } catch { inviteCanvasObserver = null; }
}

function mountCompanionLauncher() {
  if (companionLauncherEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'euCompanionLauncher';
  btn.className = 'kc-launcher';
  btn.hidden = true;
  btn.setAttribute('aria-label', `${companionStatusText(COMPANION_STATES.IDLE)} — open the learning companion`);
  const avatar = createCompanionAvatar(document, { state: COMPANION_STATES.IDLE, size: 'lg' });
  if (avatar) btn.append(avatar);
  const label = document.createElement('span');
  label.className = 'kc-launcher-label';
  label.textContent = COMPANION_NAME;
  btn.append(label);
  btn.addEventListener('click', () => {
    learnStore.setCompanionDismissed(false);
    learnStore.setCompanionMinimized(false);
    try { guidanceBarEl?.querySelector?.('#euCompanionMinBtn')?.focus?.(); } catch {}
  });
  document.body.append(btn);
  companionLauncherEl = btn;
}

function renderCompanionLauncher(enabled, dismissed) {
  if (!companionLauncherEl) return;
  companionLauncherEl.hidden = !(enabled && dismissed);
}

function renderGuidanceStrip() {
  if (!guidanceBarEl) return;
  const snap = learnStore.snapshot();
  const enabled = Boolean(snap.learnEnabled);
  const dismissed = Boolean(snap.companion?.dismissed);
  guidanceBarEl.hidden = !enabled || dismissed;
  renderCompanionLauncher(enabled, dismissed);
  if (!enabled || dismissed) {
    clearPulseHighlight();
    applyCompanionState();
    return;
  }

  const prevFocus = getFocusedInside(guidanceBarEl);
  const { moment } = computeCurrentTeachingMoment();
  const compMode = snap.companion?.mode || 'explain';
  // Compact Kepler dock is the default presentation; expand only on request.
  const isMinimized = hasSavedCompanionPref()
    ? Boolean(snap.companion?.minimized)
    : (Boolean(snap.companion?.minimized) || !hasSavedCompanionPref());
  const completedCount = snap.mission.completedMissions.length;
  const level = snap.explainLevel;

  guidanceBarEl.classList.toggle('is-minimized', isMinimized);
  guidanceBarEl.replaceChildren();
  companionLiveEl = null;

  // Minimised compact pill bar (mobile sheet / desktop unobtrusive mode)
  if (isMinimized) {
    const mini = mk('div', { className: 'eu-comp-mini' });
    const miniAvatar = createCompanionAvatar(document, { state: currentCompanionState(), size: 'md' });
    const miniText = mk('div', { className: 'eu-comp-mini-copy' });
    miniText.append(
      mk('span', { className: 'eu-kicker' }, moment.badge),
      mk('strong', { className: 'eu-comp-mini-title' }, moment.title)
    );
    const miniBtns = mk('div', { className: 'eu-comp-mini-btns' });
    const expandBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm cr-btn-primary eu-btn-nowrap',
      id: 'euCompanionExpandBtn',
      'aria-label': `Open ${COMPANION_NAME} — expand the learning companion`,
      title: 'Expand the learning companion'
    }, 'Open');
    expandBtn.addEventListener('click', () => {
      learnStore.setCompanionMinimized(false);
      pulseIntelligence(COMPANION_STATES.ATTENTION, 1200);
    });
    const miniDismissBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm eu-comp-icon-btn',
      id: 'euCompanionDismissBtn',
      'aria-label': `Minimise ${COMPANION_NAME} to the launcher`,
      title: 'Close the companion — reopen from the Kepler button'
    }, '×');
    miniDismissBtn.addEventListener('click', () => {
      learnStore.setCompanionDismissed(true);
      try { companionLauncherEl?.focus?.(); } catch {}
    });
    miniBtns.append(expandBtn, miniDismissBtn);
    mini.append(miniAvatar || mk('span', { className: 'kc-avatar-placeholder' }), miniText, miniBtns);
    guidanceBarEl.append(mini);
    restoreFocusedInside(guidanceBarEl, prevFocus);
    applyCompanionState();
    return;
  }

  // Header row: badge + evidence tag + title + inline L1/L2/L3 + controls
  const head = mk('div', { className: 'eu-comp-head' });
  const titleBlock = mk('div', { className: 'eu-comp-title-block' });
  const badgeRow = mk('div', { className: 'eu-comp-badge-row' });
  badgeRow.append(
    mk('span', { className: 'eu-kicker' }, moment.badge),
    mk('span', { className: `eu-ev-tag ${EVIDENCE_CLASS_MAP[moment.evidenceTag] || 'eu-ev-science'}` }, moment.evidenceTag)
  );
  titleBlock.append(badgeRow, mk('strong', { className: 'eu-guidance-title' }, moment.title));

  const controls = mk('div', { className: 'eu-comp-head-controls' });
  const levelPills = mk('div', { className: 'eu-comp-levels', role: 'group', 'aria-label': 'Explanation depth' });
  for (const lv of EXPLAIN_LEVELS) {
    const lb = mk('button', {
      type: 'button',
      className: lv.level === level ? 'eu-comp-lv active' : 'eu-comp-lv',
      'data-eu-level': String(lv.level),
      'aria-pressed': String(lv.level === level),
      title: `${lv.label}: ${lv.description}`
    }, `L${lv.level}`);
    lb.addEventListener('click', () => {
      learnStore.setExplainLevel(lv.level);
    });
    levelPills.append(lb);
  }
  const minBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-comp-icon-btn',
    id: 'euCompanionMinBtn',
    'aria-label': 'Minimise learning companion',
    title: 'Minimise companion'
  }, '–');
  minBtn.addEventListener('click', () => learnStore.setCompanionMinimized(true));
  const dismissBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-comp-icon-btn',
    id: 'euCompanionDismissBtn',
    'aria-label': `Dismiss ${COMPANION_NAME} (learning companion)`,
    title: 'Dismiss companion — reopen from the Kepler button'
  }, '×');
  dismissBtn.addEventListener('click', () => {
    learnStore.setCompanionDismissed(true);
    try { companionLauncherEl?.focus?.(); } catch {}
  });
  controls.append(levelPills, minBtn, dismissBtn);
  const headAvatar = createCompanionAvatar(document, { state: currentCompanionState(), size: 'lg' });
  head.append(headAvatar || mk('span', { className: 'kc-avatar-placeholder' }), titleBlock, controls);

  // 4-mode interactive tabs: Explain | Explore | Discover | Challenge
  const tabRow = mk('div', { className: 'eu-comp-tabs', role: 'tablist', 'aria-label': 'Learning companion mode' });
  const companionTabKeys = ['explain', 'explore', 'discover', 'challenge'];
  for (const t of [
    { key: 'explain', label: 'Explain' },
    { key: 'explore', label: 'Explore' },
    { key: 'discover', label: 'Discover' },
    { key: 'challenge', label: 'Challenge' }
  ]) {
    const active = compMode === t.key;
    const tb = mk('button', {
      type: 'button',
      role: 'tab',
      className: active ? 'eu-comp-tab active' : 'eu-comp-tab',
      'data-eu-comp-tab': t.key,
      'aria-selected': String(active)
    }, t.label);
    tb.addEventListener('click', () => {
      learnStore.setCompanionMode(t.key);
    });
    tabRow.append(tb);
  }
  // Arrow-key navigation between companion tabs (WAI-ARIA tabs pattern).
  tabRow.addEventListener('keydown', (e) => {
    if (!e || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    const focusedKey = e.target?.getAttribute?.('data-eu-comp-tab');
    const fromFocused = companionTabKeys.indexOf(focusedKey);
    const curIdx = fromFocused >= 0 ? fromFocused : Math.max(0, companionTabKeys.indexOf(compMode));
    let nextIdx = curIdx;
    if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % companionTabKeys.length;
    else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + companionTabKeys.length) % companionTabKeys.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = companionTabKeys.length - 1;
    e.preventDefault();
    pendingCompanionTabFocus = companionTabKeys[nextIdx];
    learnStore.setCompanionMode(companionTabKeys[nextIdx]);
  });

  // Active tab panel body
  const body = mk('div', { className: 'eu-comp-body', role: 'tabpanel' });
  if (compMode === 'explain') {
    body.append(mk('p', { className: 'eu-guidance-text' }, moment.explain));
    const act = mk('div', { className: 'eu-comp-inline-actions' });
    const deepBtn = mk('button', {
      type: 'button',
      className: 'eu-chip-btn active',
      id: 'euDeepDiveBtn'
    }, 'Full explanation (6 questions) →');
    deepBtn.addEventListener('click', () => openExplainDrawer(moment.conceptId, { opener: deepBtn }));
    act.append(deepBtn);
    if (moment.highlightSelector) {
      const hlBtn = mk('button', { type: 'button', className: 'eu-chip-btn' }, 'Show on page');
      hlBtn.addEventListener('click', () => pulseSelector(moment.highlightSelector));
      act.append(hlBtn);
    }
    const aiPanel = typeof document !== 'undefined' && typeof document.querySelector === 'function'
      ? document.querySelector('#aiAnalyst')
      : null;
    if (aiPanel) {
      const askBtn = mk('button', {
        type: 'button',
        className: 'eu-chip-btn',
        id: 'euAskAnalystBtn',
        title: 'Hand a complex question to the AI Analyst with this page\'s context'
      }, 'Ask the AI Analyst →');
      askBtn.addEventListener('click', () => {
        try { aiPanel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch {}
        const field = aiPanel.querySelector?.('input[aria-label], textarea') || aiPanel.querySelector?.('input');
        if (field && typeof field.focus === 'function') {
          try { field.focus({ preventScroll: true }); } catch { try { field.focus(); } catch {} }
        }
      });
      act.append(askBtn);
    }
    body.append(act);
  } else if (compMode === 'explore') {
    body.append(mk('p', { className: 'eu-guidance-text' }, moment.explore.text));
    const act = mk('div', { className: 'eu-comp-inline-actions' });
    if (moment.explore.href) {
      act.append(mk('a', { href: moment.explore.href, className: 'cr-btn cr-btn-sm cr-btn-primary' }, `${moment.explore.actionLabel || 'Open module'} →`));
    }
    if (moment.explore.targetSelector) {
      const hlBtn = mk('button', {
        type: 'button',
        className: 'cr-btn cr-btn-sm cr-btn-primary'
      }, moment.explore.actionLabel || 'Highlight control');
      hlBtn.addEventListener('click', () => pulseSelector(moment.explore.targetSelector));
      act.append(hlBtn);
    }
    const missionBtn = mk('button', { type: 'button', className: 'cr-btn cr-btn-sm' }, 'Start guided mission');
    missionBtn.addEventListener('click', () => openMissionsDrawer({ opener: missionBtn }));
    act.append(missionBtn);
    body.append(act);
  } else if (compMode === 'discover') {
    body.append(mk('p', { className: 'eu-guidance-text' }, moment.discover.text));
    const act = mk('div', { className: 'eu-comp-inline-actions' });
    if (moment.discover.relatedConceptId) {
      const relBtn = mk('button', {
        type: 'button',
        className: 'eu-chip-btn active'
      }, `Explore: ${moment.discover.relatedLabel} →`);
      relBtn.addEventListener('click', () => openExplainDrawer(moment.discover.relatedConceptId, { opener: relBtn }));
      act.append(relBtn);
    }
    const glossBtn = mk('button', { type: 'button', className: 'eu-chip-btn' }, `Browse ${getAllConcepts().length} concepts`);
    glossBtn.addEventListener('click', () => openGlossaryDrawer({ opener: glossBtn }));
    act.append(glossBtn);
    body.append(act);
  } else {
    renderChallengeBody(body, moment);
  }

  // Footer utility strip: Missions + Glossary + offline integrity note
  const foot = mk('div', { className: 'eu-comp-foot' });
  const missionsBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-btn-nowrap',
    id: 'euOpenMissionsBtn'
  }, `Missions (${completedCount}/${getAllMissions().length})`);
  missionsBtn.addEventListener('click', () => openMissionsDrawer({ opener: missionsBtn }));

  const glossaryBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-btn-nowrap',
    id: 'euOpenGlossaryBtn'
  }, `Glossary (${getAllConcepts().length})`);
  glossaryBtn.addEventListener('click', () => openGlossaryDrawer({ opener: glossaryBtn }));

  const proactiveOn = snap.companion?.proactive !== false;
  const hintsBtn = mk('button', {
    type: 'button',
    className: proactiveOn ? 'eu-chip-btn active' : 'eu-chip-btn',
    id: 'euCompanionHintsBtn',
    'aria-pressed': String(proactiveOn),
    title: 'Let Kepler quietly flag relevant learning moments (attention cues)'
  }, proactiveOn ? `${COMPANION_NAME} hints: on` : `${COMPANION_NAME} hints: off`);
  hintsBtn.addEventListener('click', () => {
    let next = true;
    try { next = learnStore.snapshot().companion?.proactive === false; } catch {}
    learnStore.setCompanionProactive(next);
  });

  const exitBtn = mk('button', {
    type: 'button',
    className: 'cr-btn cr-btn-sm eu-btn-nowrap',
    id: 'euExitLearnBtn',
    title: 'Turn off Learn as You Explore (preserves all page state)'
  }, 'Turn off learning');
  exitBtn.addEventListener('click', () => learnStore.setLearnMode(false));

  const levelObj = EXPLAIN_LEVELS.find((l) => l.level === level) || EXPLAIN_LEVELS[0];
  const note = mk('span', { className: 'eu-comp-note' }, `L${levelObj.level} ${levelObj.label} · Offline ready`);
  foot.append(missionsBtn, glossaryBtn, hintsBtn, exitBtn, note);

  const live = mk('span', { className: 'sr-only', id: 'euCompanionStatus', role: 'status', 'aria-live': 'polite' });
  companionLiveEl = live;

  guidanceBarEl.append(head, tabRow, body, foot, live);
  restoreFocusedInside(guidanceBarEl, prevFocus);
  if (pendingCompanionTabFocus) {
    const key = pendingCompanionTabFocus;
    pendingCompanionTabFocus = null;
    const tabEl = guidanceBarEl.querySelector?.(`[data-eu-comp-tab="${key}"]`);
    if (tabEl && typeof tabEl.focus === 'function') {
      try { tabEl.focus(); } catch {}
    }
  }
  applyCompanionState();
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
    applyCompanionState();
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
  applyCompanionState();
}

function closeDrawer() {
  if (!drawerEl) return;
  if (typeof drawerEl.close === 'function' && drawerEl.open) drawerEl.close();
  else drawerEl.removeAttribute('open');
  applyCompanionState();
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
    const skippedIds = snap.mission.skippedStepsByMission?.[m.id] || [];
    const prog = evaluateMissionProgress(m.id, doneIds, skippedIds, snap.mission.completedMissions);
    const isActive = snap.mission.activeMissionId === m.id;
    const card = mk('article', { className: isActive ? 'eu-mission-item is-active' : 'eu-mission-item' });

    const statusLabel = prog.isComplete
      ? (prog.skipped > 0 ? `Completed (${prog.skipped} skipped)` : 'Completed')
      : `${prog.resolved}/${prog.total} steps${prog.skipped > 0 ? ` (${prog.skipped} skipped)` : ''}`;
    const top = mk('div', { className: 'eu-mission-item-top' });
    top.append(
      mk('span', { className: 'eu-kicker' }, `${m.code} · ~${m.estimatedMinutes} min`),
      mk('span', { className: prog.isComplete ? 'eu-ev-tag eu-ev-observed' : 'eu-cat-tag' }, statusLabel)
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

    const firstUnresolvedIdx = m.steps.findIndex((s) => !doneIds.includes(s.id) && !skippedIds.includes(s.id));
    const btnRow = mk('div', { className: 'eu-mission-item-actions' });
    const startBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm cr-btn-primary'
    }, isActive ? 'Resume here' : (prog.isComplete ? 'Replay mission' : (prog.resolved > 0 ? 'Resume mission' : 'Start mission')));
    startBtn.addEventListener('click', () => {
      if (prog.isComplete) learnStore.resetMission(m.id);
      const startIdx = isActive
        ? snap.mission.stepIndex
        : (prog.isComplete ? 0 : (firstUnresolvedIdx >= 0 ? firstUnresolvedIdx : 0));
      learnStore.setLearnMode(true);
      learnStore.startMission(m.id, startIdx);
      signalCompanion({ state: COMPANION_STATES.ATTENTION, ttlMs: 1600 });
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
    if (prog.resolved > 0 || prog.isComplete) {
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
    missionCardEl.classList.remove('is-tracker');
    missionCardEl.removeAttribute('data-mission-mode');
    clearMissionHighlight();
    return;
  }

  missionCardEl.hidden = false;
  missionCardEl.replaceChildren();

  const doneIds = snap.mission.completedStepsByMission[mission.id] || [];
  const skippedIds = snap.mission.skippedStepsByMission?.[mission.id] || [];
  const prog = evaluateMissionProgress(mission.id, doneIds, skippedIds, snap.mission.completedMissions);

  if (!snap.learnEnabled) {
    clearMissionHighlight();
    clearPulseHighlight();
    missionCardEl.classList.add('is-tracker');
    missionCardEl.setAttribute('data-mission-mode', 'tracker');
    const idx = Math.max(0, Math.min(mission.steps.length - 1, snap.mission.stepIndex));
    const tracker = mk('div', { className: 'eu-mission-mini eu-mission-tracker' });
    const trackerLabel = prog.isComplete
      ? `${mission.code} · Complete`
      : `${mission.code} · Step ${idx + 1}/${mission.steps.length} (${prog.resolved}/${prog.total})`;
    tracker.append(mk('span', { className: 'eu-kicker' }, trackerLabel));
    const trackerBtns = mk('div', { className: 'eu-mc-head-btns' });
    const resumeBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm cr-btn-primary',
      id: 'euMissionResumeBtn',
      title: 'Turn Learn mode back on and continue this mission'
    }, 'Resume');
    resumeBtn.addEventListener('click', () => learnStore.setLearnMode(true));
    const exitBtn = mk('button', {
      type: 'button',
      className: 'cr-btn cr-btn-sm',
      id: 'euMissionExitBtn'
    }, 'Exit');
    exitBtn.addEventListener('click', () => learnStore.exitMission());
    trackerBtns.append(resumeBtn, exitBtn);
    tracker.append(trackerBtns);
    missionCardEl.append(tracker);
    return;
  }

  missionCardEl.classList.remove('is-tracker');
  missionCardEl.setAttribute('data-mission-mode', snap.mission.minimized ? 'mini' : 'full');

  if (snap.mission.minimized) {
    clearMissionHighlight();
    const mini = mk('div', { className: 'eu-mission-mini' });
    const miniLabel = prog.isComplete
      ? `${mission.code} · Complete`
      : `${mission.code} · ${prog.resolved}/${prog.total}${prog.skipped > 0 ? ` (${prog.skipped} skipped)` : ''}`;
    mini.append(mk('span', { className: 'eu-kicker' }, miniLabel));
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
        signalCompanion({ state: COMPANION_STATES.ATTENTION, ttlMs: 1600 });
        if (nextM.module !== currentModule) window.location.href = nextM.startHref;
      });
      actions.append(nextBtn);
    }
    const completeNote = prog.skipped > 0
      ? `${prog.done}/${prog.total} completed · ${prog.skipped} skipped. ${mission.objective}`
      : mission.objective;
    missionCardEl.append(
      head,
      mk('h3', { className: 'eu-mc-title' }, `You completed: ${mission.title}`),
      mk('p', { className: 'eu-body-text' }, completeNote),
      actions
    );
    return;
  }

  const idx = Math.max(0, Math.min(mission.steps.length - 1, snap.mission.stepIndex));
  const step = mission.steps[idx];
  const stepDone = doneIds.includes(step.id);
  const stepSkipped = !stepDone && skippedIds.includes(step.id);
  const wrongModule = step.module && step.module !== currentModule;

  if (!wrongModule && step.targetSelector) highlightSelector(step.targetSelector);
  else clearMissionHighlight();

  const head = mk('div', { className: 'eu-mc-head' });
  const headLabel = `${mission.code} · Step ${idx + 1} of ${mission.steps.length} (${prog.resolved}/${prog.total})`;
  head.append(mk('span', { className: 'eu-kicker' }, headLabel));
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
    stepDone
      ? '✓ Interaction completed — ready for the next step.'
      : (stepSkipped ? '↷ Step skipped — you can still try it or continue.' : `Try it: ${step.actionHint}`)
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
      learnStore.skipMissionStep(mission.id, step.id, mission.steps.length);
      if (idx + 1 < mission.steps.length) {
        learnStore.setMissionStep(idx + 1, mission.steps.length);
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

export function getLastTeachingMoment() {
  return lastTeachingMoment;
}

export function reportLearnInteraction(eventType, detail = {}) {
  const evt = String(eventType || 'init');
  lastEventName = evt;
  lastEventDetail = detail && typeof detail === 'object' ? detail : {};
  challengeOverrideId = null;
  challengeFeedback = null;
  notifyLearnAction(evt, lastEventDetail);

  if (DEBOUNCED_EVENTS.has(evt)) {
    if (interactionDebounceTimer) clearTimeout(interactionDebounceTimer);
    interactionDebounceTimer = setTimeout(() => {
      interactionDebounceTimer = null;
      refreshLearnContext();
      companionAfterEvent(evt);
    }, 120);
    return;
  }
  refreshLearnContext();
  companionAfterEvent(evt);
}

export function refreshLearnContext() {
  renderGuidanceStrip();
  if (drawerEl?.open && drawerTab === 'explain') {
    renderDrawer();
  }
}

function addManagedListener(node, event, handler, opts) {
  if (!node?.addEventListener) return;
  node.addEventListener(event, handler, opts);
  BOUND_LISTENER_CLEANUPS.push(() => {
    try { node.removeEventListener?.(event, handler, opts); } catch {}
  });
}

function bindPassiveDomActions() {
  if (typeof document === 'undefined') return;
  const canvasHost = document.getElementById?.('canvasHost');
  addManagedListener(canvasHost, 'pointerdown', () => notifyLearnAction('canvas-interacted'), { passive: true });
  const catBox = document.getElementById?.('categoryToggles');
  addManagedListener(catBox, 'change', () => notifyLearnAction('category-toggled'));
  addManagedListener(catBox, 'click', () => notifyLearnAction('category-toggled'));
  for (const id of ['catsAllBtn', 'catsNoneBtn']) {
    addManagedListener(document.getElementById?.(id), 'click', () => notifyLearnAction('category-toggled'));
  }
  addManagedListener(document.getElementById?.('toggleShells'), 'change', () => notifyLearnAction('shells-toggled'));
  addManagedListener(document.getElementById?.('orbitModeGroup'), 'click', (e) => {
    if (e.target?.closest?.('button[data-orbit-mode]')) notifyLearnAction('orbit-mode-changed');
  });
  addManagedListener(document.getElementById?.('focusObjBtn'), 'click', () => notifyLearnAction('inspect-3d'));
  document.querySelectorAll?.('[data-alt-mode]')?.forEach((btn) => {
    addManagedListener(btn, 'click', () => notifyLearnAction('alt-mode-toggled'));
  });
  addManagedListener(document.getElementById?.('socViewAllBtn'), 'click', () => notifyLearnAction('socrates-opened'));
  addManagedListener(document.getElementById?.('dvRange'), 'input', () => notifyLearnAction('dv-changed'));
  addManagedListener(document.getElementById?.('dvDir'), 'change', () => notifyLearnAction('dir-changed'));
  addManagedListener(document.getElementById?.('runManeuverBtn'), 'click', () => notifyLearnAction('maneuver-run'));
  for (const id of ['susPmdRule', 'susCadence', 'susFrag', 'susAdr']) {
    addManagedListener(document.getElementById?.(id), 'input', () => notifyLearnAction('scenario-adjusted'));
    addManagedListener(document.getElementById?.(id), 'change', () => notifyLearnAction('scenario-adjusted'));
  }
  document.querySelectorAll?.('[data-sus-preset]')?.forEach((b) => {
    addManagedListener(b, 'click', () => notifyLearnAction('scenario-adjusted'));
  });
}

export function cleanupExploreAndUnderstand() {
  if (interactionDebounceTimer) {
    clearTimeout(interactionDebounceTimer);
    interactionDebounceTimer = null;
  }
  clearPulseHighlight();
  clearMissionHighlight();
  if (pendingAiTriggerObserver) {
    try { pendingAiTriggerObserver.disconnect(); } catch {}
    pendingAiTriggerObserver = null;
  }
  if (unsubscribeStore) {
    try { unsubscribeStore(); } catch {}
    unsubscribeStore = null;
  }
  if (keydownHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('keydown', keydownHandler);
    keydownHandler = null;
  }
  while (BOUND_LISTENER_CLEANUPS.length) {
    const fn = BOUND_LISTENER_CLEANUPS.pop();
    try { fn(); } catch {}
  }
  if (companionStateUnsub) {
    try { companionStateUnsub(); } catch {}
    companionStateUnsub = null;
  }
  resetIntelligenceState();
  companionLiveEl = null;
  companionMissionProgress = null;
  if (inviteCanvasObserver) {
    try { inviteCanvasObserver.disconnect(); } catch {}
    inviteCanvasObserver = null;
  }
  for (const node of [guidanceBarEl, missionCardEl, drawerEl, modeToggleBtn, companionLauncherEl, learnInviteEl]) {
    try { node?.remove?.(); } catch {}
  }
  guidanceBarEl = null;
  missionCardEl = null;
  drawerEl = null;
  drawerBodyEl = null;
  drawerTitleEl = null;
  modeToggleBtn = null;
  companionLauncherEl = null;
  learnInviteEl = null;
  initialized = false;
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
  try {
    if (typeof document !== 'undefined' && document.documentElement?.setAttribute) {
      document.documentElement.setAttribute('data-eu-module', currentModule);
    }
  } catch {}
  lastEventName = 'init';
  lastEventDetail = {};
  challengeOverrideId = null;
  challengeFeedback = null;

  applyRootModeAttribute(learnStore.isLearnMode());
  mountTopbarToggle();
  attachModuleExplainTriggers();
  mountGuidanceStrip();
  mountMissionCard();
  mountLearnInvite();
  bindPassiveDomActions();
  if (!companionStateUnsub) {
    companionStateUnsub = subscribeIntelligenceState(() => refreshCompanionUi());
  }

  companionMissionProgress = companionMissionProgressOf(learnStore.snapshot());
  unsubscribeStore = learnStore.subscribe((snap) => {
    applyRootModeAttribute(snap.learnEnabled);
    if (modeToggleBtn) {
      modeToggleBtn.setAttribute('aria-pressed', String(snap.learnEnabled));
      modeToggleBtn.classList.toggle('is-active', snap.learnEnabled);
    }
    renderGuidanceStrip();
    renderMissionCard();
    renderLearnInvite();
    const progress = companionMissionProgressOf(snap);
    if (companionMissionProgress !== null && progress > companionMissionProgress) {
      signalCompanion({ state: COMPANION_STATES.SUCCESS, ttlMs: 2600 });
    }
    companionMissionProgress = progress;
  });

  if (modeToggleBtn) {
    modeToggleBtn.classList.toggle('is-active', learnStore.isLearnMode());
  }

  // Accessible keyboard shortcut: Alt+L toggles Learn mode
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    keydownHandler = (e) => {
      if (e.altKey && (e.key === 'l' || e.key === 'L')) {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        learnStore.toggleLearnMode();
      }
    };
    document.addEventListener('keydown', keydownHandler);
  }
}
