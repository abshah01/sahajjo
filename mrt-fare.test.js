// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { mrtFare } = require('../data/fare.js');
const D = require('../data/transit.json');

const ids = D.stations.map(s => s.id);

test('dataset has the 16 stations, Uttara North to Motijheel, with no Kamalapur yet', () => {
  assert.equal(ids.length, 16);
  assert.equal(ids[0], 'UN');
  assert.equal(ids[ids.length - 1], 'MJ');
  assert.ok(!D.stations.some(s => /kamal/i.test(s.en)), 'Kamalapur is not operational');
});

test('every ordered station pair (240, including terminals) returns a fare within 20–100', () => {
  let count = 0;
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const f = mrtFare(D, a, b);
    assert.ok(Number.isFinite(f) && f >= 20 && f <= 100, `${a}->${b} = ${f}`);
    count++;
  }
  assert.equal(count, 16 * 15);
});

test('fares are symmetric (A to B equals B to A)', () => {
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    assert.equal(mrtFare(D, a, b), mrtFare(D, b, a), `${a}<->${b}`);
  }
});

test('fare never decreases as the station gap grows', () => {
  let prev = 0;
  for (let gap = 1; gap <= 15; gap++) {
    const f = mrtFare(D, ids[0], ids[gap]);
    assert.ok(f >= prev, `gap ${gap}: ${f} < ${prev}`);
    prev = f;
  }
});

test('terminal-to-terminal pair uses the longest band', () => {
  assert.equal(mrtFare(D, 'UN', 'MJ'), 100);
});

test('invalid pairs throw: same station, unknown id, and Kamalapur', () => {
  assert.throws(() => mrtFare(D, 'UN', 'UN'), /same station/);
  assert.throws(() => mrtFare(D, 'UN', 'XX'), /Unknown station/);
  assert.throws(() => mrtFare(D, 'UN', 'KMP'), /Unknown station/);
});

test('missing fare band throws instead of returning a value', () => {
  const broken = { ...D, mrtFareBands: D.mrtFareBands.slice(0, -1) }; // drop the 100-taka band
  assert.throws(() => mrtFare(broken, 'UN', 'MJ'), /No fare band/);
});

test('MRT Pass discount is applied separately from the regular fare', () => {
  const regular = mrtFare(D, 'UN', 'UC'); // 20
  assert.equal(regular, 20);
  assert.equal(Math.round(regular * (1 - D.mrtPassDiscount)), 18);
});

test('dataset still marks metro fares as UNVERIFIED', () => {
  assert.equal(D.metro.fareStatus, 'UNVERIFIED');
});
