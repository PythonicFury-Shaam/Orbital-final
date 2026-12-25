import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { classifyDataFreshness } from '../orbital-debris-site/assets/js/observatory-status.js';

const require = createRequire(import.meta.url);
const classify = require('../server/classify.js');
const readText = (file) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

function loadFormatters() {
  const source = readText('orbital-debris-site/assets/js/data-observatory.js');
  const names = ['parseStrictFinite', 'fmtNum', 'fmtAge', 'fmtPct'];
  const functions = names.map((name) => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `Missing ${name}`);
    let depth = 0;
    let opened = false;
    for (let i = start; i < source.length; i += 1) {
      if (source[i] === '{') { depth += 1; opened = true; }
      if (source[i] === '}') {
        depth -= 1;
        if (opened && depth === 0) return source.slice(start, i + 1);
      }
    }
    throw new Error(`Unclosed ${name}`);
  });
  const context = {};
  vm.runInNewContext(`${functions.join('\n')}\nthis.formatters = { fmtNum, fmtAge, fmtPct };`, context);
  return context.formatters;
}

describe('Phase 4.1.2 F1: complete orbital-element freshness evidence', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const base = { nowMs, fetchedAt: '2026-12-25T11:30:00Z', sourceUpdatedAt: '2026-12-25T11:00:00Z' };

  test('both metrics available and fresh permits LIVE', () => {
    const result = classifyDataFreshness({ ...base, medianTleAgeHours: 24, staleTleCount: 10, totalObjects: 100 });
    assert.equal(result.elementFreshness, 'LIVE');
    assert.equal(result.state, 'LIVE');
  });
  test('median available but stale share missing remains UNKNOWN', () => {
    const result = classifyDataFreshness({ ...base, medianTleAgeHours: 24 });
    assert.equal(result.elementFreshness, 'UNKNOWN');
    assert.equal(result.state, 'UNKNOWN');
  });
  test('stale share available but median missing remains UNKNOWN', () => {
    const result = classifyDataFreshness({ ...base, staleTleCount: 10, totalObjects: 100 });
    assert.equal(result.elementFreshness, 'UNKNOWN');
    assert.equal(result.state, 'UNKNOWN');
  });
  test('both metrics missing remains UNKNOWN', () => {
    const result = classifyDataFreshness(base);
    assert.equal(result.elementFreshness, 'UNKNOWN');
    assert.equal(result.state, 'UNKNOWN');
  });
  test('invalid metric values are not treated as valid freshness evidence', () => {
    const result = classifyDataFreshness({ ...base, medianTleAgeHours: true, staleTleCount: -1, totalObjects: 100 });
    assert.equal(result.elementFreshness, 'UNKNOWN');
    assert.equal(result.medianTleAgeHours, null);
    assert.equal(result.staleShare, null);
  });
  test('available stale evidence takes precedence over missing companion evidence', () => {
    const medianStale = classifyDataFreshness({ ...base, medianTleAgeHours: 24 * 15 });
    const shareStale = classifyDataFreshness({ ...base, staleTleCount: 25, totalObjects: 100 });
    assert.equal(medianStale.elementFreshness, 'STALE');
    assert.equal(shareStale.elementFreshness, 'STALE');
    assert.equal(medianStale.state, 'STALE');
    assert.equal(shareStale.state, 'STALE');
  });
});

describe('Phase 4.1.2 F3: payload category does not imply operational status', () => {
  test('Unknown and missing status do not become Active / Other Payload', () => {
    for (const status of ['Unknown', undefined, null, '']) {
      assert.equal(classify.classifyCategory('PAYLOAD', status, 'Other', '', 'MYSTERY SAT'), 'Other Payload');
    }
  });
  test('Spare remains non-active and its status is not rewritten', () => {
    assert.equal(classify.classifyCategory('PAYLOAD', 'Spare', 'Other', '', 'SPARE SAT'), 'Other Payload');
    assert.equal(classify.classifyStatus('S', 'PAYLOAD'), 'Spare');
  });
  test('confirmed operational status retains active category', () => {
    assert.equal(classify.classifyCategory('PAYLOAD', 'Operational', 'Other', '', 'CONFIRMED SAT'), 'Active / Other Payload');
    assert.equal(classify.classifyCategory('PAYLOAD', 'Partially Operational', 'Other', '', 'PARTIAL SAT'), 'Active / Other Payload');
    assert.equal(classify.classifyCategory('PAYLOAD', 'Backup / Standby', 'Other', '', 'BACKUP SAT'), 'Other Payload');
  });
  test('confirmed non-operational classification remains intact', () => {
    assert.equal(classify.classifyCategory('PAYLOAD', 'Defunct', 'Other', '', 'DEFUNCT SAT'), 'Defunct Satellite');
  });
});

describe('Phase 4.1.2 F4/F5: trajectory lab explanatory labels', () => {
  test('sun-synchronous help explains nodal precession and altitude/eccentricity dependence', () => {
    const html = readText('orbital-debris-site/trajectory-lab/index.html');
    const tip = html.match(/id="tipInc"[^>]*>(.*?)<\/div>/)?.[1] || '';
    assert.match(tip, /precess/i);
    assert.match(tip, /altitude and eccentricity/i);
    assert.match(tip, /inclination alone/i);
    assert.doesNotMatch(tip, /97–98° gives sun-synchronous/i);
  });
  test('altitude headline identifies apoapsis and mean altitude basis is explicit', () => {
    const html = readText('orbital-debris-site/trajectory-lab/index.html');
    const js = readText('orbital-debris-site/assets/js/trajectory-lab.js');
    assert.match(html, /<span>Apoapsis Altitude<\/span>/);
    assert.match(html, /Mean uses a − Earth radius/);
    assert.match(js, /Mean \$\{Math\.round\(meanAlt\)\} km \(a − Earth radius\)/);
  });
});

describe('Phase 4.1.2 F6: sustainability comparison direction', () => {
  test('negative and positive differences use unsigned magnitudes and correct direction', () => {
    const js = readText('orbital-debris-site/assets/js/sustainability-observatory.js');
    assert.match(js, /Math\.abs\(avgDelta\)\.toFixed\(1\)\} points lower/);
    assert.match(js, /avgDelta\.toFixed\(1\)\} points higher/);
    assert.doesNotMatch(js, /by \$\{avgDelta\.toFixed\(1\)\} points lower/);
  });
  test('zero difference has a clear neutral comparison', () => {
    const js = readText('orbital-debris-site/assets/js/sustainability-observatory.js');
    assert.match(js, /matches the qualitative Legacy Baseline \(0 average relative pressure shift\)/);
  });
});

describe('Phase 4.1.2 F9: strict Data Observatory number formatting', () => {
  const { fmtNum, fmtAge, fmtPct } = loadFormatters();
  for (const value of [null, undefined, '', '   ', 'not-a-number', NaN, Infinity]) {
    test(`missing/invalid value ${String(value)} is Unavailable`, () => {
      assert.equal(fmtNum(value), 'Unavailable');
      assert.equal(fmtAge(value), 'Unavailable');
      assert.equal(fmtPct(value, 10), 'Unavailable');
    });
  }
  test('genuine numeric zero remains zero in count, age and percentage formats', () => {
    assert.equal(fmtNum(0), '0');
    assert.equal(fmtAge(0), '0.0 h');
    assert.equal(fmtPct(0, 10), '0.0%');
    assert.equal(fmtNum('0'), '0');
    assert.equal(fmtAge('0'), '0.0 h');
    assert.equal(fmtPct('0', 10), '0.0%');
  });
});
