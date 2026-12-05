import fs from 'node:fs';
const path = new URL('../src/data/dhaka.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(path, 'utf8'));
const ids = new Set(data.stops.map((s) => s.id));
const errors = [];
for (const route of data.busRoutes) {
  if (!route.stopIds.every((id) => ids.has(id))) errors.push(`${route.id}: unknown stop id`);
  if (route.sourceIds && !route.sourceIds.every((id) => data.meta.sources.some((source) => source.id === id))) errors.push(`${route.id}: unknown source id`);
  if (route.stopIds.length < 2) errors.push(`${route.id}: fewer than two stops`);
  if (!(route.distanceKm > 0)) errors.push(`${route.id}: invalid distance`);
  if (route.stopDistancesKm && (route.stopDistancesKm.length !== route.stopIds.length || route.stopDistancesKm.some((n) => !Number.isFinite(n)))) errors.push(`${route.id}: invalid stopDistancesKm`);
  if (route.stopDistancesKm && route.stopDistancesKm.some((n, i, a) => i > 0 && n < a[i - 1])) errors.push(`${route.id}: stopDistancesKm must be non-decreasing`);
}
const sourceIds = new Set(data.meta.sources.map((source) => source.id));
for (const stop of data.stops) for (const evidence of (stop.officialEvidence || [])) if (!sourceIds.has(evidence.sourceId)) errors.push(`${stop.id}: unknown official evidence source ${evidence.sourceId}`);
for (const corridor of data.networkUpdates.franchisePilot) {
  if (!sourceIds.has(corridor.sourceId)) errors.push(`${corridor.id}: missing source reference`);
}
const n = data.metro.stationIds.length;
if (data.metro.fareMatrix.length !== n) errors.push('metro matrix row count mismatch');
for (let i = 0; i < n; i += 1) {
  if (data.metro.fareMatrix[i].length !== n) errors.push(`metro matrix row ${i} has invalid width`);
  for (let j = 0; j < n; j += 1) {
    if (data.metro.fareMatrix[i][j] !== data.metro.fareMatrix[j][i]) errors.push(`metro matrix asymmetric at ${i},${j}`);
  }
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
const officialStops = data.stops.filter((s) => s.officialEvidence?.length).length;
const officialRoutes = data.busRoutes.filter((r) => r.confidence === 'official_fare_chart_stop_sequence').length;
console.log(`OK: ${data.stops.length} stops (${officialStops} with official fare-chart evidence), ${data.busRoutes.length} routes (${officialRoutes} official fare-chart sequences), ${data.networkUpdates.franchisePilot.length} reported corridor leads, ${n} metro stations; matrix symmetric.`);
