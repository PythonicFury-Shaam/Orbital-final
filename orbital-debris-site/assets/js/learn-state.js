/* ORBITAL — Explore & Understand: Preference & Mission Progress State Store
 * Uses localStorage with safe in-memory fallback (no login, no backend, no AI dependency).
 */

export const LEARN_MODE_KEY = 'orbital:learnMode';
export const LEARN_LEVEL_KEY = 'orbital:learnLevel';
export const LEARN_MISSION_KEY = 'orbital:learnMission';
export const LEARN_CHECKS_KEY = 'orbital:learnChecks';
export const LEARN_COMPANION_KEY = 'orbital:learnCompanion';
export const LEARN_INVITE_KEY = 'orbital:learnInvite';

const DEFAULT_MISSION_STATE = Object.freeze({
  activeMissionId: null,
  stepIndex: 0,
  completedStepsByMission: {},
  skippedStepsByMission: {},
  completedMissions: [],
  minimized: false
});

const VALID_COMPANION_MODES = new Set(['explain', 'explore', 'discover', 'challenge']);

function getDefaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors (private browsing, sandboxed iframes)
  }
  return null;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function cloneMissionState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const byMission = {};
  if (s.completedStepsByMission && typeof s.completedStepsByMission === 'object') {
    for (const [mid, arr] of Object.entries(s.completedStepsByMission)) {
      if (Array.isArray(arr)) {
        byMission[mid] = Array.from(new Set(arr.map((x) => String(x))));
      }
    }
  }
  const skippedByMission = {};
  if (s.skippedStepsByMission && typeof s.skippedStepsByMission === 'object') {
    for (const [mid, arr] of Object.entries(s.skippedStepsByMission)) {
      if (Array.isArray(arr)) {
        skippedByMission[mid] = Array.from(new Set(arr.map((x) => String(x))));
      }
    }
  }
  return {
    activeMissionId: typeof s.activeMissionId === 'string' && s.activeMissionId ? s.activeMissionId : null,
    stepIndex: Number.isInteger(s.stepIndex) && s.stepIndex >= 0 ? s.stepIndex : 0,
    completedStepsByMission: byMission,
    skippedStepsByMission: skippedByMission,
    completedMissions: Array.isArray(s.completedMissions)
      ? Array.from(new Set(s.completedMissions.map((x) => String(x))))
      : [],
    minimized: Boolean(s.minimized)
  };
}

