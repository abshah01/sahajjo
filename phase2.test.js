// Phase 2 regression suite. Run: node --test tests/phase2.test.js
// One group per defect in docs/validation-report.md (BUG-1 ... BUG-8, plus direction and schema).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createPlanner } = require('../data/engine.js');
const { validate } = require('../data/validate.js');
const D = require('../data/transit.json');

const root = path.join(__dirname, '..');
const pl = createPlanner(D);
const ids = Object.keys(pl.places);
const at = m => ({ lat: 23.78 + m / 111190, lng: 90.40 });
const base = () => ({
  meta: { detour: 1.25 },
  speeds: { busKmh: 12, busBoardMin: 4, cngKmh: 18, cngBoardMin: 2, metroMinPerStation: 2.5, metroBoardMin: 5 },
  walking: { maxWalkM: 400, walkKmh: 4.8, status: 'unverified' },
  ranking: { transferPenalty: 6, walkWeight: 1.5, fareWeight: 0.1 },
  search: { maxRides: 3, maxWalkLegs: 2, maxTripWalkM: 800, maxJourneyMin: 180, maxExploredPaths: 200000 },
  rates: { large: { perKm: 2.42, minFare: 10, status: 'unverified' } },
  student: { discount: 0.5, minFare: 5 },
  cngMeter: { first2km: 40, perKmAfter: 12 },
  metro: { fareStatus: 'UNVERIFIED' },
  stations: [], connections: [], stops: [], routes: []
});
const route = (id, stops, extra = {}) => ({
  id, name: { en: id, bn: id }, type: 'large', operators: ['op'], status: 'unverified',
  direction: { status: 'unverified', allowed: ['forward', 'reverse'] }, stops, ...extra
});
const stop = (id, m, extra = {}) => ({ id, en: id, bn: id, ...at(m), ...extra });

// ===========================================================================
// PRIORITY 1 — BUG-1 and BUG-2: zero-distance walking
// ===========================================================================
test('BUG-1 regression: no walk leg has zero distance anywhere in the real network', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) for (const l of j.legs) {
      if (l.type === 'walk') assert.ok(l.walkM > 0, `${a}->${b}`);
    }
  }
});

test('BUG-1 regression: a co-located stop and station are joined by a transfer leg, not a walk', () => {
  const f = base();
  f.stops = [stop('S', 0), stop('X', 1000)];
  f.stations = [{ id: 'T', en: 'T', bn: 'T', ...at(0) }];
  f.routes = [route('L', ['S', 'X'])];
  f.connections = [{ id: 'C-S-T', from: 'S', to: 'T', type: 'same-place', verification: 'unverified' }];
  const r = createPlanner(f).plan('T', 'X');
  const j = r.journeys.find(j => j.legs.length === 2);
  assert.ok(j, 'expected transfer then ride');
  assert.deepEqual(j.legs.map(l => l.type), ['transfer', 'ride']);
  assert.equal(j.walkM, 0);
});

test('BUG-1 regression: a declared same-place connection between distant places is invalid data (fail closed)', () => {
  const f = base();
  f.stops = [stop('S', 0), stop('X', 1000)];
  f.routes = [route('L', ['S', 'X'])];
  f.connections = [{ id: 'C-bad', from: 'S', to: 'X', type: 'same-place', verification: 'unverified' }];
  assert.ok(validate(f).errors.some(e => e.code === 'SAME_PLACE_TOO_FAR'));
  assert.throws(() => createPlanner(f), /Invalid dataset/);
});

test('BUG-2 regression: places at the same spot return samePlace and no journeys', () => {
  const r = pl.plan('M10', 'B-MP10');
  assert.equal(r.journeys.length, 0);
  assert.ok(r.warnings.some(w => w.key === 'samePlace'));
});

test('BUG-2 regression: no returned journey is made only of zero-distance legs', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const j of pl.plan(a, b).journeys) {
      assert.ok(j.rides > 0 || j.walkM > 0, `${a}->${b} zero-distance journey`);
    }
  }
});

// ===========================================================================
// PRIORITY 2 — BUG-8: category results
// ===========================================================================
test('BUG-8 regression: a journey that wins several categories is reported under each of them', () => {
  const r = pl.plan('B-UT4', 'B-FG');
  const winners = r.sections.map(s => s.journey);
  const same = winners.filter(j => j === r.categories.easiest);
  assert.ok(same.length >= 2, 'expected one journey to win at least two categories');
  for (const s of r.sections) assert.ok(s.journey, `${s.key} has no journey`);
});

