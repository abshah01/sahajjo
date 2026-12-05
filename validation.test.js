// Validation suite. Run: node --test tests/validation.test.js
// Tests marked { todo } encode behaviour not yet implemented. They are reported as TODO, never hidden.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlanner } = require('../data/engine.js');
const { validate } = require('../data/validate.js');
const D = require('../data/transit.json');

const pl = createPlanner(D);
const ids = Object.keys(pl.places);
const hav = (a, b) => {
  const r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};

// Synthetic network. Walks exist only where a connection is declared.
function net({ stops, routes, connections = [], detour = 1.25, status = 'unverified', rateStatus = 'unverified', dirStatus = 'unverified', allowed = ['forward', 'reverse'] }) {
  return {
    meta: { detour },
    speeds: { busKmh: 12, busBoardMin: 4, cngKmh: 18, cngBoardMin: 2, metroMinPerStation: 2.5, metroBoardMin: 5 },
    walking: { maxWalkM: 400, walkKmh: 4.8, status: 'unverified' },
    ranking: { transferPenalty: 6, walkWeight: 1.5, fareWeight: 0.1 },
    search: { maxRides: 3, maxWalkLegs: 2, maxTripWalkM: 800, maxJourneyMin: 180, maxExploredPaths: 200000 },
    rates: { large: { perKm: 2.42, minFare: 10, status: rateStatus } },
    student: { discount: 0.5, minFare: 5 },
    cngMeter: { first2km: 40, perKmAfter: 12 },
    metro: { fareStatus: 'UNVERIFIED' },
    stations: [],
    connections,
    stops: stops.map(s => ({ en: s.id, bn: s.id, ...s })),
    routes: routes.map(r => ({ name: { en: r.id, bn: r.id }, type: 'large', operators: ['op'], status,
      direction: { status: dirStatus, allowed }, ...r }))
  };
}
const at = m => ({ lat: 23.78 + m / 111190, lng: 90.40 }); // m metres north of a fixed point
const walk = (from, to) => ({ id: `C-${from}-${to}`, from, to, type: 'walk', verification: 'unverified' });

// ===========================================================================
// A. DATASET REGRESSION AND INTEGRITY
// ===========================================================================
const ORIGINAL_ROUTES = {
  R01: 'B-UT4 B-MP10 B-AGN B-FG B-SB B-MJ', R02: 'B-MP1 B-MP10 B-FG B-SB B-MJ B-SGT',
  R03: 'B-GBT B-MOH B-FG B-KBZ B-KMP B-JTB', R04: 'B-MOH B-FG B-SB B-MJ',
  R05: 'B-UT4 B-AGN B-FG B-AZP', R06: 'B-KRG B-SGT B-MJ B-FG B-AGN B-UT4',
  R07: 'B-MOH B-FG B-MJ B-KMP B-BDD', R08: 'B-MP10 B-AGN B-FG B-SB',
  R09: 'B-MP1 B-MP10 B-AGN B-DU', R10: 'B-MP10 B-FG B-KBZ B-KMP B-JTB'
};
const ORIGINAL_STATIONS = ['UN', 'UC', 'US', 'PL', 'M11', 'M10', 'KZ', 'SW', 'AG', 'BS', 'FG', 'KBZ', 'SB', 'DU', 'SEC', 'MJ'];

test('A1 regression: record counts are unchanged (17 stops, 10 routes, 16 stations)', () => {
  assert.equal(D.stops.length, 17);
  assert.equal(D.routes.length, 10);
  assert.equal(D.stations.length, 16);
});

test('A2 regression: every route stop sequence is unchanged from the original', () => {
  for (const r of D.routes) assert.equal(r.stops.join(' '), ORIGINAL_ROUTES[r.id], r.id);
});

test('A3 regression: station order matches the original line order', () => {
  assert.deepEqual(D.stations.map(s => s.id), ORIGINAL_STATIONS);
});

