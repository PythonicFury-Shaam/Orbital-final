import { askOrbitalAnalystStream } from './orbital-core.js';
import { AI_LEARNING_PROMPTS, findExplainableTerms } from './learn-content.js';
import { openExplainDrawer, reportLearnInteraction } from './learn-ui.js';
import {
  createIntelligenceCharacter,
  setIntelligenceActivity,
  pulseIntelligence,
  subscribeIntelligenceState,
  getIntelligenceState,
  INTELLIGENCE_LABEL
} from './orbital-intelligence.js';

const INTELLIGENCE_CONTEXT_LABELS = Object.freeze({
  visualiser: '3D Visualiser',
  object: 'Object Inspector',
  traffic: 'Traffic Analysis',
  conjunction: 'Conjunction Analysis',
  trajectory: 'Trajectory Lab',
  lab: 'Trajectory Lab',
  observatory: 'Data Observatory',
  sustainability: 'Sustainability Observatory'
});

function appendFormattedText(container, text) {
  container.replaceChildren();
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let currentList = null;

  const appendInline = (parent, line) => {
    // Safe inline bold parser using DOM text nodes only (never innerHTML)
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        parent.append(strong);
      } else if (part) {
        parent.append(document.createTextNode(part));
      }
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      currentList = null;
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      currentList = null;
      const heading = document.createElement('h4');
      heading.className = 'ai-subheading';
      heading.textContent = line.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '');
      container.append(heading);
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      if (!currentList) {
        currentList = document.createElement('ul');
        currentList.className = 'ai-list';
        container.append(currentList);
      }
      const li = document.createElement('li');
      appendInline(li, line.replace(/^[-*•]\s+/, ''));
      currentList.append(li);
      continue;
    }
    currentList = null;
    const p = document.createElement('p');
    p.className = 'ai-paragraph';
    appendInline(p, line);
    container.append(p);
  }
}

function envBadgeMeta(env) {
  if (env === 'exploratory') return { label: 'EXPLORATORY MODEL', cls: 'env-exploratory' };
  if (env === 'mixed') return { label: 'MIXED EVIDENCE', cls: 'env-mixed' };
  return { label: 'OBSERVED DATA', cls: 'env-observed' };
}

