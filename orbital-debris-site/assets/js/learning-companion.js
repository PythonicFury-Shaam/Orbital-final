/* ORBITAL — Explore & Understand: the animated learning companion ("Kepler").
 *
 * Kepler is the visual identity of the existing Explore & Understand companion:
 * a small orbital nucleus with a slow satellite orbit. It reacts to the
 * learning events the site already reports — it does not add a chatbot, a
 * backend or any network call.
 *
 * Pure parts (state derivation, labels) are DOM-free and unit-testable.
 * `createCompanionAvatar` builds the SVG with safe DOM calls only.
 */

export const COMPANION_NAME = 'Kepler';

export const COMPANION_STATES = Object.freeze({
  IDLE: 'idle',
  ATTENTION: 'attention',
  EXPLAINING: 'explaining',
  THINKING: 'thinking',
  SUCCESS: 'success',
  CONCERN: 'concern'
});

export const COMPANION_STATE_LABELS = Object.freeze({
  idle: 'standing by',
  attention: 'a relevant learning moment is nearby',
  explaining: 'explaining this view',
  thinking: 'thinking',
  success: 'learning progress recorded',
  concern: 'scientific caveat to notice'
});

const STATE_SET = new Set(Object.values(COMPANION_STATES));

export function isCompanionState(value) {
  return STATE_SET.has(value);
}

/**
 * Transient signals raised by learning events (state + how long it lingers).
 * 'ai-interacted' covers both a prompt picked and a request being sent, so it
 * maps to THINKING; the answer/unavailable events end it.
 */
export const COMPANION_EVENT_SIGNALS = Object.freeze({
  'ai-interacted': Object.freeze({ state: COMPANION_STATES.THINKING, ttlMs: 1800 }),
  'ai-answer-received': Object.freeze({ state: COMPANION_STATES.ATTENTION, ttlMs: 1800 }),
  'ai-unavailable': Object.freeze({ state: COMPANION_STATES.CONCERN, ttlMs: 3200 }),
  'catalogue-unavailable': Object.freeze({ state: COMPANION_STATES.CONCERN, ttlMs: 3200 })
});

/**
 * Pick the fleeting signal a learning event should raise, if any.
 * - mission progress always earns SUCCESS
 * - system-limit teaching moments earn CONCERN
 * - when proactive hints are on, other interactions earn ATTENTION
 */
export function companionSignalForEvent(event, { missionAdvanced = false, evidenceTag = null, proactive = true } = {}) {
  if (missionAdvanced) return { state: COMPANION_STATES.SUCCESS, ttlMs: 2600 };
  const direct = COMPANION_EVENT_SIGNALS[String(event || '')];
  if (direct) return direct;
  if (evidenceTag === 'System Limit') return { state: COMPANION_STATES.CONCERN, ttlMs: 2600 };
  if (!proactive) return null;
  if (!event || event === 'init' || event === 'ai-interacted') return null;
  return { state: COMPANION_STATES.ATTENTION, ttlMs: 1600 };
}

/** Signal for a knowledge-check answer (correct = progress, otherwise a nudge). */
export function companionSignalForAnswer(isCorrect) {
  return isCorrect
    ? { state: COMPANION_STATES.SUCCESS, ttlMs: 2400 }
    : { state: COMPANION_STATES.ATTENTION, ttlMs: 1800 };
}

/**
 * Choose the companion's resting state (transient signals are handled by the
 * caller and take priority). No event is sticky here: the base state only
 * reflects whether the companion is showing an explanation right now.
 */
export function deriveCompanionState(input = {}) {
  const s = input && typeof input === 'object' ? input : {};
  if (isCompanionState(s.transient)) return s.transient;
  if (s.drawerOpen) return COMPANION_STATES.EXPLAINING;
  if (s.panelOpen && s.mode === 'explain') return COMPANION_STATES.EXPLAINING;
  return COMPANION_STATES.IDLE;
}