test('A4 integrity: every stop and station id is unique', () => {
  const all = [...D.stops.map(s => s.id), ...D.stations.map(s => s.id)];
  assert.equal(new Set(all).size, all.length);
});

test('A5 integrity: no route lists the same stop twice', () => {
  for (const r of D.routes) assert.equal(new Set(r.stops).size, r.stops.length, r.id);
});

test('A6 integrity: every bus stop serves at least one route', () => {
  const used = new Set(D.routes.flatMap(r => r.stops));
  for (const s of D.stops) assert.ok(used.has(s.id), s.id);
});

test('A7 status: no record is marked approved or observed', () => {
  for (const r of D.routes) assert.equal(r.status, 'unverified', r.id);
  for (const s of D.stops) assert.equal(s.status, 'unverified', s.id);
  for (const k of Object.keys(D.rates)) assert.equal(D.rates[k].status, 'unverified', k);
  for (const c of D.connections) assert.equal(c.verification, 'unverified', c.id);
});

test('A8 integrity: every stop.station field is paired with a connection record', () => {
  for (const s of D.stops.filter(s => s.station)) {
    assert.ok(D.connections.some(c => c.from === s.id && c.to === s.station), s.id);
  }
});

test('A9 integrity: the JSON schema forbids duplicate stops within a route', () => {
  const schema = require('../data/transit.schema.json');
  assert.equal(schema.properties.routes.items.properties.stops.uniqueItems, true);
});

test('A10 integrity: duplicate stop ids are rejected by the validator (JSON Schema cannot check ids in object arrays)', () => {
  const bad = { ...D, stops: [...D.stops, { ...D.stops[0] }] };
  assert.ok(validate(bad).errors.some(e => e.code === 'DUP_STOP_ID'));
});

// ===========================================================================
// B. GRAPH CORRECTNESS
// ===========================================================================
test('B1 directionality: a bus route is served in both directions when the record allows both', () => {
  const fwd = pl.plan('B-UT4', 'B-MJ').journeys.some(j => j.rides === 1 && j.legs[0].line === 'R01');
  const rev = pl.plan('B-MJ', 'B-UT4').journeys.some(j => j.rides === 1 && j.legs[0].line === 'R01');
  assert.ok(fwd && rev);
});

test('B2 boarding and alighting: a ride may alight at any stop on its route, in route order', () => {
  const j = pl.plan('B-UT4', 'B-FG').journeys.find(j => j.rides === 1 && j.legs[0].line === 'R01');
  assert.ok(j);
  assert.deepEqual(j.legs[0].ids, ['B-UT4', 'B-MP10', 'B-AGN', 'B-FG']);
});

test('B3 metro: rides follow the station order of the line', () => {
  const j = pl.plan('UN', 'MJ').journeys.find(j => j.rides === 1 && j.legs[0].mode === 'mrt');
  assert.deepEqual(j.legs[0].ids, D.stations.map(s => s.id));
});

test('B4 transfers: a change between rides happens at the stop where the first ride ends', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      j.legs.forEach((l, i) => {
        if (l.type !== 'ride') return;
        const next = j.legs.slice(i + 1).find(x => x.type === 'ride');
        if (!next) return;
        const between = j.legs.slice(i + 1, j.legs.indexOf(next));
        const endOfFirst = between.length ? between[0].ids[0] : l.ids.at(-1);
        assert.ok(endOfFirst === l.ids.at(-1) || between.some(x => x.type === 'transfer'), `${a}->${b}`);
        assert.equal(next.ids[0], between.length ? between.at(-1).ids.at(-1) : l.ids.at(-1), `${a}->${b} boarding point`);
      });
    }
  }
});

test('B5 walking: every walk leg is within the limit and no two non-ride legs are consecutive', () => {
  for (const a of ids.slice(0, 16)) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      j.legs.forEach((l, i) => {
        if (l.type === 'walk') assert.ok(l.walkM <= D.walking.maxWalkM, `${a}->${b}`);
        if (l.type !== 'ride') assert.equal(j.legs[i + 1] && j.legs[i + 1].type !== 'ride' ? 'bad' : 'ok', 'ok', `${a}->${b} two non-ride legs`);
      });
    }
  }
});