test('BUG-8 regression: every category has its own title, rule text and metrics', () => {
  const r = pl.plan('B-UT4', 'B-MJ');
  assert.equal(r.sections.length, 4);
  for (const s of r.sections) {
    assert.ok(s.title.en && s.title.bn, s.key);
    assert.ok(s.rule.en && s.rule.bn, s.key);
    assert.ok(Number.isFinite(s.metrics.fare) && Number.isFinite(s.metrics.minutes), s.key);
    assert.ok(Array.isArray(s.runnersUp));
  }
});

test('BUG-8 regression: each ranking is sorted by its own rule, not by another category', () => {
  const r = pl.plan('B-UT4', 'B-MJ');
  const checks = {
    easiest: (a, b) => a.legCount - b.legCount || a.walkM - b.walkM,
    cheapest: (a, b) => a.fare - b.fare,
    fastest: (a, b) => a.minutes - b.minutes,
    fewestTransfers: (a, b) => a.transfers - b.transfers
  };
  for (const [k, cmp] of Object.entries(checks)) {
    const list = r.rankings[k];
    for (let i = 1; i < list.length; i++) assert.ok(cmp(list[i - 1], list[i]) <= 0, `${k} not sorted at ${i}`);
  }
});

test('BUG-8 regression: rankings are deterministic (ties break on a stable journey signature)', () => {
  const a = createPlanner(D).plan('B-GBT', 'B-MP1'), b = createPlanner(D).plan('B-GBT', 'B-MP1');
  assert.deepEqual(a.sections.map(s => s.journey.signature), b.sections.map(s => s.journey.signature));
});

test('BUG-8 regression: the interface renders every category winner and no "same as above" placeholder', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(!/Same journey as above/.test(html), 'placeholder text still present');
  assert.ok(!/isFirst/.test(html), 'first-occurrence suppression still present');
});

test('BUG-8 regression: the interface, run in a sandbox, shows each category card for a shared winner', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const elements = {};
  const el = id => elements[id] || (elements[id] = { id, innerHTML: '', textContent: '', value: '', dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} } });
  const ctx = {
    document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null },
    fetch: () => new Promise(() => {}), console, setTimeout: () => 0, Date, Math, Object, Array, Promise, JSON, Map, Set, Number, String, Intl
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'data/fare.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'data/validate.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'data/engine.js'), 'utf8'), ctx);
  vm.runInContext(scripts[scripts.length - 1], ctx);
  vm.runInContext(`D = ${JSON.stringify(D)}; planner = window.DhakaPlanner.createPlanner(D); P = planner.places;
    wire($('fromIn'), $('fromDd'), 'from'); wire($('toIn'), $('toDd'), 'to'); renderTop(); browse();
    S.from = P['B-UT4']; S.to = P['B-FG']; search();`, ctx);
  const out = elements.results.innerHTML;
  for (const t of ['Easiest', 'Cheapest', 'Fastest', 'Fewest transfers']) assert.ok(out.includes(t), `missing ${t}`);
  assert.ok(!out.includes('Same journey as above'));
  const cards = (out.match(/class="opt/g) || []).length;
  assert.ok(cards >= 4 + 1, `expected at least 5 cards, got ${cards}`);
});

// ===========================================================================
// PRIORITY 3 — BUG-3: station links
// ===========================================================================
test('BUG-3 regression: every connection has an audit entry (nothing is silently discarded)', () => {
  assert.equal(pl.connectionAudit.length, D.connections.length);
  for (const c of D.connections) assert.ok(pl.connectionAudit.some(a => a.id === c.id), c.id);
});

test('BUG-3 regression: a rejected link names its reason and is reported when it touches the query', () => {
  const rej = pl.connectionAudit.find(c => c.id === 'C-UT4-UC');
  assert.equal(rej.status, 'rejected');
  assert.match(rej.reason, /861 m exceeds the 400 m limit/);
  assert.ok(pl.plan('B-UT4', 'B-FG').warnings.some(w => w.key === 'connectionRejected' && w.connId === 'C-UT4-UC'));
});

