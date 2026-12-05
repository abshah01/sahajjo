import data from '../data/dhaka.json' with { type: 'json' };

const stops = Object.fromEntries(data.stops.map((s) => [s.id, s]));
const metroIds = data.metro.stationIds;

export function haversineKm(a, b) {
  if (!Number.isFinite(a?.lat) || !Number.isFinite(a?.lng) || !Number.isFinite(b?.lat) || !Number.isFinite(b?.lng)) return Infinity;
  const rad = (v) => (v * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function busFare(route, km, student) {
  const rules = data.fareRules;
  const minibus = route.vehicle === 'dieselMinibus';
  const rate = minibus ? rules.bus.dieselMinibusPerKm : rules.bus.dieselLargePerKm;
  const minimum = minibus ? rules.bus.minimumMinibus : rules.bus.minimumLarge;
  const regular = Math.max(minimum, Math.ceil(km * rate));
  return student ? Math.ceil(regular * (1 - rules.student.discount)) : regular;
}

function routeSegmentKm(route, fromIndex, toIndex) {
  if (Array.isArray(route.stopDistancesKm) && route.stopDistancesKm.length === route.stopIds.length) {
    return Math.abs(route.stopDistancesKm[toIndex] - route.stopDistancesKm[fromIndex]);
  }
  const ids = route.stopIds;
  const straightSegments = [];
  for (let i = 0; i < ids.length - 1; i += 1) {
    const a = stops[ids[i]], b = stops[ids[i + 1]];
    straightSegments.push(a && b ? haversineKm(a, b) : 0);
  }
  const straightTotal = straightSegments.reduce((sum, n) => sum + n, 0);
  const scale = straightTotal > 0 ? route.distanceKm / straightTotal : 1;
  const lo = Math.min(fromIndex, toIndex), hi = Math.max(fromIndex, toIndex);
  return straightSegments.slice(lo, hi).reduce((sum, n) => sum + n * scale, 0);
}

function addEdge(graph, edge) {
  graph[edge.from].push(edge);
  graph[edge.to].push({ ...edge, from: edge.to, to: edge.from, stopIds: [...(edge.stopIds || [])].reverse() });
}

function buildGraph({ student }) {
  const graph = Object.fromEntries(data.stops.map((s) => [s.id, []]));

  // Bus edges connect every ordered pair of stops on the same route, so riders can board/alight mid-route.
  for (const route of data.busRoutes) {
    for (let i = 0; i < route.stopIds.length; i += 1) {
      for (let j = i + 1; j < route.stopIds.length; j += 1) {
        const from = route.stopIds[i], to = route.stopIds[j];
        if (!graph[from] || !graph[to]) continue;
        const km = routeSegmentKm(route, i, j);
        const fare = busFare(route, km, student);
        addEdge(graph, {
          from, to, mode: 'bus', routeId: route.id, routeName: route.name,
          operators: route.operators, stopIds: route.stopIds.slice(i, j + 1), km,
          fare, regularFare: busFare(route, km, false),
          minutes: (km / 13) * 60 + 4.5, confidence: route.confidence,
        });
      }
    }
  }

  // Metro edges use the station-pair fare matrix; travel time is an explicitly labelled estimate.
  for (let i = 0; i < metroIds.length; i += 1) {
    for (let j = i + 1; j < metroIds.length; j += 1) {
      const from = metroIds[i], to = metroIds[j];
      const fare = data.metro.fareMatrix?.[i]?.[j];
      const a = stops[from], b = stops[to];
      if (!Number.isFinite(fare) || !a || !b) continue;
      const km = haversineKm(a, b) * 1.18;
      const passFare = Math.round(fare * (1 - data.fareRules.metro.passDiscount));
      addEdge(graph, {
        from, to, mode: 'metro', routeName: data.metro.line,
        stopIds: [from, to], km, fare: student ? fare : fare,
        regularFare: fare, passFare, minutes: Math.abs(j - i) * 2.4 + 6,
        confidence: 'fare_matrix',
      });
    }
  }

  // Walking connectors are only transfer/access candidates, capped at 650 metres.
  const allStops = data.stops;
  for (let i = 0; i < allStops.length; i += 1) {
    for (let j = i + 1; j < allStops.length; j += 1) {
      const a = allStops[i], b = allStops[j];
      if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) continue;
      const km = haversineKm(a, b);
      if (km > 0.65 || km < 0.025) continue;
      addEdge(graph, { from: a.id, to: b.id, mode: 'walk', routeName: 'Walk transfer', stopIds: [a.id, b.id], km, fare: 0, regularFare: 0, minutes: (km / 4.5) * 60, confidence: 'coordinate_estimate' });
    }
  }
  return graph;
}

function weight(edge, objective) {
  if (objective === 'fastest') return edge.minutes + edge.fare * 0.025;
  if (objective === 'fewest') return (edge.mode === 'walk' ? 0.25 + edge.km * 1.4 : 1) + edge.minutes * 0.001;
  return edge.fare + edge.minutes * 0.012;
}

function dijkstra(graph, origin, destination, objective) {
  if (!graph[origin] || !graph[destination] || origin === destination) return null;
  const dist = Object.fromEntries(Object.keys(graph).map((id) => [id, Infinity]));
  const previous = {};
  const visited = new Set();
  dist[origin] = 0;
  while (visited.size < Object.keys(graph).length) {
    let current = null, best = Infinity;
    for (const [id, value] of Object.entries(dist)) {
      if (!visited.has(id) && value < best) { best = value; current = id; }
    }
    if (current === null || current === destination) break;
    visited.add(current);
    for (const edge of graph[current]) {
      if (visited.has(edge.to)) continue;
      const candidate = dist[current] + weight(edge, objective);
      if (candidate < dist[edge.to]) {
        dist[edge.to] = candidate;
        previous[edge.to] = { node: current, edge };
      }
    }
  }
  if (!Number.isFinite(dist[destination])) return null;
  const edges = [];
  let cursor = destination;
  while (cursor !== origin) {
    const step = previous[cursor];
    if (!step) return null;
    edges.unshift(step.edge);
    cursor = step.node;
  }
  return edges;
}

export function planJourneys(origin, destination, { student = false } = {}) {
  if (!origin || !destination || origin === destination) return [];
  const graph = buildGraph({ student });
  const objectives = [
    { id: 'cheapest', label: 'Cheapest', description: 'Lowest estimated fare' },
    { id: 'fastest', label: 'Fastest estimate', description: 'Lowest modelled travel time' },
    { id: 'fewest', label: 'Fewest transfers', description: 'Simpler journey with fewer legs' },
  ];
  const results = [];
  const signatures = new Set();
  for (const objective of objectives) {
    const edges = dijkstra(graph, origin, destination, objective.id);
    if (!edges?.length) continue;
    const signature = edges.map((e) => `${e.mode}:${e.routeId || e.from + '-' + e.to}`).join('|');
    if (signatures.has(signature)) continue;
    signatures.add(signature);
    const transitEdges = edges.filter((e) => e.mode !== 'walk');
    const transitLegs = [];
    for (const edge of transitEdges) {
      const last = transitLegs[transitLegs.length - 1];
      const sameService = last && last.mode === edge.mode && (edge.mode !== 'bus' || last.routeId === edge.routeId);
      if (sameService) {
        last.to = edge.to;
        last.km += edge.km;
        last.fare += edge.fare;
        last.regularFare += edge.regularFare;
        last.minutes += edge.minutes;
        last.stopIds = [...new Set([...last.stopIds, ...edge.stopIds])];
      } else {
        transitLegs.push({ ...edge, stopIds: [...edge.stopIds] });
      }
    }
    const stopIds = [origin];
    for (const edge of edges) for (const id of edge.stopIds || [edge.to]) if (stopIds[stopIds.length - 1] !== id) stopIds.push(id);
    const totalFare = edges.reduce((sum, e) => sum + e.fare, 0);
    const regularFare = edges.reduce((sum, e) => sum + e.regularFare, 0);
    const totalKm = edges.reduce((sum, e) => sum + e.km, 0);
    const minutes = edges.reduce((sum, e) => sum + e.minutes, 0);
    results.push({
      id: objective.id, label: objective.label, description: objective.description,
      edges, legs: transitLegs, stopIds, totalFare, regularFare, totalKm,
      minutes, transfers: Math.max(0, transitLegs.length - 1),
      modes: [...new Set(edges.map((e) => e.mode))],
      passFare: edges.reduce((sum, e) => sum + (e.mode === 'metro' ? e.passFare ?? e.fare : e.fare), 0),
      confidence: edges.some((e) => e.confidence === 'seed_unverified') ? 'mixed_seed_data' : edges.some((e) => e.confidence === 'official_fare_chart_stop_sequence') ? 'official_chart_sequence' : 'estimated',
    });
  }
  return results;
}

export function calculateCngFare(km, waitingMinutes = 0) {
  const rule = data.fareRules.cng;
  return rule.firstFare + Math.max(0, km - rule.firstKmIncluded) * rule.perAdditionalKm + waitingMinutes * rule.waitingPerMinute;
}

export function getStopById(id) { return stops[id]; }