test('B6 walking: no walk leg has zero distance (BUG-1)', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      for (const l of j.legs) if (l.type === 'walk') assert.ok(l.walkM > 0, `${a}->${b}: 0 m walk`);
    }
  }
});

test('B7 destination matching: places at the same spot give samePlace, not a journey (BUG-2)', () => {
  const r = pl.plan('M10', 'B-MP10');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'samePlace'));
});

test('B8 stop.station links are never silently dropped: each has an audit entry, and rejected ones say why (BUG-3)', () => {
  const audit = Object.fromEntries(pl.connectionAudit.map(c => [c.id, c]));
  for (const c of D.connections) {
    assert.ok(audit[c.id], `${c.id} has no audit entry`);
  }
  const rejected = pl.connectionAudit.filter(c => c.status === 'rejected');
  for (const c of rejected) assert.ok(c.reason, `${c.id} rejected without reason`);
  // B-UT4 -> UC is 861 m estimated: rejected with the reason, and reported when it matters.
  const ut4 = pl.plan('B-UT4', 'UC');
  assert.ok(ut4.warnings.some(w => w.key === 'connectionRejected' && w.connId === 'C-UT4-UC'));
});

test('B9 loops: no journey visits the same place twice', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) assert.equal(new Set(j.ids).size, j.ids.length, `${a}->${b}`);
  }
});

test('B10 loops: a ride never passes the destination without stopping there', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      for (const l of j.legs) if (l.type === 'ride') assert.ok(!l.ids.slice(1, -1).includes(b), `${a}->${b}`);
    }
  }
});

test('B11 route reuse: a line is not re-boarded after a walk that it could have carried the rider along (BUG-4)', () => {
  // O -> X on L, walk X -> Y (Y is on L, after X), then L again from Y. Rule V7 forbids this.
  const p = createPlanner(net({
    stops: [{ id: 'O', ...at(0) }, { id: 'X', ...at(200) }, { id: 'Y', ...at(260) }, { id: 'D', ...at(600) }],
    routes: [{ id: 'L', stops: ['O', 'X', 'Y', 'D'] }],
    connections: [walk('X', 'Y')]
  }));
  for (const j of p.plan('O', 'D').journeys) {
    const lines = j.legs.filter(l => l.type === 'ride').map(l => l.line);
    assert.equal(new Set(lines).size, lines.length, 'line repeated');
  }
});

test('B12 fare accumulation: a journey fare equals the sum of its legs; student fare never exceeds it', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      assert.equal(j.fare, j.legs.reduce((s, l) => s + l.fare, 0));
      assert.ok(j.studentFare <= j.fare);
    }
  }
});

test('B13 duplicate names: stops and stations with the same name are not yet distinguished in the UI (BUG-5, out of Phase 2)',
  { todo: 'BUG-5: six place names appear twice (bus stop and station at the same spot). The UI does not yet mark them as one place' }, () => {
    const names = {};
    [...D.stations, ...D.stops].forEach(p => (names[p.en] = (names[p.en] || 0) + 1));
    assert.deepEqual(Object.keys(names).filter(n => names[n] > 1), []);
  });

// ===========================================================================
// C. RANKING
// ===========================================================================
test('C1 each category is the true optimum of its own measure, across all pairs', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const r = pl.plan(a, b);
    if (!r.journeys.length) continue;
    const c = r.categories;
    for (const j of r.journeys) {
      assert.ok(c.cheapest.fare <= j.fare);
      assert.ok(c.fastest.minutes <= j.minutes);
      assert.ok(c.fewestTransfers.transfers <= j.transfers);
      assert.ok(c.easiest.legCount <= j.legCount);
    }
  }
});

test('C2 independence: a journey may win several categories, and every category is reported', () => {
  const r = pl.plan('B-UT4', 'B-FG');
  assert.ok(Object.values(r.categories).every(Boolean));
  assert.equal(r.sections.length, 4);
});

