/* ORBITAL — shared catalogue category definitions (pure, DOM-free).
 *
 * Single source of truth for how a catalogue object is classified in the
 * 3D Visualiser, the Traffic composition wheel, and wheel-to-Visualiser
 * drill-down links. Every category is mutually exclusive and precedence-
 * ordered so an object (e.g. a FALCON 9 DEB fragment) is counted once.
 */

/** Visualiser filter categories, in display order. */
export const CATEGORY_DEFS = Object.freeze([
  Object.freeze({ key: 'Starlink', label: 'Starlink', color: '#38d9f5' }),
  Object.freeze({ key: 'OneWeb', label: 'OneWeb', color: '#60a5fa' }),
  Object.freeze({ key: 'GPS', label: 'GPS', color: '#34d399' }),
  Object.freeze({ key: 'Galileo', label: 'Galileo', color: '#2dd4bf' }),
  Object.freeze({ key: 'GLONASS', label: 'GLONASS', color: '#4ade80' }),
  Object.freeze({ key: 'BeiDou', label: 'BeiDou', color: '#10b981' }),
  Object.freeze({ key: 'Debris', label: 'Debris', color: '#fb7185' }),
  Object.freeze({ key: 'RocketBody', label: 'Rocket Bodies', color: '#f59e0b' }),
  Object.freeze({ key: 'Stations', label: 'Space Stations', color: '#fde68a' }),
  Object.freeze({ key: 'Defunct', label: 'Defunct', color: '#c084fc' }),
  Object.freeze({ key: 'Other', label: 'Other Payloads', color: '#93c5fd' })
]);
export const CATEGORY_LABEL_BY_KEY = Object.freeze(
  Object.fromEntries(CATEGORY_DEFS.map((d) => [d.key, d.label]))
);
export const CATEGORY_KEYS = Object.freeze(CATEGORY_DEFS.map((d) => d.key));

/**
 * Mutually exclusive category key for a parsed catalogue object.
 * Precedence: object type (debris / rocket body) first, then constellation,
 * then station/defunct payload, then remainder. Missing fields fall to Other.
 */
export function getCategoryKey(o) {
  if (!o || typeof o !== 'object') return 'Other';
  if (o.objectType === 'DEBRIS') return 'Debris';
  if (o.objectType === 'ROCKET BODY') return 'RocketBody';
  if (o.constellation === 'Starlink') return 'Starlink';
  if (o.constellation === 'OneWeb') return 'OneWeb';
  if (o.constellation === 'GPS') return 'GPS';
  if (o.constellation === 'Galileo') return 'Galileo';
  if (o.constellation === 'GLONASS') return 'GLONASS';
  if (o.constellation === 'BeiDou') return 'BeiDou';
  if (o.constellation === 'Space Stations') return 'Stations';
  if (o.status === 'Defunct' && o.objectType === 'PAYLOAD') return 'Defunct';
  return 'Other';
}

/**
 * Navigation groups for the Traffic composition wheel. Each group aggregates
 * one or more of the shared Visualiser category keys; the groups are mutually
 * exclusive and cover every category exactly once.
 */
export const WHEEL_GROUP_DEFS = Object.freeze([
  Object.freeze({
    key: 'starlink', label: 'Starlink', color: '#38d9f5', pattern: 'ta-pat-starlink',
    categoryKeys: Object.freeze(['Starlink'])
  }),
  Object.freeze({
    key: 'oneweb', label: 'OneWeb', color: '#f59e0b', pattern: 'ta-pat-oneweb',
    categoryKeys: Object.freeze(['OneWeb'])
  }),
  Object.freeze({
    key: 'gnss', label: 'GNSS', color: '#34d399', pattern: 'ta-pat-gnss',
    categoryKeys: Object.freeze(['GPS', 'Galileo', 'GLONASS', 'BeiDou'])
  }),
  Object.freeze({
    key: 'debris-rb', label: 'Debris & R/B', color: '#fb7185', pattern: 'ta-pat-debris',
    categoryKeys: Object.freeze(['Debris', 'RocketBody'])
  }),
  Object.freeze({
    key: 'other', label: 'Other', color: '#93c5fd', pattern: 'ta-pat-other',
    categoryKeys: Object.freeze(['Stations', 'Defunct', 'Other']), isOther: true
  })
]);

const CATEGORY_TO_WHEEL_GROUP = (() => {
  const map = new Map();
  for (const group of WHEEL_GROUP_DEFS) {
    for (const categoryKey of group.categoryKeys) map.set(categoryKey, group.key);
  }
  return map;
})();

export function getWheelGroupKeyForCategory(categoryKey) {
  return CATEGORY_TO_WHEEL_GROUP.get(categoryKey) || 'other';
}

export function getWheelGroupDef(key) {
  const needle = String(key || '').trim().toLowerCase();
  if (!needle) return null;
  return WHEEL_GROUP_DEFS.find((g) => g.key.toLowerCase() === needle || g.label.toLowerCase() === needle) || null;
}

export function getCategoryKeysForGroup(key) {
  const def = getWheelGroupDef(key);
  return def ? [...def.categoryKeys] : null;
}

/**
 * Resolve ?group= or the legacy ?constellation= query parameter into the list
 * of Visualiser category keys that should be enabled. Returns an array of
 * valid category keys, or null when the parameter matches nothing.
 */
export function resolveCategoryFilter({ group = '', constellation = '' } = {}) {
  const groupParam = String(group || '').trim();
  if (groupParam) {
    const keys = getCategoryKeysForGroup(groupParam);
    if (keys) return keys;
  }
  const constParam = String(constellation || '').trim();
  if (!constParam) return null;
  const needle = constParam.toLowerCase();
  const single = CATEGORY_DEFS.find(
    (d) => d.key.toLowerCase() === needle || d.label.toLowerCase() === needle
  );
  if (single) return [single.key];
  const groupKeys = getCategoryKeysForGroup(constParam);
  return groupKeys || null;
}
