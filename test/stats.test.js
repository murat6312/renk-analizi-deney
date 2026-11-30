import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUnits, classify, icc, median, summarize, thresholds } from '../lib/stats.js';

const close = (actual, expected, tol) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} is not within ${tol} of ${expected}`);

// Small deterministic generator so the tests never depend on Math.random.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296 - 0.5;
  };
}

const SHIFTS = {
  daylight: [0, 0, 0],
  warm: [-3, 4, 12],
  cool: [2, -3, -10],
  shade: [-12, 0, -3],
};

// Each person has a true skin colour. Uncalibrated photos carry the lighting shift; calibrated
// photos carry only `calNoise`. `rawShift` scales the lighting shift (0 = lighting has no effect).
function makeRecords({ persons = 8, calNoise = 0.3, rawShift = 1 } = {}) {
  const rand = rng(7);
  const records = [];
  for (let p = 0; p < persons; p++) {
    const truth = [48 + p * 3.4, 9 + (p % 4) * 2.1, 13 + ((p * 5) % 8) * 1.6];
    for (const [condition, shift] of Object.entries(SHIFTS)) {
      for (let k = 0; k < 3; k++) {
        const cal = truth.map((v) => v + rand() * calNoise);
        const raw = truth.map((v, i) => v + shift[i] * rawShift + rand() * calNoise);
        records.push({
          person: `p${p}`,
          condition,
          file: `${p}-${condition}-${k}.jpg`,
          raw: { skin: raw, hair: [20, 2, 4], iris: null },
          cal: { skin: cal, hair: [20, 2, 4], iris: null },
        });
      }
    }
  }
  return records;
}

test('median handles odd and even counts', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('ICC matches a hand-computed example', () => {
  close(icc([[1, 2], [3, 4], [5, 6]]), 7.5 / 8.5, 1e-12);
  assert.equal(icc([[1, 1], [2, 2], [3, 3]]), 1);
  assert.equal(icc([[1, 2]]), null);
});

test('median units collapse the photos of one lighting condition', () => {
  const records = makeRecords({ persons: 2 });
  assert.equal(buildUnits(records, 'cal', 'single').length, 24);
  const units = buildUnits(records, 'cal', 'median');
  assert.equal(units.length, 8);
  assert.equal(units[0].iris, null);
});

test('classification gives four seasons and a sub-type', () => {
  const units = buildUnits(makeRecords(), 'cal', 'median');
  const thr = thresholds(units);
  const seasons = new Set(units.map((u) => classify(u, thr).season4));
  assert.ok(seasons.size >= 3, 'the sample should spread over several seasons');
  assert.match(classify(units[0], thr).season12, /^(spring|summer|autumn|winter):(hue|value|chroma)$/);
});

test('passes when calibration removes the lighting effect', () => {
  const s = summarize(makeRecords());
  assert.equal(s.persons, 8);
  assert.equal(s.cal.stability.median.season4.allSame, 1);
  assert.ok(s.raw.stability.median.season4.allSame <= 0.5);
  assert.ok(s.cal.withinDeltaE.skin < 1);
  assert.ok(s.raw.withinDeltaE.skin > 8);
  assert.ok(s.cal.icc.skinHue > 0.95);
  assert.equal(s.verdict.status, 'pass');
});

test('fails when calibrated measurements are still noisy', () => {
  const s = summarize(makeRecords({ calNoise: 25 }));
  assert.equal(s.verdict.status, 'fail');
});

test('reports no gain when lighting never mattered', () => {
  const s = summarize(makeRecords({ rawShift: 0 }));
  assert.equal(s.verdict.status, 'no-gain');
});

test('refuses a verdict on too few people', () => {
  assert.equal(summarize(makeRecords({ persons: 4 })).verdict.status, 'insufficient');
  assert.equal(summarize(makeRecords({ persons: 1 })).verdict.status, 'insufficient');
});