test('C3 alternatives: capped at five, and they may repeat category winners (nothing is hidden) (BUG-8)', () => {
  const r = pl.plan('B-UT4', 'B-FG');
  assert.ok(r.alternatives.length <= 5);
  const winners = new Set(Object.values(r.categories));
  assert.ok(r.alternatives.some(a => winners.has(a.journey)), 'winners should also be listed as alternatives where they rank');
});

test('C4 alternatives are ordered by composite score', () => {
  const r = pl.plan('B-UT4', 'B-MJ');
  for (let i = 1; i < r.alternatives.length; i++) {
    assert.ok(r.alternatives[i - 1].journey.score <= r.alternatives[i].journey.score);
  }
});

// ===========================================================================
// D. WALKING
// ===========================================================================
test('D1 walking links are unverified: no walk leg is presented as verified', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      for (const l of j.legs) if (l.type === 'walk') assert.equal(l.verified, false);
    }
  }
});

test('D2 walking distance is straight-line x detour; the factor is an assumption, not measured', () => {
  assert.equal(D.meta.detour, 1.25);
  assert.match(D.meta.status, /DRAFT/);
});

test('D3 walking threshold: a declared 300 m straight-line connection (375 m walk) is used', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(300) }, { id: 'C', ...at(1000) }, { id: 'D', ...at(1300) }],
    routes: [{ id: 'L1', stops: ['A', 'C'] }, { id: 'L2', stops: ['B', 'D'] }],
    connections: [walk('A', 'B')]
  }));
  assert.ok(p.plan('A', 'B').journeys.some(j => j.legs.length === 1 && j.legs[0].type === 'walk'));
});

test('D4 walking threshold: a declared 340 m straight-line connection (425 m walk) is rejected with a reason', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(340) }, { id: 'C', ...at(1000) }, { id: 'D', ...at(1340) }],
    routes: [{ id: 'L1', stops: ['A', 'C'] }, { id: 'L2', stops: ['B', 'D'] }],
    connections: [walk('A', 'B')]
  }));
  const r = p.plan('A', 'B');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'connectionRejected' && /exceeds/.test(w.reason)));
});

// ===========================================================================
// E. FARES
// ===========================================================================
test('E1 bus fare = max(minFare, round(km x rate)) for every ride in every journey', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) for (const l of j.legs) {
      if (l.mode !== 'bus') continue;
      const rate = D.rates[D.routes.find(r => r.id === l.line).type];
      assert.equal(l.fare, Math.max(rate.minFare, Math.round(l.km * rate.perKm)), l.line);
    }
  }
});

test('E2 CNG reference = meter formula on estimated road distance', () => {
  const m = D.cngMeter;
  for (const a of ids.slice(0, 10)) for (const b of ids.slice(0, 10)) {
    if (a === b) continue;
    const k = hav(pl.places[a], pl.places[b]) * D.meta.detour / 1000;
    const want = k <= 2 ? m.first2km : Math.round(m.first2km + (k - 2) * m.perKmAfter);
    assert.equal(pl.cngReference(a, b), want);
  }
});

test('E3 metro legs are always labelled UNVERIFIED', () => {
  for (const j of pl.plan('UN', 'MJ').journeys) for (const l of j.legs) {
    if (l.mode === 'mrt') assert.equal(l.fareStatus, 'UNVERIFIED');
  }
});

// ===========================================================================
// F. ENGINE RULES ON FIXTURES
// ===========================================================================
test('F1 unreachable destination: no journeys and an explicit coverage warning', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(0) }, { id: 'Z', ...at(5000) }],
    routes: [{ id: 'L1', stops: ['A', 'B'] }]
  }));
  const r = p.plan('A', 'Z');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'noCoverage' && w.place === 'Z'));
});

test('F2 invalid transfer: two routes 2 km apart with no connection produce no journey', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'X', ...at(100) }, { id: 'Y', ...at(2100) }, { id: 'D', ...at(2200) }],
    routes: [{ id: 'L1', stops: ['A', 'X'] }, { id: 'L2', stops: ['Y', 'D'] }]
  }));
  assert.equal(p.plan('A', 'D').journeys.length, 0);
});

