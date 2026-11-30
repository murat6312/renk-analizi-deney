// Repeatability statistics for the experiment. Pure functions, shared by the browser tool and the tests.
//
// A record is one successfully analysed photo:
//   { person, condition, file, raw: { skin, hair, iris }, cal: { skin, hair, iris } }
// where each colour is a Lab triple, and hair / iris may be null.

import { chroma, deltaE, hueDeg } from './color.js';

// Pass/fail thresholds, fixed before any data is collected.
export const CRITERIA = {
  minPersons: 6, // people with at least `minConditions` lighting conditions
  minConditions: 3,
  minStable: 0.8, // chance that a person gets one season in every lighting condition (calibrated)
  minIcc: 0.75, // reliability of calibrated skin hue and lightness
  minGain: 0.2, // calibrated share must beat the uncalibrated share by this much
};

const AXES = ['hue', 'value', 'chroma'];

export function mean(values) {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function sd(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

function combineLab(labs, fn) {
  const present = labs.filter(Boolean);
  if (present.length === 0) return null;
  return [0, 1, 2].map((i) => fn(present.map((l) => l[i])));
}

function meanPairwiseDeltaE(labs) {
  const present = labs.filter(Boolean);
  if (present.length < 2) return null;
  const ds = [];
  for (let i = 0; i < present.length; i++) {
    for (let j = i + 1; j < present.length; j++) ds.push(deltaE(present[i], present[j]));
  }
  return mean(ds);
}

function groupBy(items, key) {
  const map = new Map();
  for (const item of items) {
    const k = key(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

// One-way random-effects ICC(1,1). `groups` holds one array of repeated measurements per person.
export function icc(groups) {
  const gs = groups.filter((g) => g.length > 0);
  const a = gs.length;
  const n = gs.reduce((s, g) => s + g.length, 0);
  if (a < 2 || n - a < 1) return null;
  const grand = mean(gs.flat());
  let ssb = 0;
  let ssw = 0;
  for (const g of gs) {
    const m = mean(g);
    ssb += g.length * (m - grand) ** 2;
    for (const x of g) ssw += (x - m) ** 2;
  }
  const msb = ssb / (a - 1);
  const msw = ssw / (n - a);
  const n0 = (n - gs.reduce((s, g) => s + g.length ** 2, 0) / n) / (a - 1);
  const denom = msb + (n0 - 1) * msw;
  return denom === 0 ? null : (msb - msw) / denom;
}

// Measurement units for one arm ('raw' or 'cal').
// mode 'median': one unit per person and lighting condition (median of that condition's photos).
// mode 'single': one unit per photo.
export function buildUnits(records, arm, mode) {
  if (mode === 'single') {
    return records.map((r) => ({ person: r.person, condition: r.condition, ...r[arm] }));
  }
  const units = [];
  for (const [person, ofPerson] of groupBy(records, (r) => r.person)) {
    for (const [condition, photos] of groupBy(ofPerson, (r) => r.condition)) {
      units.push({
        person,
        condition,
        skin: combineLab(photos.map((p) => p[arm].skin), median),
        hair: combineLab(photos.map((p) => p[arm].hair), median),
        iris: combineLab(photos.map((p) => p[arm].iris), median),
      });
    }
  }
  return units;
}

// The three axes the stand-in season rule uses, all taken from skin colour.
export function skinAxes(unit) {
  return { hue: hueDeg(unit.skin), value: unit.skin[0], chroma: chroma(unit.skin) };
}

// Stand-in season rule: undertone (skin hue) x depth (skin lightness) gives four seasons; adding
// skin chroma as a third yes/no axis gives eight finer classes.
//
// A real app has fixed thresholds, and where they fall relative to these people is unknown. So the
// threshold on each axis is treated as equally likely anywhere between the lowest and the highest
// person. A person's label flips exactly when the threshold lands inside the span of their own
// measurements, so the chance of a flip on one axis is span / range.
function axisRanges(units) {
  const ranges = {};
  const people = [...groupBy(units, (u) => u.person).values()].map((us) => us.map(skinAxes));
  for (const axis of AXES) {
    const means = people.map((axes) => mean(axes.map((x) => x[axis])));
    ranges[axis] = { min: Math.min(...means), max: Math.max(...means) };
  }
  return ranges;
}

// Chance that a person keeps one label across all their units, averaged over people.
function labelStability(units, ranges) {
  const perPerson = new Map();
  for (const [person, us] of groupBy(units, (u) => u.person)) {
    const axes = us.map(skinAxes);
    const keep = {};
    for (const axis of AXES) {
      const values = axes.map((x) => x[axis]);
      const { min, max } = ranges[axis];
      const span = Math.min(Math.max(...values), max) - Math.max(Math.min(...values), min);
      keep[axis] = max > min ? 1 - Math.max(0, span) / (max - min) : 0;
    }
    perPerson.set(person, { season: keep.hue * keep.value, fine: keep.hue * keep.value * keep.chroma });
  }
  const shares = [...perPerson.values()];
  return { season: mean(shares.map((p) => p.season)), fine: mean(shares.map((p) => p.fine)), perPerson };
}

function armSummary(records, arm, eligible) {
  const units = buildUnits(records, arm, 'median').filter((u) => eligible.has(u.person));
  const singles = buildUnits(records, arm, 'single').filter((u) => eligible.has(u.person));
  const byPerson = groupBy(units, (u) => u.person);
  const ranges = axisRanges(units);
  const stability = { median: labelStability(units, ranges), single: labelStability(singles, ranges) };

  const within = { skin: [], hair: [], iris: [] };
  const perPerson = [];
  for (const [person, us] of byPerson) {
    const d = {};
    for (const part of ['skin', 'hair', 'iris']) {
      d[part] = meanPairwiseDeltaE(us.map((u) => u[part]));
      if (d[part] !== null) within[part].push(d[part]);
    }
    perPerson.push({
      person,
      withinDeltaE: d.skin,
      stableShare: stability.median.perPerson.get(person).season,
      byCondition: Object.fromEntries(us.map((u) => [u.condition, skinAxes(u)])),
    });
  }

  const personSkin = [...byPerson.values()].map((us) => combineLab(us.map((u) => u.skin), mean));
  const groups = (pick) =>
    [...byPerson.values()].map((us) => us.map(pick).filter((v) => v !== null && v !== undefined));
  const shares = ({ season, fine }) => ({ season, fine });

  return {
    withinDeltaE: {
      skin: within.skin.length ? mean(within.skin) : null,
      hair: within.hair.length ? mean(within.hair) : null,
      iris: within.iris.length ? mean(within.iris) : null,
    },
    betweenDeltaE: meanPairwiseDeltaE(personSkin),
    icc: {
      skinL: icc(groups((u) => u.skin[0])),
      skinHue: icc(groups((u) => hueDeg(u.skin))),
      skinChroma: icc(groups((u) => chroma(u.skin))),
      hairL: icc(groups((u) => u.hair?.[0])),
      irisL: icc(groups((u) => u.iris?.[0])),
    },
    stability: { median: shares(stability.median), single: shares(stability.single) },
    perPerson,
  };
}

// Full summary for both arms plus the verdict.
export function summarize(records) {
  const conditionsOf = new Map();
  for (const [person, rs] of groupBy(records, (r) => r.person)) {
    conditionsOf.set(person, new Set(rs.map((r) => r.condition)));
  }
  // Repeatability across lighting needs at least two conditions per person.
  const eligible = new Set([...conditionsOf].filter(([, c]) => c.size >= 2).map(([p]) => p));
  const strong = [...conditionsOf.values()].filter((c) => c.size >= CRITERIA.minConditions).length;

  const base = {
    photos: records.length,
    persons: conditionsOf.size,
    eligiblePersons: eligible.size,
    personsWithEnoughConditions: strong,
    conditions: [...new Set(records.map((r) => r.condition))].sort(),
  };
  // The threshold range needs at least two people.
  if (eligible.size < 2) return { ...base, raw: null, cal: null, verdict: { status: 'insufficient' } };

  const raw = armSummary(records, 'raw', eligible);
  const cal = armSummary(records, 'cal', eligible);
  return { ...base, raw, cal, verdict: verdict(raw, cal, strong) };
}

export function verdict(raw, cal, personsWithEnoughConditions) {
  const calShare = cal.stability.median.season;
  const rawShare = raw.stability.median.season;
  const checks = {
    enoughData: personsWithEnoughConditions >= CRITERIA.minPersons,
    stableSeason: calShare >= CRITERIA.minStable,
    reliableHue: cal.icc.skinHue !== null && cal.icc.skinHue >= CRITERIA.minIcc,
    reliableLightness: cal.icc.skinL !== null && cal.icc.skinL >= CRITERIA.minIcc,
    gainOverRaw: calShare - rawShare >= CRITERIA.minGain,
  };
  const calOk = checks.stableSeason && checks.reliableHue && checks.reliableLightness;
  let status;
  if (!checks.enoughData) status = 'insufficient';
  else if (!calOk) status = 'fail';
  else status = checks.gainOverRaw ? 'pass' : 'no-gain';
  return { status, checks, calShare, rawShare };
}