/** Short status sentence for aria-live announcements and tooltips. */
export function companionStatusText(state, name = COMPANION_NAME) {
  const safe = isCompanionState(state) ? state : COMPANION_STATES.IDLE;
  return `${name} — ${COMPANION_STATE_LABELS[safe]}`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Build the animated companion emblem.
 * Returns a span.kc-avatar[data-state=…] whose inner SVG is decoration only
 * (aria-hidden) — the text around it carries the accessible state.
 *
 * Graceful when document.createElementNS is unavailable (e.g. minimal DOMs):
 * a plain styled span with the same data-state is returned.
 */
export function createCompanionAvatar(doc, { state = COMPANION_STATES.IDLE, size = 'md' } = {}) {
  const safeState = isCompanionState(state) ? state : COMPANION_STATES.IDLE;
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (!d || typeof d.createElement !== 'function') return null;

  const wrap = d.createElement('span');
  wrap.className = `kc-avatar kc-avatar-${size}`;
  wrap.setAttribute('data-state', safeState);
  wrap.setAttribute('aria-hidden', 'true');

  if (typeof d.createElementNS !== 'function') return wrap;

  const svg = svgNode(d, 'svg', {
    viewBox: '0 0 64 64',
    class: 'kc-avatar-svg',
    focusable: 'false'
  });

  // Soft halo + orbital track + attention ping ring
  svg.append(
    svgNode(d, 'circle', { cx: 32, cy: 32, r: 27, class: 'kc-halo' }),
    svgNode(d, 'circle', { cx: 32, cy: 32, r: 24, class: 'kc-ring' }),
    svgNode(d, 'circle', { cx: 32, cy: 32, r: 13, class: 'kc-ping' })
  );

  // Orbiting satellite on its own rotating arm
  const arm = svgNode(d, 'g', { class: 'kc-orbit-arm' });
  arm.append(svgNode(d, 'circle', { cx: 32, cy: 8, r: 2.4, class: 'kc-moon' }));
  svg.append(arm);

  // Nucleus (the companion's core)
  const nucleus = svgNode(d, 'g', { class: 'kc-nucleus' });
  nucleus.append(
    svgNode(d, 'circle', { cx: 32, cy: 32, r: 12, class: 'kc-core' }),
    svgNode(d, 'circle', { cx: 27.6, cy: 27.4, r: 4.2, class: 'kc-core-shine' })
  );
  svg.append(nucleus);

  // State glyphs — one group per transient state; CSS shows only the active one.
  const glyphs = svgNode(d, 'g', { class: 'kc-glyphs' });

  const gAttention = svgNode(d, 'g', { class: 'kc-glyph kc-glyph-attention' });
  gAttention.append(svgNode(d, 'path', {
    d: 'M32 23.4l1.9 5.7 5.7 1.9-5.7 1.9L32 38.6l-1.9-5.7-5.7-1.9 5.7-1.9z',
    class: 'kc-glyph-fill'
  }));
  glyphs.append(gAttention);

  const gExplaining = svgNode(d, 'g', { class: 'kc-glyph kc-glyph-explaining' });
  for (const [i, cx] of [[1, 26.4], [2, 32], [3, 37.6]]) {
    gExplaining.append(svgNode(d, 'circle', { cx, cy: 32, r: 1.7, class: `kc-dot kc-dot-${i}` }));
  }
  glyphs.append(gExplaining);

  const gSuccess = svgNode(d, 'g', { class: 'kc-glyph kc-glyph-success' });
  gSuccess.append(svgNode(d, 'path', {
    d: 'M26.4 32.4l4 4 7.2-8.2',
    class: 'kc-glyph-stroke'
  }));
  glyphs.append(gSuccess);

  const gConcern = svgNode(d, 'g', { class: 'kc-glyph kc-glyph-concern' });
  gConcern.append(
    svgNode(d, 'path', { d: 'M32 25.2v7.6', class: 'kc-glyph-stroke' }),
    svgNode(d, 'circle', { cx: 32, cy: 37.6, r: 1.4, class: 'kc-glyph-fill' })
  );
  glyphs.append(gConcern);

  svg.append(glyphs);
  wrap.append(svg);
  return wrap;
}

/** Update an existing avatar element in place (cheap — used on state changes). */
export function setCompanionAvatarState(avatarEl, state) {
  if (!avatarEl || typeof avatarEl.setAttribute !== 'function') return;
  const safeState = isCompanionState(state) ? state : COMPANION_STATES.IDLE;
  avatarEl.setAttribute('data-state', safeState);
}
