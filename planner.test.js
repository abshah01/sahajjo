// Run: node --test tests/planner.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlanner } = require('../data/engine.js');
const D = require('../data/transit.json');

const pl = createPlanner(D);
const placeIds = Object.keys(pl.places);

// Synthetic network for rules the real data does not exercise. Walks exist only where declared.
function fixture({ approved = false, farAway = false, connections = [] } = {}) {
  const st = approved ? 'approved' : 'unverified';
  return {
    meta: { detour: 1.25 },
    speeds: { busKmh: 12, busBoardMin: 4, cngKmh: 18, cngBoardMin: 2, metroMinPerStation: 2.5, metroBoardMin: 5 },
    walking: { maxWalkM: 400, walkKmh: 4.8, status: 'unverified' },
    ranking: { transferPenalty: 6, walkWeight: 1.5, fareWeight: 0.1 },
    search: { maxRides: 3, maxWalkLegs: 2, maxTripWalkM: 800, maxJourneyMin: 180, maxExploredPaths: 200000 },
    rates: { large: { perKm: 2.42, minFare: 10, status: st } },
    student: { discount: 0.5, minFare: 5 },
    cngMeter: { first2km: 40, perKmAfter: 12 },
    metro: { fareStatus: 'UNVERIFIED' },
    stations: [],
    connections,
    stops: [
      { id: 'A', en: 'A', bn: 'A', lat: 23.775, lng: 90.400 },
      { id: 'X1', en: 'X1', bn: 'X1', lat: 23.780, lng: 90.400 },
      { id: 'Y1', en: 'Y1', bn: 'Y1', lat: farAway ? 23.800 : 23.7805, lng: 90.400 }, // about 70 m from X1, or 2.5 km away
      { id: 'D', en: 'D', bn: 'D', lat: 23.790, lng: 90.400 }
    ],
    routes: [
      { id: 'rA', name: { en: 'rA', bn: 'rA' }, type: 'large', status: st, operators: ['op'], stops: ['A', 'X1'],
        direction: { status: st, allowed: ['forward', 'reverse'] } },
      { id: 'rB', name: { en: 'rB', bn: 'rB' }, type: 'large', status: st, operators: ['op'], stops: ['Y1', 'D'],
        direction: { status: st, allowed: ['forward', 'reverse'] } }
    ]
  };
}
const walkConn = (from, to) => ({ id: `C-${from}-${to}`, from, to, type: 'walk', verification: 'unverified' });

// ---- data integrity -------------------------------------------------------
test('every route is well formed, references existing stops, and is marked unverified', () => {
  const ids = new Set(D.stops.map(s => s.id));
  for (const r of D.routes) {
    assert.ok(r.stops.length >= 2, r.id);
    for (const s of r.stops) assert.ok(ids.has(s), `${r.id} -> ${s}`);
    assert.ok(r.operators.length >= 1, r.id);
    assert.equal(r.status, 'unverified', r.id);
  }
});

test('route summary fare follows max(minFare, round(km x rate))', () => {
  for (const r of D.routes) {
    const s = pl.routeSummary(r), rate = D.rates[r.type];
    assert.equal(s.fare, Math.max(rate.minFare, Math.round(s.km * rate.perKm)), r.id);
    assert.ok(s.studentFare <= s.fare);
  }
});

// ---- result categories ----------------------------------------------------
test('categories are the true optimum of their own measure, across every pair of places', () => {
  for (const a of placeIds) for (const b of placeIds) {
    if (a === b) continue;
    const r = pl.plan(a, b);
    if (!r.journeys.length) continue;
    const { cheapest, fastest, fewestTransfers, easiest } = r.categories;
    for (const j of r.journeys) {
      assert.ok(cheapest.fare <= j.fare, `cheapest ${a}->${b}`);
      assert.ok(fastest.minutes <= j.minutes, `fastest ${a}->${b}`);
      assert.ok(fewestTransfers.transfers <= j.transfers, `fewest transfers ${a}->${b}`);
      assert.ok(easiest.legCount <= j.legCount, `easiest ${a}->${b}`);
    }
  }
});

test('alternatives are capped at five and ordered by composite score', () => {
  const r = pl.plan('B-UT4', 'B-MJ');
  assert.ok(r.alternatives.length <= 5);
  for (let i = 1; i < r.alternatives.length; i++) {
    assert.ok(r.alternatives[i - 1].journey.score <= r.alternatives[i].journey.score);
  }
});

