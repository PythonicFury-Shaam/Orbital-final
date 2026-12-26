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

import {
  WHEEL_GROUP_DEFS,
  getCategoryKey,
  getWheelGroupKeyForCategory
} from './catalogue-categories.js';

/* Category definitions, in draw order, derived from the shared catalogue
 * classification used by the Visualiser and wheel drill-down. Every object is
 * classified into exactly one Visualiser category, then mapped to exactly one
 * mutually exclusive wheel group (including the Other remainder group). */
export const COMPOSITION_GROUP_DEFS = Object.freeze(
  WHEEL_GROUP_DEFS.filter((d) => !d.isOther).map((d) => Object.freeze({
    key: d.key,
    label: d.label,
    param: d.key,
    drilldownGroup: d.key,
    categoryKeys: d.categoryKeys,
    color: d.color,
    pattern: d.pattern,
    test: (o) => d.categoryKeys.includes(getCategoryKey(o))
  }))
);

/** Remainder bucket — objects whose Visualiser category falls in Stations / Defunct / Other. */
export const COMPOSITION_OTHER_DEF = Object.freeze((() => {
  const other = WHEEL_GROUP_DEFS.find((d) => d.isOther);
  return {
    key: other.key,
    label: other.label,
    param: other.key,
    drilldownGroup: other.key,
    categoryKeys: other.categoryKeys,
    color: other.color,
    pattern: other.pattern
  };
})());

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
 * Every object is assigned to EXACTLY one wheel group (via the shared
 * Visualiser category classification, getCategoryKey) so categories are
 * mutually exclusive and cannot double count debris or rocket bodies that
 * also carry a launch-programme/constellation tag. Shares use the full
 * catalogue length as the denominator; an empty catalogue yields total 0
 * and no slices (never a fabricated chart).
 *
 * @param {Array<object>} objects catalogue objects
 */
export function computeComposition(objects) {
  const list = Array.isArray(objects) ? objects : [];
  const total = list.length;
  const groups = WHEEL_GROUP_DEFS.map((def) => ({
    key: def.key,
    label: def.label,
    param: def.key,
    drilldownGroup: def.key,
    categoryKeys: def.categoryKeys,
    color: def.color,
    pattern: def.pattern,
    count: 0,
    share: 0
  }));
  const groupIndex = new Map(groups.map((g, i) => [g.key, i]));
  if (total > 0) {
    for (const o of list) {
      const categoryKey = getCategoryKey(o);
      const groupKey = getWheelGroupKeyForCategory(categoryKey);
      const idx = groupIndex.get(groupKey);
      if (idx !== undefined) groups[idx].count += 1;
    }
  }
  for (const g of groups) {
    g.share = total > 0 ? g.count / total : 0;
  }
  const named = groups.filter((g) => g.key !== COMPOSITION_OTHER_DEF.key);
  const assigned = named.reduce((sum, g) => sum + g.count, 0);
  const otherGroup = groups.find((g) => g.key === COMPOSITION_OTHER_DEF.key);
  const otherCount = otherGroup ? otherGroup.count : 0;
  // ordered output: named groups then Other (matches COMPOSITION_GROUP_DEFS order + Other)
  const ordered = [...named, ...(otherGroup ? [otherGroup] : [])];
  return { total, assigned, other: otherCount, groups: ordered };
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