export function createLearnStore(storageOverride = undefined) {
  const fallback = makeMemoryStorage();
  const resolveStorage = () => {
    if (storageOverride !== undefined) return storageOverride || fallback;
    return getDefaultStorage() || fallback;
  };
  const listeners = new Set();

  const readStr = (key) => {
    try { return resolveStorage().getItem(key); } catch { return null; }
  };
  const writeStr = (key, val) => {
    try { resolveStorage().setItem(key, String(val)); } catch {}
  };

  const getMode = () => (readStr(LEARN_MODE_KEY) === 'learn' ? 'learn' : 'explore');
  const isLearnMode = () => getMode() === 'learn';

  const getExplainLevel = () => {
    const n = Number(readStr(LEARN_LEVEL_KEY));
    if (n === 2 || n === 3) return n;
    return 1;
  };

  const getMissionState = () => {
    const raw = readStr(LEARN_MISSION_KEY);
    if (!raw) return cloneMissionState(DEFAULT_MISSION_STATE);
    try {
      return cloneMissionState(JSON.parse(raw));
    } catch {
      return cloneMissionState(DEFAULT_MISSION_STATE);
    }
  };

  const getChecksMap = () => {
    const raw = readStr(LEARN_CHECKS_KEY);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };

  const defaultCompanionPrefs = () => ({ mode: 'explain', minimized: false, dismissed: false, proactive: true });
  const getCompanionPrefs = () => {
    const raw = readStr(LEARN_COMPANION_KEY);
    if (!raw) return defaultCompanionPrefs();
    try {
      const parsed = JSON.parse(raw);
      const mode = VALID_COMPANION_MODES.has(parsed?.mode) ? parsed.mode : 'explain';
      return {
        mode,
        minimized: Boolean(parsed?.minimized),
        dismissed: Boolean(parsed?.dismissed),
        proactive: parsed?.proactive === false ? false : true
      };
    } catch {
      return defaultCompanionPrefs();
    }
  };

  const getInviteState = () => {
    const raw = readStr(LEARN_INVITE_KEY);
    if (!raw) return { dismissed: false };
    try {
      const parsed = JSON.parse(raw);
      return { dismissed: Boolean(parsed?.dismissed) };
    } catch {
      return { dismissed: false };
    }
  };

  const snapshot = () => ({
    mode: getMode(),
    learnEnabled: isLearnMode(),
    modeChosen: readStr(LEARN_MODE_KEY) !== null,
    explainLevel: getExplainLevel(),
    mission: getMissionState(),
    checks: getChecksMap(),
    companion: getCompanionPrefs(),
    invite: getInviteState()
  });

  const emit = () => {
    const snap = snapshot();
    for (const cb of listeners) {
      try { cb(snap); } catch {}
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent('orbital:learn-change', { detail: snap }));
      } catch {}
    }
    return snap;
  };

  const saveMissionState = (next) => {
    const clean = cloneMissionState(next);
    writeStr(LEARN_MISSION_KEY, JSON.stringify(clean));
    return emit();
  };

  return {
    getMode,
    isLearnMode,
    setLearnMode(enabled) {
      writeStr(LEARN_MODE_KEY, enabled ? 'learn' : 'explore');
      return emit();
    },
    toggleLearnMode() {
      const next = !isLearnMode();
      writeStr(LEARN_MODE_KEY, next ? 'learn' : 'explore');
      return emit();
    },
    getExplainLevel,
    setExplainLevel(level) {
      const n = Number(level);
      const valid = n === 2 || n === 3 ? n : 1;
      writeStr(LEARN_LEVEL_KEY, valid);
      return emit();
    },
    getMissionState,
    startMission(missionId, stepIndex = 0) {
      const cur = getMissionState();
      return saveMissionState({
        ...cur,
        activeMissionId: missionId,
        stepIndex: Math.max(0, Number.isInteger(stepIndex) ? stepIndex : 0),
        minimized: false
      });
    },
    setMissionStep(stepIndex, maxSteps = 5) {
      const cur = getMissionState();
      if (!cur.activeMissionId) return snapshot();
      const clamped = Math.max(0, Math.min(Math.max(0, maxSteps - 1), Number(stepIndex) || 0));
      return saveMissionState({ ...cur, stepIndex: clamped, minimized: false });
    },
    markMissionStepDone(missionId, stepId, totalSteps = 0) {
      const cur = getMissionState();
      const existing = cur.completedStepsByMission[missionId] || [];
      const nextSteps = existing.includes(stepId) ? existing : [...existing, stepId];
      const skipped = (cur.skippedStepsByMission[missionId] || []).filter((id) => id !== stepId);
      const resolvedCount = new Set([...nextSteps, ...skipped]).size;
      const nextCompleted = totalSteps > 0 && resolvedCount >= totalSteps && !cur.completedMissions.includes(missionId)
        ? [...cur.completedMissions, missionId]
        : cur.completedMissions;
      return saveMissionState({
        ...cur,
        completedStepsByMission: {
          ...cur.completedStepsByMission,
          [missionId]: nextSteps
        },
        skippedStepsByMission: {
          ...cur.skippedStepsByMission,
          [missionId]: skipped
        },
        completedMissions: nextCompleted
      });
    },
    skipMissionStep(missionId, stepId, totalSteps = 0) {
      const cur = getMissionState();
      const done = cur.completedStepsByMission[missionId] || [];
      const existingSkipped = cur.skippedStepsByMission[missionId] || [];
      const nextSkipped = (done.includes(stepId) || existingSkipped.includes(stepId))
        ? existingSkipped
        : [...existingSkipped, stepId];
      const resolvedCount = new Set([...done, ...nextSkipped]).size;
      const nextCompleted = totalSteps > 0 && resolvedCount >= totalSteps && !cur.completedMissions.includes(missionId)
        ? [...cur.completedMissions, missionId]
        : cur.completedMissions;
      return saveMissionState({
        ...cur,
        skippedStepsByMission: {
          ...cur.skippedStepsByMission,
          [missionId]: nextSkipped
        },
        completedMissions: nextCompleted
      });
    },
    completeMission(missionId) {
      const cur = getMissionState();
      const nextCompleted = cur.completedMissions.includes(missionId)
        ? cur.completedMissions
        : [...cur.completedMissions, missionId];
      return saveMissionState({ ...cur, completedMissions: nextCompleted });
    },
    exitMission() {
      const cur = getMissionState();
      return saveMissionState({ ...cur, activeMissionId: null, minimized: false });
    },
    setMissionMinimized(minimized) {
      const cur = getMissionState();
      return saveMissionState({ ...cur, minimized: Boolean(minimized) });
    },
    resetMission(missionId) {
      const cur = getMissionState();
      const nextBy = { ...cur.completedStepsByMission };
      const nextSkipped = { ...cur.skippedStepsByMission };
      delete nextBy[missionId];
      delete nextSkipped[missionId];
      return saveMissionState({
        ...cur,
        stepIndex: cur.activeMissionId === missionId ? 0 : cur.stepIndex,
        completedStepsByMission: nextBy,
        skippedStepsByMission: nextSkipped,
        completedMissions: cur.completedMissions.filter((id) => id !== missionId)
      });
    },
    getCheckState(checkId) {
      if (!checkId) return null;
      const map = getChecksMap();
      return map[checkId] || null;
    },
    getCompletedCheckIds() {
      const map = getChecksMap();
      return Object.entries(map).filter(([, v]) => Boolean(v?.answered)).map(([k]) => k);
    },
    recordCheckAnswer(checkId, optionId, isCorrect) {
      if (!checkId) return snapshot();
      const map = getChecksMap();
      const prev = map[checkId] || {};
      map[checkId] = {
        answered: true,
        lastOptionId: String(optionId || ''),
        correct: Boolean(isCorrect),
        attempts: Number(prev.attempts || 0) + 1
      };
      writeStr(LEARN_CHECKS_KEY, JSON.stringify(map));
      return emit();
    },
    resetChecks() {
      writeStr(LEARN_CHECKS_KEY, JSON.stringify({}));
      return emit();
    },
    getCompanionMode() {
      return getCompanionPrefs().mode;
    },
    setCompanionMode(mode) {
      const nextMode = VALID_COMPANION_MODES.has(mode) ? mode : 'explain';
      const cur = getCompanionPrefs();
      if (cur.mode === nextMode) return snapshot();
      writeStr(LEARN_COMPANION_KEY, JSON.stringify({ ...cur, mode: nextMode }));
      return emit();
    },
    isCompanionMinimized() {
      return getCompanionPrefs().minimized;
    },
    setCompanionMinimized(minimized) {
      const hasSaved = readStr(LEARN_COMPANION_KEY) !== null;
      const cur = getCompanionPrefs();
      const nextMin = Boolean(minimized);
      if (hasSaved && cur.minimized === nextMin) return snapshot();
      writeStr(LEARN_COMPANION_KEY, JSON.stringify({ ...cur, minimized: nextMin }));
      return emit();
    },
    isCompanionDismissed() {
      return getCompanionPrefs().dismissed;
    },
    setCompanionDismissed(dismissed) {
      const hasSaved = readStr(LEARN_COMPANION_KEY) !== null;
      const cur = getCompanionPrefs();
      const next = Boolean(dismissed);
      if (hasSaved && cur.dismissed === next) return snapshot();
      writeStr(LEARN_COMPANION_KEY, JSON.stringify({ ...cur, dismissed: next }));
      return emit();
    },
    isCompanionProactive() {
      return getCompanionPrefs().proactive;
    },
    setCompanionProactive(enabled) {
      const hasSaved = readStr(LEARN_COMPANION_KEY) !== null;
      const cur = getCompanionPrefs();
      const next = enabled !== false;
      if (hasSaved && cur.proactive === next) return snapshot();
      writeStr(LEARN_COMPANION_KEY, JSON.stringify({ ...cur, proactive: next }));
      return emit();
    },
    isLearnInviteDismissed() {
      return getInviteState().dismissed;
    },
    dismissLearnInvite() {
      if (getInviteState().dismissed) return snapshot();
      writeStr(LEARN_INVITE_KEY, JSON.stringify({ dismissed: true }));
      return emit();
    },
    hasChosenMode() {
      return readStr(LEARN_MODE_KEY) !== null;
    },
    /** True only for a fresh visitor who has neither activated learning nor dismissed the invitation. */
    shouldShowLearnInvite() {
      return !isLearnMode() && !getInviteState().dismissed && readStr(LEARN_MODE_KEY) === null;
    },
    snapshot,
    subscribe(cb) {
      if (typeof cb !== 'function') return () => {};
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    }
  };
}

export const learnStore = createLearnStore();
