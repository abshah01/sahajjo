import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCngFare, haversineKm, planJourneys } from '../src/lib/router.js';

test('haversine distance is positive and symmetric', () => {
  const a = { lat: 23.8103, lng: 90.4125 };
  const b = { lat: 23.8759, lng: 90.3795 };
  assert.ok(haversineKm(a, b) > 0);
  assert.ok(Math.abs(haversineKm(a, b) - haversineKm(b, a)) < 1e-9);
});

test('CNG reference fare follows first 2km plus additional km and waiting', () => {
  assert.equal(calculateCngFare(2), 40);
  assert.equal(calculateCngFare(5, 3), 40 + 3 * 12 + 3 * 2);
});

test('journey planner returns alternatives for Mirpur 10 to Motijheel', () => {
  const journeys = planJourneys('mirpur-10', 'motijheel');
  assert.ok(journeys.length >= 1);
  assert.ok(journeys.every((j) => j.totalFare >= 0 && j.minutes > 0));
  assert.ok(journeys.some((j) => j.legs.some((leg) => leg.mode === 'metro')));
});

test('student fare does not exceed regular fare', () => {
  const regular = planJourneys('mirpur-10', 'motijheel');
  const student = planJourneys('mirpur-10', 'motijheel', { student: true });
  assert.ok(student.length > 0 && regular.length > 0);
  assert.ok(student[0].totalFare <= regular[0].totalFare);
});

test('planner can combine bus and metro when a transfer is represented in the graph', () => {
  const journeys = planJourneys('badda', 'karwan-bazar');
  assert.ok(journeys.some((journey) => journey.edges.some((edge) => edge.mode === 'bus') && journey.edges.some((edge) => edge.mode === 'metro')));
});

test('official fare-chart route uses published stop distances and is clearly classified', async () => {
  const { planJourneys } = await import('../src/lib/router.js');
  const journeys = planJourneys('demra-staff-quarters', 'basila');
  assert.ok(journeys.length > 0);
  assert.equal(journeys[0].confidence, 'official_chart_sequence');
  assert.equal(journeys[0].totalKm, 23.5);
});

test('stops without coordinates do not create invalid walking edges', async () => {
  const { planJourneys } = await import('../src/lib/router.js');
  const journeys = planJourneys('manikdi-ecb-mor', 'azimpur');
  assert.ok(journeys.length > 0);
  assert.equal(journeys[0].confidence, 'official_chart_sequence');
  assert.ok(Number.isFinite(journeys[0].totalKm));
});