test('BUG-3 regression: an accepted walk link produces a walking connection with its distance', () => {
  const acc = pl.connectionAudit.find(c => c.id === 'C-AGN-AG');
  assert.equal(acc.status, 'accepted');
  assert.equal(acc.estWalkM, 116);
  const j = pl.plan('AG', 'B-AGN').journeys.find(j => j.legs.length === 1 && j.legs[0].type === 'walk');
  assert.ok(j && j.legs[0].connId === 'C-AGN-AG');
});

test('BUG-3 regression: a stop.station field with no connection record is an error', () => {
  const bad = { ...D, connections: [] };
  assert.ok(validate(bad).errors.some(e => e.code === 'STATION_LINK_NOT_RECORDED'));
});

test('BUG-3 regression: a stop.station field naming an unknown station is an error', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.stops[2].station = 'NOPE';
  assert.ok(validate(bad).errors.some(e => e.code === 'INVALID_STATION_LINK'));
});

test('BUG-3 regression: a connection that names a missing place is an error', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.connections[0].to = 'GHOST';
  assert.ok(validate(bad).errors.some(e => e.code === 'MISSING_CONN_TO'));
});

// ===========================================================================
// PRIORITY 4 — BUG-4: route reuse
// ===========================================================================
test('BUG-4 regression: a line is not re-boarded after a walk it could have stayed on', () => {
  const f = base();
  f.stops = [stop('O', 0), stop('X', 200), stop('Y', 260), stop('D', 600)];
  f.routes = [route('L', ['O', 'X', 'Y', 'D'])];
  f.connections = [{ id: 'C-XY', from: 'X', to: 'Y', type: 'walk', verification: 'unverified' }];
  const r = createPlanner(f).plan('O', 'D');
  for (const j of r.journeys) {
    const lines = j.legs.filter(l => l.type === 'ride').map(l => l.line);
    assert.equal(new Set(lines).size, lines.length);
  }
});

test('BUG-4 regression: a legitimate line reuse over a separate stretch is still allowed', () => {
  // L: O, X, P, Q. M: X, R. Walk R to P (170 m straight). Ride L from P to Q, which does not overlap O–X.
  const f = base();
  f.stops = [stop('O', 0), stop('X', 200), stop('P', 400), stop('Q', 600), stop('R', 230)];
  f.routes = [route('L', ['O', 'X', 'P', 'Q']), route('M', ['X', 'R'])];
  f.connections = [{ id: 'C-RP', from: 'R', to: 'P', type: 'walk', verification: 'unverified' }];
  const r = createPlanner(f).plan('O', 'Q');
  const legit = r.journeys.find(j => j.legs.map(l => (l.type === 'ride' ? l.line : l.type)).join() === 'L,M,walk,L');
  assert.ok(legit, 'expected L, M, walk, L to remain valid');
});

test('BUG-4 regression: journeys that share a stop with other journeys are not rejected', () => {
  const r = pl.plan('B-UT4', 'B-FG');
  assert.ok(r.journeys.some(j => j.rides === 1 && j.legs[0].line === 'R01'));
  assert.ok(r.journeys.some(j => j.rides === 2));
});

// ===========================================================================
// PRIORITY 5 — BUG-6, BUG-7: schema integrity
// ===========================================================================
test('BUG-6 regression: a duplicate stop within one route sequence is rejected', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[0].stops.push(bad.routes[0].stops[0]);
  assert.ok(validate(bad).errors.some(e => e.code === 'DUP_STOP_IN_ROUTE'));
  assert.throws(() => createPlanner(bad), /Invalid dataset/);
});

test('BUG-7 regression: duplicate stop ids are rejected', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.stops.push({ ...bad.stops[0] });
  assert.ok(validate(bad).errors.some(e => e.code === 'DUP_STOP_ID'));
});

test('BUG-7 regression: duplicate route ids are rejected', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes.push({ ...bad.routes[0] });
  assert.ok(validate(bad).errors.some(e => e.code === 'DUP_ROUTE_ID'));
});

test('BUG-7 regression: duplicate connection ids are rejected', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.connections.push({ ...bad.connections[0] });
  assert.ok(validate(bad).errors.some(e => e.code === 'DUP_CONNECTION_ID'));
});

test('BUG-7 regression: a route referencing a missing stop is rejected', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[1].stops[0] = 'B-GHOST';
  assert.ok(validate(bad).errors.some(e => e.code === 'MISSING_STOP_REF'));
});

