/* ORBITAL — Explore & Understand: the animated learning companion ("Kepler").
 *
 * Kepler is an original animated orbital character: a circular, clock-dial face
 * with expressive eyes and brows, a talking mouth, a satellite orbiting on its
 * arm, and six animation states driven by the learning events the site already
 * reports. It does not add a chatbot, a backend or any network call.
 *
 * Pure parts (state derivation, labels, invite decision) are DOM-free and
 * unit-testable. `createCompanionAvatar` builds the SVG with safe DOM calls.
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

/**
 * Learning is strictly opt-in. The first-visit invitation is shown only when:
 *  - learning is not active,
 *  - the visitor has not dismissed the invitation,
 *  - the visitor has never chosen a learning mode (never toggled learning on/off).
 * Dismissing the invitation never activates learning and is remembered.
 */
export function shouldShowLearnInvite(input = {}) {
  const s = input && typeof input === 'object' ? input : {};
  return !s.learnEnabled && !s.inviteDismissed && !s.hasChosenMode;
}

export const LEARN_INVITE_COPY = Object.freeze({
  title: 'New to ORBITAL?',
  body: 'Discover the platform as you explore with Learn as You Explore.',
  accept: 'Learn as You Explore',
  dismiss: 'Dismiss'
});

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    node.setAttribute(k, String(v));
  }
  return node;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** Build the twelve clock-dial tick marks (four longer hour ticks) around the face. */
function buildDialTicks(doc, cx, cy) {
  const group = svgNode(doc, 'g', { class: 'kc-ticks' });
  for (let i = 0; i < 12; i += 1) {
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    const major = i % 3 === 0;
    const rOut = 36;
    const rIn = major ? 31.4 : 33.2;
    group.append(svgNode(doc, 'line', {
      x1: round2(cx + Math.cos(angle) * rIn),
      y1: round2(cy + Math.sin(angle) * rIn),
      x2: round2(cx + Math.cos(angle) * rOut),
      y2: round2(cy + Math.sin(angle) * rOut),
      class: major ? 'kc-tick kc-tick-major' : 'kc-tick'
    }));
  }
  return group;
}

/** One eye: bright eye shape, pupil, catch-light. */
function buildEye(doc, cls, cx, cy) {
  const g = svgNode(doc, 'g', { class: `kc-eye ${cls}` });
  g.append(
    svgNode(doc, 'ellipse', { cx, cy, rx: 4.6, ry: 5.6, class: 'kc-eye-white' }),
    svgNode(doc, 'circle', { cx, cy: cy + 0.9, r: 2.5, class: 'kc-pupil' }),
    svgNode(doc, 'circle', { cx: cx - 1.1, cy: cy - 1.1, r: 0.85, class: 'kc-eye-glint' })
  );
  return g;
}

/**
 * Build the animated companion character.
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
    viewBox: '0 0 96 96',
    class: 'kc-avatar-svg',
    focusable: 'false'
  });

  const cx = 48;
  const cy = 48;

  // Soft halo, orbit path and the expanding attention/concern ping ring.
  svg.append(
    svgNode(d, 'circle', { cx, cy, r: 45, class: 'kc-halo' }),
    svgNode(d, 'circle', { cx, cy, r: 42, class: 'kc-orbit-path' }),
    svgNode(d, 'circle', { cx, cy, r: 38, class: 'kc-ping' })
  );

  // Orbiting satellite on its rotating arm (the "second hand").
  const arm = svgNode(d, 'g', { class: 'kc-orbit-arm' });
  arm.append(
    svgNode(d, 'circle', { cx, cy: 6, r: 3.4, class: 'kc-moon-glow' }),
    svgNode(d, 'circle', { cx, cy: 6, r: 2.1, class: 'kc-moon' })
  );
  svg.append(arm);

  // Clock-dial rim + face disc.
  svg.append(
    svgNode(d, 'circle', { cx, cy, r: 30, class: 'kc-face' }),
    svgNode(d, 'circle', { cx, cy, r: 30, class: 'kc-face-rim' }),
    svgNode(d, 'circle', { cx, cy, r: 26.2, class: 'kc-face-inner' })
  );
  svg.append(buildDialTicks(d, cx, cy));

  // Cheeks (very subtle).
  svg.append(
    svgNode(d, 'circle', { cx: 30, cy: 55.5, r: 2.2, class: 'kc-cheek' }),
    svgNode(d, 'circle', { cx: 66, cy: 55.5, r: 2.2, class: 'kc-cheek' })
  );

  // Eyes: open pair (idle/attention/explaining/thinking/concern) and happy arcs (success).
  const eyes = svgNode(d, 'g', { class: 'kc-eyes' });
  eyes.append(buildEye(d, 'kc-eye-left', 39.5, 47.5), buildEye(d, 'kc-eye-right', 56.5, 47.5));
  svg.append(eyes);

  const happy = svgNode(d, 'g', { class: 'kc-eyes-happy' });
  happy.append(
    svgNode(d, 'path', { d: 'M33.5 49 q6 -7 12 0', class: 'kc-eye-arc' }),
    svgNode(d, 'path', { d: 'M50.5 49 q6 -7 12 0', class: 'kc-eye-arc' })
  );
  svg.append(happy);

  // Brows.
  const brows = svgNode(d, 'g', { class: 'kc-brows' });
  brows.append(
    svgNode(d, 'path', { d: 'M34 39.4 L44 38', class: 'kc-brow kc-brow-left' }),
    svgNode(d, 'path', { d: 'M52 38 L62 39.4', class: 'kc-brow kc-brow-right' })
  );
  svg.append(brows);

  // Mouth shapes — CSS reveals only the one belonging to the active state.
  const mouths = svgNode(d, 'g', { class: 'kc-mouths' });
  mouths.append(
    svgNode(d, 'path', { d: 'M41 56.5 Q48 62.5 55 56.5', class: 'kc-mouth kc-mouth-smile' }),
    svgNode(d, 'path', { d: 'M41.5 55.6 Q48 64 54.5 55.6 Q48 57.6 41.5 55.6 Z', class: 'kc-mouth kc-mouth-open' }),
    svgNode(d, 'path', { d: 'M43 58.4 H53', class: 'kc-mouth kc-mouth-flat' }),
    svgNode(d, 'path', { d: 'M40 55.2 Q48 64.5 56 55.2', class: 'kc-mouth kc-mouth-grin' }),
    svgNode(d, 'ellipse', { cx: 48, cy: 58.4, rx: 2.6, ry: 3, class: 'kc-mouth kc-mouth-small' }),
    svgNode(d, 'path', { d: 'M42.5 59.4 Q48 56.4 53.5 59.4', class: 'kc-mouth kc-mouth-worry' })
  );
  svg.append(mouths);

  wrap.append(svg);
  return wrap;
}

/** Update an existing avatar element in place (cheap — used on state changes). */
export function setCompanionAvatarState(avatarEl, state) {
  if (!avatarEl || typeof avatarEl.setAttribute !== 'function') return;
  const safeState = isCompanionState(state) ? state : COMPANION_STATES.IDLE;
  avatarEl.setAttribute('data-state', safeState);
}