// ---- usable journeys only ------------------------------------------------
test('no returned journey has back-to-back walks, repeated places, or same-line consecutive rides', () => {
  for (const a of placeIds.slice(0, 12)) for (const b of placeIds) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      const seen = new Set();
      j.legs.forEach((l, i) => {
        const prev = j.legs[i - 1];
        if (l.type === 'walk' && prev && prev.type === 'walk') assert.fail('walk after walk');
        if (l.type === 'ride' && prev && prev.type === 'ride' && prev.line === l.line) assert.fail('same line twice');
        if (l.type === 'walk') assert.ok(l.walkM <= D.walking.maxWalkM, 'walk over limit');
        l.ids.slice(1).forEach(id => { assert.ok(!seen.has(id) || id === b, `repeat ${id}`); seen.add(id); });
      });
      assert.equal(j.ids[0], a);
      assert.equal(j.ids.at(-1), b);
      assert.ok(j.rides <= D.search.maxRides);
      assert.ok(j.walkM <= D.search.maxTripWalkM);
      assert.ok(j.minutes <= D.search.maxJourneyMin);
    }
  }
});

// ---- combinations the network can support ---------------------------------
test('every combination type is reachable somewhere in the network', () => {
  const found = {
    'Direct bus': false, 'Bus -> Bus': false, 'Bus -> Metro': false, 'Metro -> Bus': false,
    'Bus -> Metro -> Bus': false, 'Metro only': false, 'Walk + Bus': false, 'Walk + Metro': false
  };
  // Change-at-the-same-place legs are not walking and are ignored in the signature.
  const sig = j => j.legs.filter(l => l.type !== 'transfer')
    .map(l => (l.type === 'walk' ? 'W' : l.mode === 'bus' ? 'B' : 'M')).join('');
  for (const a of placeIds) for (const b of placeIds) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      const s = sig(j);
      if (s === 'B') found['Direct bus'] = true;
      if (s === 'BB') found['Bus -> Bus'] = true;
      if (s === 'BM' || s === 'BWM') found['Bus -> Metro'] = true;
      if (s === 'MB' || s === 'MWB') found['Metro -> Bus'] = true;
      if (/B(W?)M(W?)B/.test(s)) found['Bus -> Metro -> Bus'] = true;
      if (s === 'M') found['Metro only'] = true;
      if (/^W+B/.test(s)) found['Walk + Bus'] = true;
      if (/^W+M/.test(s)) found['Walk + Metro'] = true;
    }
  }
  const missing = Object.entries(found).filter(([, v]) => !v).map(([k]) => k);
  assert.deepEqual(missing, [], `not reachable with the current data: ${missing.join(', ')}`);
});

// ---- walking and limits (synthetic network) -------------------------------
test('a declared walking connection links two nearby stops, so a bus transfer with a short walk is found', () => {
  const r = createPlanner(fixture({ connections: [walkConn('X1', 'Y1')] })).plan('A', 'D');
  const j = r.journeys.find(j => j.legs.map(l => l.type).join() === 'ride,walk,ride');
  assert.ok(j, 'expected ride -> walk -> ride');
  assert.ok(j.walkM > 0 && j.walkM <= 400);
  assert.equal(j.transfers, 1);
});

test('stops too far apart produce no transfer journey, even with no connection declared', () => {
  const r = createPlanner(fixture({ farAway: true })).plan('A', 'D');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'noJourney'));
});

test('an unknown place returns no journeys and an explicit warning', () => {
  const r = pl.plan('NOT-A-PLACE', 'B-FG');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'unknownPlace'));
});

// ---- verification status --------------------------------------------------
test('in the current dataset no journey is "verified"', () => {
  for (const a of placeIds.slice(0, 10)) for (const b of placeIds) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) assert.equal(j.confidence, 'estimated');
  }
});

test('a journey made only of approved bus rides, with no walking, is "verified"', () => {
  const r = createPlanner(fixture({ approved: true })).plan('A', 'X1');
  const direct = r.journeys.find(j => j.rides === 1 && j.walkM === 0);
  assert.ok(direct);
  assert.equal(direct.confidence, 'verified');
});

test('the metro fare is always marked unverified', () => {
  for (const a of placeIds) for (const b of placeIds) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      for (const l of j.legs) if (l.mode === 'mrt') assert.equal(l.verified, false);
    }
  }
});