test('F3 multi-transfer: a three-ride chain is found when the limit allows it', () => {
  const p = createPlanner(net({
    stops: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((id, i) => ({ id, ...at(i * 100) })),
    routes: [{ id: 'L1', stops: ['A', 'B'] }, { id: 'L2', stops: ['B', 'C', 'D'] }, { id: 'L3', stops: ['D', 'E', 'F'] }]
  }));
  assert.ok(p.plan('A', 'F').journeys.some(j => j.rides === 3));
});

test('F4 multi-transfer limit: no journey has more than three rides', () => {
  const p = createPlanner(net({
    stops: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((id, i) => ({ id, ...at(i * 100) })),
    routes: [{ id: 'L1', stops: ['A', 'B'] }, { id: 'L2', stops: ['B', 'C'] }, { id: 'L3', stops: ['C', 'D'] }, { id: 'L4', stops: ['D', 'E'] }]
  }));
  assert.ok(p.plan('A', 'E').journeys.every(j => j.rides <= 3));
});

test('F5 duplicate stop in one route is rejected: the planner refuses to build (BUG-6)', () => {
  assert.throws(() => createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(100) }],
    routes: [{ id: 'L1', stops: ['A', 'B', 'A'] }]
  })), /more than once/);
});

test('F6 reverse journeys have the same fare and time on a two-way fixture route', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(1000) }, { id: 'C', ...at(2000) }],
    routes: [{ id: 'L', stops: ['A', 'B', 'C'] }]
  }));
  const f = p.plan('A', 'C').journeys[0], r = p.plan('C', 'A').journeys[0];
  assert.equal(f.fare, r.fare);
  assert.equal(f.minutes, r.minutes);
});

test('F7 approved status: a bus-only journey with approved route, rate and direction is verified', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(1000) }],
    routes: [{ id: 'L', stops: ['A', 'B'] }], status: 'approved', rateStatus: 'approved', dirStatus: 'approved'
  }));
  assert.equal(p.plan('A', 'B').journeys.find(j => j.rides === 1).confidence, 'verified');
});

test('F8 one unverified fare keeps the whole journey estimated', () => {
  const p = createPlanner(net({
    stops: [{ id: 'A', ...at(0) }, { id: 'B', ...at(1000) }],
    routes: [{ id: 'L', stops: ['A', 'B'] }], status: 'approved', rateStatus: 'unverified', dirStatus: 'approved'
  }));
  assert.equal(p.plan('A', 'B').journeys.find(j => j.rides === 1).confidence, 'estimated');
});

// ===========================================================================
// G. ALL ORIGIN-DESTINATION PAIRS
// ===========================================================================
test('G1 every ordered pair of the 33 places is planned without error', () => {
  let n = 0;
  for (const a of ids) for (const b of ids) { if (a === b) continue; pl.plan(a, b); n++; }
  assert.equal(n, ids.length * (ids.length - 1));
});

test('G2 every pair of distinct places (not at the same spot) returns at least one journey', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const r = pl.plan(a, b);
    if (r.warnings.some(w => w.key === 'samePlace')) continue;
    assert.ok(r.journeys.length > 0, `${a}->${b}`);
  }
});

test('G3 every journey starts at origin, ends at destination, and respects all limits', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      assert.equal(j.ids[0], a);
      assert.equal(j.ids.at(-1), b);
      assert.ok(j.rides <= D.search.maxRides);
      assert.ok(j.walkM <= D.search.maxTripWalkM);
      assert.ok(j.minutes <= D.search.maxJourneyMin);
    }
  }
});

test('G4 performance: all pairs are planned in under 10 seconds', () => {
  const t = Date.now();
  for (const a of ids) for (const b of ids) if (a !== b) pl.plan(a, b);
  assert.ok(Date.now() - t < 10000);
});
