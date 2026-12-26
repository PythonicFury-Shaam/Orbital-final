/* ORBITAL — Explore & Understand: Preference & Mission Progress State Store
 * Uses localStorage with safe in-memory fallback (no login, no backend, no AI dependency).
 */

export const LEARN_MODE_KEY = 'orbital:learnMode';
export const LEARN_LEVEL_KEY = 'orbital:learnLevel';
export const LEARN_MISSION_KEY = 'orbital:learnMission';

const DEFAULT_MISSION_STATE = Object.freeze({
  activeMissionId: null,
  stepIndex: 0,
  completedStepsByMission: {},
  completedMissions: [],
  minimized: false
});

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
  return {
    activeMissionId: typeof s.activeMissionId === 'string' && s.activeMissionId ? s.activeMissionId : null,
    stepIndex: Number.isInteger(s.stepIndex) && s.stepIndex >= 0 ? s.stepIndex : 0,
    completedStepsByMission: byMission,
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

  const snapshot = () => ({
    mode: getMode(),
    learnEnabled: isLearnMode(),
    explainLevel: getExplainLevel(),
    mission: getMissionState()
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
      const nextCompleted = totalSteps > 0 && nextSteps.length >= totalSteps && !cur.completedMissions.includes(missionId)
        ? [...cur.completedMissions, missionId]
        : cur.completedMissions;
      return saveMissionState({
        ...cur,
        completedStepsByMission: {
          ...cur.completedStepsByMission,
          [missionId]: nextSteps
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
      delete nextBy[missionId];
      return saveMissionState({
        ...cur,
        stepIndex: cur.activeMissionId === missionId ? 0 : cur.stepIndex,
        completedStepsByMission: nextBy,
        completedMissions: cur.completedMissions.filter((id) => id !== missionId)
      });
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
