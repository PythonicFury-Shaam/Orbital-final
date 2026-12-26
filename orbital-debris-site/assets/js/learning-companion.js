/* ORBITAL — Explore & Understand: the shared orbital intelligence ("Kepler").
 *
 * The character itself (luminous core, orbital rings, particles) lives in
 * orbital-intelligence.js, shared by the Learn dock, the invitation preview and
 * the AI Analyst. This file keeps the learning-side state mapping, labels and
 * the first-visit invitation helpers — no network calls, no backend.
 */

import {
  INTELLIGENCE_STATES,
  INTELLIGENCE_STATE_LIST,
  INTELLIGENCE_NAME,
  isValidIntelligenceState,
  createIntelligenceCharacter,
  applyIntelligenceState
} from './orbital-intelligence.js';

export const COMPANION_NAME = INTELLIGENCE_NAME;

export const COMPANION_STATES = Object.freeze({
  IDLE: 'idle',
  ATTENTION: 'attention',
  EXPLAINING: 'explaining',
  THINKING: 'thinking',
  SUCCESS: 'success',
  CONCERN: 'concern',
  UNAVAILABLE: 'unavailable'
});

export const COMPANION_STATE_LABELS = Object.freeze({
  idle: 'standing by',
  attention: 'a relevant learning moment is nearby',
  explaining: 'explaining this view',
  thinking: 'thinking',
  success: 'learning progress recorded',
  concern: 'scientific caveat to notice',
  unavailable: 'service or data source unavailable'
});

export function isCompanionState(value) {
  return INTELLIGENCE_STATE_LIST.includes(value);
}

/**
 * Transient signals raised by learning events (state + how long it lingers).
 * 'ai-interacted' covers both a prompt picked and a request being sent, so it
 * maps to THINKING; the answer/unavailable events end it.
 */
export const COMPANION_EVENT_SIGNALS = Object.freeze({
  'ai-interacted': Object.freeze({ state: COMPANION_STATES.THINKING, ttlMs: 1800 }),
  'ai-answer-received': Object.freeze({ state: COMPANION_STATES.EXPLAINING, ttlMs: 1500 }),
  'ai-unavailable': Object.freeze({ state: COMPANION_STATES.UNAVAILABLE, ttlMs: 3200 }),
  'catalogue-unavailable': Object.freeze({ state: COMPANION_STATES.UNAVAILABLE, ttlMs: 3200 })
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
 * shared state store and take priority). No event is sticky here: the base
 * state only reflects whether the companion is showing an explanation now.
 */
export function deriveCompanionState(input = {}) {
  const s = input && typeof input === 'object' ? input : {};
  if (isValidIntelligenceState(s.transient)) return s.transient;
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
  kicker: 'FIRST TIME IN ORBIT?',
  title: 'New to ORBITAL?',
  body: "Discover how to explore Earth's orbital environment.",
  accept: 'Learn as You Explore →',
  dismiss: 'Dismiss'
});

/**
 * Build the shared intelligence character (kept under the historical name so
 * existing callers keep working). Delegates to the shared module so every host
 * — Learn dock, panel, invitation, AI Analyst — renders the same intelligence.
 */
export function createCompanionAvatar(doc, { state = INTELLIGENCE_STATES.IDLE, size = 'md' } = {}) {
  return createIntelligenceCharacter(doc, { state, size });
}

/** Update an existing character element in place. */
export function setCompanionAvatarState(avatarEl, state) {
  applyIntelligenceState(avatarEl, state);
}