export function mountAiAnalyst(container, {
  title = 'AI Orbital Analyst',
  subtitle = 'GROUNDED IN CURRENT DATA',
  mode = 'general',
  modes = null,
  environment = 'observed',
  presets = [],
  getContext = () => null,
  onAnalysisComplete = null
} = {}) {
  if (!container) return null;
  container.classList.add('ai-analyst-card');
  container.replaceChildren();

  const normalizedModes = Array.isArray(modes) && modes.length
    ? modes.map((m) => ({
      key: m.key || mode,
      label: m.label || m.key || mode,
      env: m.env || environment,
      presets: Array.isArray(m.presets) ? m.presets : presets
    }))
    : [{ key: mode, label: subtitle, env: environment, presets }];

  let activeModeObj = normalizedModes[0];

  const header = document.createElement('div');
  header.className = 'card-heading ai-card-heading';
  const h2 = document.createElement('h2');
  h2.textContent = title;
  const tagGroup = document.createElement('div');
  tagGroup.className = 'ai-tag-group';
  const envBadge = document.createElement('span');
  const tag = document.createElement('span');
  tag.className = 'small-status';
  tag.textContent = subtitle;
  tagGroup.append(envBadge, tag);
  header.append(h2, tagGroup);

  const syncEnvBadge = (envKey) => {
    const meta = envBadgeMeta(envKey);
    envBadge.className = `ai-env-badge ${meta.cls}`;
    envBadge.textContent = meta.label;
  };
  syncEnvBadge(activeModeObj.env || environment);

  const disclaimer = document.createElement('p');
  disclaimer.className = 'field-note ai-disclaimer';
  disclaimer.textContent = 'Interprets only the catalogue records, reported screenings, and simulation metrics shown here. Never computes or replaces SGP4 ephemerides, covariance, or collision probabilities.';

  const modeBar = document.createElement('div');
  modeBar.className = 'ai-mode-bar';
  modeBar.setAttribute('role', 'tablist');
  modeBar.setAttribute('aria-label', 'AI analysis mode');

  const presetRow = document.createElement('div');
  presetRow.className = 'ai-presets';

  const form = document.createElement('form');
  form.className = 'ai-form';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'select-control ai-input';
  input.maxLength = 500;
  input.placeholder = 'Ask about the selected object, congestion, or assumptions…';
  input.setAttribute('aria-label', 'Ask the AI Orbital Analyst');

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'primary-button ai-submit';
  submitBtn.textContent = 'ANALYSE';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'cr-btn ai-cancel-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.hidden = true;

  form.append(input, submitBtn, cancelBtn);

  const statusRow = document.createElement('div');
  statusRow.className = 'ai-status-row';

  const statusLine = document.createElement('p');
  statusLine.className = 'field-note ai-status';
  statusLine.setAttribute('role', 'status');
  statusLine.setAttribute('aria-live', 'polite');

  const actionGroup = document.createElement('div');
  actionGroup.className = 'ai-action-group';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'cr-btn cr-btn-sm ai-copy-btn';
  copyBtn.textContent = 'Copy Analysis';
  copyBtn.hidden = true;

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'cr-btn cr-btn-sm ai-retry-btn';
  retryBtn.textContent = 'Retry';
  retryBtn.hidden = true;

  actionGroup.append(copyBtn, retryBtn);
  statusRow.append(statusLine, actionGroup);

  const output = document.createElement('div');
  output.className = 'ai-output';
  output.setAttribute('aria-live', 'polite');
  output.hidden = true;

  // Learn-mode only: beginner guide + better scientific question starters
  const learnGuide = document.createElement('div');
  learnGuide.className = 'eu-ai-guide';
  const learnGuideTitle = document.createElement('span');
  learnGuideTitle.className = 'eu-kicker';
  learnGuideTitle.textContent = 'ASK LIKE A SCIENTIST · LEARN MODE';
  const learnGuideNote = document.createElement('p');
  learnGuideNote.className = 'eu-ai-guide-text';
  learnGuideNote.textContent = 'The AI reads only the real snapshot shown on this page—it never computes new trajectories or collision probabilities. Curated Explore & Understand lessons work even if AI is offline.';
  const learnPromptRow = document.createElement('div');
  learnPromptRow.className = 'eu-ai-prompt-row';
  const baseLearnModule = (() => {
    const k = String(mode || normalizedModes[0]?.key || '').toLowerCase();
    if (k.includes('traffic') || k.includes('conjunction')) return 'traffic';
    if (k.includes('trajectory') || k.includes('lab')) return 'trajectory';
    if (k.includes('observatory')) return 'observatory';
    if (k.includes('sustainability')) return 'sustainability';
    return 'visualiser';
  })();

  // Shared orbital intelligence band — the same character as the Learn companion,
  // hosted here inside the AI Analyst and synchronised with the real request lifecycle.
  const readContextLabel = () => INTELLIGENCE_CONTEXT_LABELS[resolveLearnModuleKey(activeModeObj.key, baseLearnModule)] || 'this screen';
  let contextLabel = readContextLabel();
  const intelBand = document.createElement('div');
  intelBand.className = 'ai-intel-band';
  intelBand.setAttribute('data-state', getIntelligenceState());
  intelBand.setAttribute('data-ai-phase', 'idle');
  const intelChar = createIntelligenceCharacter(document, { size: 'xl', state: getIntelligenceState() });
  if (intelChar) intelBand.append(intelChar);
  const intelCopy = document.createElement('div');
  intelCopy.className = 'ai-intel-copy';
  const intelKicker = document.createElement('span');
  intelKicker.className = 'eu-kicker';
  intelKicker.textContent = INTELLIGENCE_LABEL;
  const intelStatus = document.createElement('span');
  intelStatus.className = 'ai-intel-status';
  intelStatus.setAttribute('role', 'status');
  intelStatus.setAttribute('aria-live', 'polite');
  intelCopy.append(intelKicker, intelStatus);
  intelBand.append(intelCopy);

  const AI_STATUS_TEXT = Object.freeze({
    idle: () => `Standing by — reads only the ${contextLabel} snapshot on this screen.`,
    thinking: () => `Analysing the ${contextLabel} snapshot…`,
    explaining: () => 'Reading the snapshot — drafting its interpretation…',
    complete: () => 'Analysis complete — its interpretation is shown above.',
    unavailable: () => 'Analyst unavailable — no analysis was produced. Curated lessons still work offline.'
  });
  let aiPhase = 'idle';
  const setAiPhase = (phase) => {
    aiPhase = phase;
    intelBand.setAttribute('data-ai-phase', phase);
    const nextText = (AI_STATUS_TEXT[phase] || AI_STATUS_TEXT.idle)();
    if (intelStatus.textContent !== nextText) intelStatus.textContent = nextText;
  };
  const refreshIntelContext = () => {
    contextLabel = readContextLabel();
    if (!busy) {
      setAiPhase('idle');
      setIntelligenceActivity(null);
    }
  };
  setAiPhase('idle');
  subscribeIntelligenceState((state) => { intelBand.setAttribute('data-state', state); });

  function resolveLearnModuleKey(modeKey, fallbackMode = baseLearnModule) {
    const k = String(modeKey || '').toLowerCase();
    if (k === 'object') return 'object';
    if (k === 'conjunction') return 'conjunction';
    if (k === 'lab') return 'lab';
    if (k.includes('traffic') || k.includes('conjunction')) return 'traffic';
    if (k.includes('trajectory') || k.includes('lab')) return 'trajectory';
    if (k.includes('observatory')) return 'observatory';
    if (k.includes('sustainability')) return 'sustainability';
    if (k === 'visualiser') return 'visualiser';
    if (k === 'general' || k === 'overview') return fallbackMode;
    return fallbackMode;
  }

  let currentLearnModuleKey = resolveLearnModuleKey(activeModeObj.key, baseLearnModule);

  function renderLearnPrompts() {
    currentLearnModuleKey = resolveLearnModuleKey(activeModeObj.key, baseLearnModule);
    const learnPrompts = AI_LEARNING_PROMPTS[currentLearnModuleKey]
      || AI_LEARNING_PROMPTS[baseLearnModule]
      || AI_LEARNING_PROMPTS.visualiser;
    learnPromptRow.replaceChildren();
    learnPrompts.forEach((qText) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'eu-chip-btn';
      chip.textContent = qText;
      chip.addEventListener('click', () => {
        input.value = qText;
        input.focus();
        reportLearnInteraction('ai-interacted', { moduleKey: currentLearnModuleKey });
      });
      learnPromptRow.append(chip);
    });
  }

  renderLearnPrompts();
  learnGuide.append(learnGuideTitle, learnGuideNote, learnPromptRow);

  // Learn-mode only: explainable scientific term chips detected locally in AI answers
  const termChipsWrap = document.createElement('div');
  termChipsWrap.className = 'eu-ai-terms';
  termChipsWrap.hidden = true;

  function renderExplainableTermChips(answerText) {
    termChipsWrap.replaceChildren();
    const terms = findExplainableTerms(answerText, 8);
    if (!terms.length) {
      termChipsWrap.hidden = true;
      return terms;
    }
    const lbl = document.createElement('span');
    lbl.className = 'eu-kicker';
    lbl.textContent = 'EXPLAIN TERMS IN THIS ANSWER:';
    termChipsWrap.append(lbl);
    const list = document.createElement('div');
    list.className = 'eu-rel-chips';
    terms.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'eu-chip-btn';
      btn.textContent = t.title;
      btn.addEventListener('click', () => openExplainDrawer(t.conceptId, { opener: btn }));
      list.append(btn);
    });
    termChipsWrap.append(list);
    termChipsWrap.hidden = false;
    return terms;
  }

  const evidenceDetails = document.createElement('details');
  evidenceDetails.className = 'ai-evidence';
  evidenceDetails.hidden = true;
  const evidenceSummary = document.createElement('summary');
  evidenceSummary.textContent = 'Evidence Snapshot Sent to Analyst';
  const evidenceNote = document.createElement('p');
  evidenceNote.className = 'field-note ai-evidence-note';
  evidenceNote.textContent = 'Exact input context and server provenance flags passed into the analyst prompt. This is an input transparency view, not an independent external fact-check.';
  const evidencePre = document.createElement('pre');
  evidencePre.className = 'ai-evidence-pre';
  evidenceDetails.append(evidenceSummary, evidenceNote, evidencePre);

  let busy = false;
  let activeController = null;
  let lastRequest = null;
  let lastAnalysis = null;

  function renderPresets(list) {
    presetRow.replaceChildren();
    const items = Array.isArray(list) ? list : [];
    presetRow.hidden = items.length === 0;
    items.forEach((preset) => {
      const item = typeof preset === 'string'
        ? { label: preset, question: preset, mode: activeModeObj.key }
        : preset;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-preset-btn';
      btn.textContent = item.label;
      btn.disabled = busy;
      btn.addEventListener('click', () => {
        input.value = item.question;
        runQuestion(item.question, item.mode || activeModeObj.key);
      });
      presetRow.append(btn);
    });
  }

  function renderModeTabs() {
    modeBar.replaceChildren();
    if (normalizedModes.length <= 1) {
      modeBar.hidden = true;
      return;
    }
    modeBar.hidden = false;
    normalizedModes.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-mode-btn';
      btn.setAttribute('role', 'tab');
      const isSelected = m.key === activeModeObj.key;
      btn.setAttribute('aria-selected', String(isSelected));
      if (isSelected) btn.classList.add('is-active');
      btn.textContent = m.label;
      btn.disabled = busy;
      btn.addEventListener('click', () => {
        activeModeObj = m;
        syncEnvBadge(m.env || environment);
        renderModeTabs();
        renderPresets(m.presets);
        renderLearnPrompts();
        refreshIntelContext();
      });
      modeBar.append(btn);
    });
  }

  function setBusyState(isBusy) {
    busy = isBusy;
    submitBtn.disabled = isBusy;
    form.setAttribute('aria-busy', String(isBusy));
    output.setAttribute('aria-busy', String(isBusy));
    cancelBtn.hidden = !isBusy;
    presetRow.querySelectorAll('button').forEach((b) => { b.disabled = isBusy; });
    modeBar.querySelectorAll('button').forEach((b) => { b.disabled = isBusy; });
  }

  function formatSec(ms) {
    return Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)}s` : '—';
  }

  function updateEvidenceView(context, modeKey, provenance) {
    const payload = {
      mode: modeKey,
      environment: provenance?.environment || activeModeObj.env || environment,
      serverProvenance: provenance || 'Not yet returned by server (request pending or unavailable).',
      clientContext: context || null
    };
    evidencePre.textContent = JSON.stringify(payload, null, 2);
    evidenceDetails.hidden = false;
  }

  async function runQuestion(questionText, overrideMode = activeModeObj.key) {
    const q = String(questionText || '').trim();
    if (!q || busy) return;

    lastRequest = { question: q, mode: overrideMode };
    retryBtn.hidden = true;
    copyBtn.hidden = true;
    setBusyState(true);
    setAiPhase('thinking');
    setIntelligenceActivity('thinking');
    statusLine.setAttribute('role', 'status');
    statusLine.classList.remove('error');
    statusLine.textContent = 'Preparing context & connecting to analyst…';
    output.hidden = true;
    output.replaceChildren();

    activeController = new AbortController();
    termChipsWrap.hidden = true;
    reportLearnInteraction('ai-interacted', { moduleKey: currentLearnModuleKey });
    let streamMeta = null;
    let receivedAny = false;
    const context = typeof getContext === 'function' ? getContext() : null;
    updateEvidenceView(context, overrideMode, null);

    try {
      const result = await askOrbitalAnalystStream({
        mode: overrideMode,
        question: q,
        context,
        signal: activeController.signal,
        onMeta: (meta) => {
          streamMeta = meta || {};
          if (streamMeta.provenance) {
            updateEvidenceView(context, overrideMode, streamMeta.provenance);
          }
          if (!receivedAny) {
            statusLine.textContent = `Generating response (${streamMeta.model || 'analyst'})…`;
          }
        },
        onDelta: (_chunk, accumulated) => {
          if (!receivedAny) {
            receivedAny = true;
            setAiPhase('explaining');
            setIntelligenceActivity('explaining');
            output.hidden = false;
            statusLine.textContent = 'Streaming answer…';
          }
          const nearBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 64;
          appendFormattedText(output, accumulated);
          if (nearBottom) {
            output.scrollTop = output.scrollHeight;
          }
        }
      });

      const finalProvenance = result.provenance || streamMeta?.provenance || null;
      updateEvidenceView(context, overrideMode, finalProvenance);

      output.hidden = false;
      appendFormattedText(output, result.answer);
      const matchedTerms = renderExplainableTermChips(result.answer);
      reportLearnInteraction('ai-answer-received', { terms: matchedTerms });
      setAiPhase('complete');
      pulseIntelligence('success', 1800);
      copyBtn.hidden = false;

      lastAnalysis = {
        question: q,
        mode: overrideMode,
        answer: result.answer,
        model: result.model || streamMeta?.model || 'analyst',
        source: result.source || streamMeta?.source || 'platform',
        dataState: result.dataState || streamMeta?.dataState || null,
        provenance: finalProvenance,
        generatedAt: result.generatedAt || new Date().toISOString()
      };
      if (typeof onAnalysisComplete === 'function') {
        onAnalysisComplete(lastAnalysis);
      }

      const stamp = lastAnalysis.generatedAt ? lastAnalysis.generatedAt.slice(11, 16) + ' UTC' : '';
      const timings = [];
      if (Number.isFinite(result.firstTokenMs)) timings.push(`First token ${formatSec(result.firstTokenMs)}`);
      if (Number.isFinite(result.totalMs)) timings.push(`Total ${formatSec(result.totalMs)}`);
      const parts = [
        `Grounded in ${lastAnalysis.source} data`,
        result.streamed === false ? 'Standard response' : null,
        ...timings,
        lastAnalysis.model,
        stamp || null
      ].filter(Boolean);
      statusLine.textContent = parts.join(' · ');
    } catch (error) {
      if (error?.name === 'AbortError' || activeController?.signal?.aborted) {
        statusLine.setAttribute('role', 'status');
        statusLine.classList.remove('error');
        statusLine.textContent = receivedAny
          ? 'Generation cancelled — partial response retained above.'
          : 'Generation cancelled.';
        setAiPhase('idle');
        setIntelligenceActivity(null);
        retryBtn.hidden = false;
      } else {
        if (!receivedAny) output.hidden = true;
        statusLine.setAttribute('role', 'alert');
        statusLine.classList.add('error');
        if (error?.code === 'KEY_MISSING') {
          statusLine.textContent = 'AI Orbital Analyst is currently unavailable: GEMINI_API_KEY is not configured on the server. All orbital data, screening, modelling, and Explore & Understand learning tools remain active.';
        } else if (error?.code === 'RATE_LIMIT' && Number.isFinite(error?.retryAfterSeconds)) {
          statusLine.textContent = `${error instanceof Error ? error.message : 'AI rate limit reached upstream.'} Suggested wait: ~${Math.round(error.retryAfterSeconds)}s.`;
        } else {
          statusLine.textContent = error instanceof Error ? error.message : 'Unable to reach AI analyst.';
        }
        reportLearnInteraction('ai-unavailable', { code: error?.code || 'UNAVAILABLE' });
        setAiPhase('unavailable');
        setIntelligenceActivity('unavailable');
        const canRetry = error?.code !== 'KEY_MISSING' && error?.retryable === true;
        retryBtn.hidden = !canRetry;
      }
    } finally {
      activeController = null;
      setBusyState(false);
    }
  }

  copyBtn.addEventListener('click', async () => {
    if (!lastAnalysis?.answer) return;
    try {
      await navigator.clipboard.writeText(lastAnalysis.answer);
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Copied';
      setTimeout(() => { copyBtn.textContent = prev; }, 1600);
    } catch {
      statusLine.textContent = 'Clipboard unavailable in this browser context.';
    }
  });

  cancelBtn.addEventListener('click', () => {
    if (activeController) activeController.abort();
  });

  retryBtn.addEventListener('click', () => {
    if (lastRequest) runQuestion(lastRequest.question, lastRequest.mode);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    runQuestion(input.value, activeModeObj.key);
  });

  renderModeTabs();
  renderPresets(activeModeObj.presets);

  container.append(intelBand, header, disclaimer, learnGuide);
  if (normalizedModes.length > 1) container.append(modeBar);
  container.append(presetRow, form, statusRow, output, termChipsWrap, evidenceDetails);

  return {
    runQuestion,
    setMode: (key) => {
      const found = normalizedModes.find((m) => m.key === key);
      if (!found) return;
      activeModeObj = found;
      syncEnvBadge(found.env || environment);
      renderModeTabs();
      renderPresets(found.presets);
      renderLearnPrompts();
      refreshIntelContext();
    },
    getLastAnalysis: () => lastAnalysis,
    cancel: () => activeController?.abort()
  };
}
