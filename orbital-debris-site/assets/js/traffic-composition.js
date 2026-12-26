/* ORBITAL — Traffic Analysis: composition-wheel data model (pure, DOM-free).
 *
 * Single source of truth for the Traffic Analysis composition wheel:
 *   - the category definitions (unchanged classification rules)
 *   - derived counts and shares (never hardcoded)
 *   - arc geometry for the SVG wheel
 *
 * The counts are always computed from the live catalogue object array that the
 * module already loaded — this file performs no network calls and holds no data.
 */

/** Category definitions, in draw order. Identical rules to the historical donut. */
export const COMPOSITION_GROUP_DEFS = Object.freeze([
  Object.freeze({
    key: 'starlink',
    label: 'Starlink',
    param: 'Starlink',
    color: '#38d9f5',
    pattern: 'ta-pat-starlink',
    test: (o) => o?.constellation === 'Starlink'
  }),
  Object.freeze({
    key: 'oneweb',
    label: 'OneWeb',
    param: 'OneWeb',
    color: '#f59e0b',
    pattern: 'ta-pat-oneweb',
    test: (o) => o?.constellation === 'OneWeb'
  }),
  Object.freeze({
    key: 'gnss',
    label: 'GNSS',
    param: 'GPS',
    color: '#34d399',
    pattern: 'ta-pat-gnss',
    test: (o) => ['GPS', 'Galileo', 'GLONASS', 'BeiDou'].includes(o?.constellation)
  }),
  Object.freeze({
    key: 'debris-rb',
    label: 'Debris & R/B',
    param: 'Debris',
    color: '#fb7185',
    pattern: 'ta-pat-debris',
    test: (o) => o?.objectType === 'DEBRIS' || o?.objectType === 'ROCKET BODY'
  })
]);

/** Remainder bucket — objects not matched by any named category. */
export const COMPOSITION_OTHER_DEF = Object.freeze({
  key: 'other',
  label: 'Other',
  param: 'Other',
  color: '#93c5fd',
  pattern: 'ta-pat-other'
});

export const WHEEL_GEOMETRY = Object.freeze({
  viewBox: 200,
  cx: 100,
  cy: 100,
  rInner: 60,
  rOuter: 94,
  gapDeg: 1.2
});

/**
 * Compute the composition of the loaded catalogue.
 *
 * Semantics preserved from the previous implementation:
 *   - categories are matched independently against every object (no first-match-wins)
 *   - "Other" is the remainder: max(0, total - sum(named category counts))
 *   - shares use the full catalogue length as the denominator
 *   - an empty catalogue yields total 0 and no slices (never a fabricated chart)
 *
 * @param {Array<object>} objects catalogue objects
 */
export function computeComposition(objects) {
  const list = Array.isArray(objects) ? objects : [];
  const total = list.length;
  const counts = COMPOSITION_GROUP_DEFS.map(() => 0);
  if (total > 0) {
    for (const o of list) {
      for (let i = 0; i < COMPOSITION_GROUP_DEFS.length; i += 1) {
        if (COMPOSITION_GROUP_DEFS[i].test(o)) counts[i] += 1;
      }
    }
  }
  const groups = COMPOSITION_GROUP_DEFS.map((def, i) => ({
    key: def.key,
    label: def.label,
    param: def.param,
    color: def.color,
    pattern: def.pattern,
    count: counts[i],
    share: total > 0 ? counts[i] / total : 0
  }));
  const assigned = counts.reduce((a, b) => a + b, 0);
  const otherCount = Math.max(0, total - assigned);
  groups.push({
    key: COMPOSITION_OTHER_DEF.key,
    label: COMPOSITION_OTHER_DEF.label,
    param: COMPOSITION_OTHER_DEF.param,
    color: COMPOSITION_OTHER_DEF.color,
    pattern: COMPOSITION_OTHER_DEF.pattern,
    count: otherCount,
    share: total > 0 ? otherCount / total : 0
  });
  return { total, assigned, other: otherCount, groups };
}

