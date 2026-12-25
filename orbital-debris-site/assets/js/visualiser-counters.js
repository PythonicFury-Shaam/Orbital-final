// Pure counter formatting helper for the 3D Visualiser population readout.
// Zero DOM dependencies so the exact same logic runs in browsers and Node tests.

function toNonNegativeInt(value, fallback = 0) {
  if (value === null || value === undefined || typeof value === 'boolean') return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/**
 * Computes consistent Loaded / Eligible (Visible) / Displayed / Thinned counts
 * from orbital scene population stats. Never returns blank, NaN, or negative values.
 */
export function computeVisualiserCounters(stats = null, fallbackLoaded = 0) {
  const safeFallback = toNonNegativeInt(fallbackLoaded, 0);
  const loaded = toNonNegativeInt(stats?.totalLoaded, safeFallback);
  const rawEligible = toNonNegativeInt(stats?.visible, 0);
  const eligible = Math.min(loaded, rawEligible);

  const hasDisplayVisible =
    stats !== null &&
    stats !== undefined &&
    stats.displayVisible !== null &&
    stats.displayVisible !== undefined &&
    !(typeof stats.displayVisible === 'string' && stats.displayVisible.trim() === '') &&
    Number.isFinite(Number(stats.displayVisible));

  const displayed = Math.min(
    eligible,
    hasDisplayVisible ? toNonNegativeInt(stats.displayVisible, eligible) : eligible
  );

  const hasThinned =
    stats !== null &&
    stats !== undefined &&
    stats.thinnedByDensity !== null &&
    stats.thinnedByDensity !== undefined &&
    !(typeof stats.thinnedByDensity === 'string' && stats.thinnedByDensity.trim() === '') &&
    Number.isFinite(Number(stats.thinnedByDensity));

  const thinned = hasThinned
    ? Math.max(0, toNonNegativeInt(stats.thinnedByDensity, 0))
    : Math.max(0, eligible - displayed);

  return {
    loaded,
    eligible,
    displayed,
    thinned,
    loadedText: `Loaded: ${loaded.toLocaleString()}`,
    visibleText: `Visible: ${eligible.toLocaleString()}`,
    displayedText: thinned > 0
      ? `Displayed: ${displayed.toLocaleString()} (${thinned.toLocaleString()} thinned)`
      : `Displayed: ${displayed.toLocaleString()}`
  };
}