test('BUG-7 regression: a route that lists a station as a bus stop is an invalid sequence', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[0].stops[0] = 'UN';
  assert.ok(validate(bad).errors.some(e => e.code === 'ROUTE_USES_STATION'));
});

test('BUG-7 regression: a route with fewer than two stops is an invalid sequence', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[0].stops = ['B-UT4'];
  assert.ok(validate(bad).errors.some(e => e.code === 'ROUTE_TOO_SHORT'));
});

test('BUG-7 regression: the real dataset passes validation with zero errors', () => {
  assert.deepEqual(validate(D).errors, []);
});

test('BUG-7 regression: the schema lists the new record types and rejects a bad direction status', () => {
  const schema = require('../data/transit.schema.json');
  assert.ok(schema.properties.connections && schema.required.includes('connections'));
  assert.deepEqual(schema.properties.routes.items.properties.direction.properties.status.enum,
    ['unverified', 'two-way', 'one-way', 'approved']);
});

// ===========================================================================
// PRIORITY 6 — route directionality
// ===========================================================================
test('DIR regression: every real route has a direction record labelled unverified, and no reverse route was invented', () => {
  assert.equal(D.routes.length, 10);
  for (const r of D.routes) {
    assert.equal(r.direction.status, 'unverified', r.id);
    assert.deepEqual(r.direction.allowed, ['forward', 'reverse'], r.id);
  }
});

test('DIR regression: a one-way route forbids the reverse ride', () => {
  const f = base();
  f.stops = [stop('A', 0), stop('B', 1000)];
  f.routes = [route('L', ['A', 'B'], { direction: { status: 'one-way', allowed: ['forward'] } })];
  const p = createPlanner(f);
  assert.ok(p.plan('A', 'B').journeys.some(j => j.rides === 1));
  assert.equal(p.plan('B', 'A').journeys.filter(j => j.rides === 1).length, 0);
});

test('DIR regression: rides on an unverified direction are flagged, and their journeys are estimated', () => {
  const j = pl.plan('B-UT4', 'B-FG').journeys.find(j => j.rides === 1);
  assert.equal(j.legs[0].directionStatus, 'unverified');
  assert.equal(j.confidence, 'estimated');
});

test('DIR regression: a one-way route that lists two directions is an error', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[0].direction = { status: 'one-way', allowed: ['forward', 'reverse'] };
  assert.ok(validate(bad).errors.some(e => e.code === 'ONE_WAY_MISMATCH'));
});

test('DIR regression: an unknown direction status is an error', () => {
  const bad = JSON.parse(JSON.stringify(D));
  bad.routes[0].direction.status = 'probably';
  assert.ok(validate(bad).errors.some(e => e.code === 'BAD_DIRECTION_STATUS'));
});

// ===========================================================================
// Removed unused configuration (BUG-9)
// ===========================================================================
test('BUG-9 regression: the unused transferMin setting is removed and nothing reads it', () => {
  assert.equal(D.speeds.transferMin, undefined);
  assert.ok(!/transferMin/.test(fs.readFileSync(path.join(root, 'data/engine.js'), 'utf8')));
});

// ===========================================================================
// Preservation: fares and station data are unchanged
// ===========================================================================
test('PRESERVE: official-status fare fields are untouched and still unverified', () => {
  assert.deepEqual(Object.keys(D.rates), ['large', 'mini', 'cng_bus']);
  assert.equal(D.rates.large.perKm, 2.42);
  assert.equal(D.rates.mini.perKm, 2.32);
  assert.equal(D.rates.cng_bus.perKm, 2.15);
  assert.equal(D.metro.fareStatus, 'UNVERIFIED');
});

test('PRESERVE: every original stop.station field is still present in the data', () => {
  const withStation = D.stops.filter(s => s.station).map(s => `${s.id}:${s.station}`).sort();
  assert.deepEqual(withStation, ['B-AGN:AG', 'B-DU:DU', 'B-FG:FG', 'B-KBZ:KBZ', 'B-MJ:MJ', 'B-MP10:M10', 'B-SB:SB', 'B-UT4:UC']);
});

test('PRESERVE: the whole network is still connected (every distinct pair has a journey)', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const r = pl.plan(a, b);
    if (r.warnings.some(w => w.key === 'samePlace')) continue;
    assert.ok(r.journeys.length > 0, `${a}->${b}`);
  }
});