/** Angle convention: 0° at 12 o'clock, increasing clockwise. */
export function polarToCartesian(cx, cy, radius, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad)
  };
}

function fmt(n) {
  return Math.round(n * 100) / 100;
}

function arcSegment(cx, cy, rInner, rOuter, startAngle, endAngle) {
  const sweep = endAngle - startAngle;
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
  const p3 = polarToCartesian(cx, cy, rInner, endAngle);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  const large = sweep > 180 ? 1 : 0;
  return [
    `M ${fmt(p1.x)} ${fmt(p1.y)}`,
    `A ${fmt(rOuter)} ${fmt(rOuter)} 0 ${large} 1 ${fmt(p2.x)} ${fmt(p2.y)}`,
    `L ${fmt(p3.x)} ${fmt(p3.y)}`,
    `A ${fmt(rInner)} ${fmt(rInner)} 0 ${large} 0 ${fmt(p4.x)} ${fmt(p4.y)}`,
    'Z'
  ].join(' ');
}

/**
 * Build the SVG path `d` string for a ring segment (annular sector).
 * A full 360° ring is drawn as two 180° arcs so the sweep never degenerates.
 */
export function describeRingSegment(cx, cy, rInner, rOuter, startAngle, endAngle) {
  const sweep = endAngle - startAngle;
  if (!(sweep > 0)) return '';
  if (sweep >= 359.5) {
    const mid = startAngle + sweep / 2;
    return `${arcSegment(cx, cy, rInner, rOuter, startAngle, mid)} ${arcSegment(cx, cy, rInner, rOuter, mid, endAngle)}`;
  }
  return arcSegment(cx, cy, rInner, rOuter, startAngle, endAngle);
}

/**
 * Turn a composition into drawable arcs.
 * Every non-empty group receives an angular span of share × 360° (a small gap is
 * carved out of multi-slice wheels for visual separation only — proportions are
 * unchanged because each slice starts where the previous one's full span ended).
 */
export function buildCompositionArcs(composition, { startAngle = 0, gapDeg = WHEEL_GEOMETRY.gapDeg } = {}) {
  const total = composition?.total || 0;
  const groups = Array.isArray(composition?.groups) ? composition.groups : [];
  if (total <= 0) return [];
  const active = groups.filter((g) => g.count > 0);
  if (!active.length) return [];
  const multi = active.length > 1;
  const arcs = [];
  let cursor = startAngle;
  for (const g of active) {
    const span = g.share * 360;
    const gap = multi ? Math.min(gapDeg, span * 0.35) : 0;
    const from = cursor + gap / 2;
    const to = cursor + span - gap / 2;
    const d = describeRingSegment(
      WHEEL_GEOMETRY.cx,
      WHEEL_GEOMETRY.cy,
      WHEEL_GEOMETRY.rInner,
      WHEEL_GEOMETRY.rOuter,
      from,
      to
    );
    arcs.push({
      key: g.key,
      label: g.label,
      count: g.count,
      share: g.share,
      startAngle: from,
      endAngle: to,
      midAngle: cursor + span / 2,
      d
    });
    cursor += span;
  }
  return arcs;
}

/** Format a count the way the rest of the module does (grouped digits). */
export function formatCompactCount(n) {
  const value = Number(n) || 0;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

export function formatCount(n) {
  return (Number(n) || 0).toLocaleString('en-US');
}

export function formatShare(share) {
  return `${((Number(share) || 0) * 100).toFixed(1)}%`;
}

/** The largest non-empty category (used for the wheel's resting centre summary). */
export function getTopGroup(composition) {
  const groups = Array.isArray(composition?.groups) ? composition.groups : [];
  let top = null;
  for (const g of groups) {
    if (g.count > 0 && (!top || g.count > top.count)) top = g;
  }
  return top;
}
