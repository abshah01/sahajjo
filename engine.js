/* Multimodal journey planner (Phase 2). Pure functions, no DOM.
 *
 * GRAPH
 *   Nodes: bus stops and metro stations.
 *   Lines: bus routes and the metro line. Each line's direction is checked per ride.
 *   Connections: the ONLY source of walking or same-place links. A connection is
 *     "same-place" (places coincide, zero walking, a change without walking) or "walk"
 *     (declared walking link, distance estimated as straight-line x detour, within the walking limit).
 *     Connections that fail these tests are kept in connectionAudit with a reason. They are never dropped silently.
 *
 * JOURNEY VALIDITY (every returned journey satisfies all of these)
 *   V1  A place is visited at most once.
 *   V2  A ride never passes the destination without stopping there.
 *   V3  At least one ride, or a walk of positive distance. A journey made only of a same-place change is never returned.
 *   V4  No two non-ride legs in a row (a walk and a change cannot follow each other).
 *   V5  A line is not ridden twice in a row (that is one ride).
 *   V6  Rides on the same line never share a stop-to-stop segment (R-B), so a line is never re-ridden over the same stretch.
 *   V7  After riding a line, a walk or change may not reach a place that the same line serves in the
 *       direction of travel. Staying on the line is always possible, so such a walk is never needed (R-C).
 *   V8  Walks are within the walking limit. Totals respect the trip-walk, time and ride limits.
 *   Repeated lines that do not overlap (for example L, then M, then L further along) are allowed.
 *
 * RANKING
 *   Each category ranks every journey independently with its own sort key. Ties are broken by a
 *   stable signature of the journey, so results do not depend on data order. A journey may win
 *   several categories and is shown under each one.
 *
 * Browser: load after data/fare.js (window.DhakaFare) and data/validate.js (window.DhakaValidate).
 * Node: require('./fare.js') and require('./validate.js').
 * All times, walking distances and fares are estimates unless their status says otherwise. */
(function (root) {
  const fareLib = typeof require !== 'undefined' ? require('./fare.js') : root.DhakaFare;
  const validateLib = typeof require !== 'undefined' ? require('./validate.js') : root.DhakaValidate;
  const SAME_PLACE_M = 5; // places closer than this are the same place

  const rad = x => x * Math.PI / 180;
  function hav(a, b) { // straight-line metres
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  const slice = (ids, i, j) => {
    const s = ids.slice(Math.min(i, j), Math.max(i, j) + 1);
    return i > j ? s.reverse() : s;
  };
  const segKeys = ids => ids.slice(1).map((id, i) => [ids[i], id].sort().join('|'));

  function createPlanner(data) {
    const check = validateLib.validate(data);
    if (check.errors.length) throw new Error('Invalid dataset: ' + check.errors.map(e => e.msg).join('; '));

    const W = data.walking, RK = data.ranking, SP = data.speeds, LIM = data.search;

    // ---- nodes ---------------------------------------------------------------
    const P = {};
    data.stations.forEach(s => { P[s.id] = { ...s, kind: 'mrt' }; });
    data.stops.forEach(s => { P[s.id] = { ...s, kind: 'bus' }; });

    // ---- lines ---------------------------------------------------------------
    const lines = data.routes.map(r => ({ ...r, mode: 'bus' }));
    lines.push({
      id: 'MRT-6', name: { en: 'MRT Line-6', bn: 'এমআরটি লাইন-৬' }, type: 'metro', mode: 'mrt',
      operators: ['DMTCL'], status: 'unverified',
      direction: { status: 'unverified', allowed: ['forward', 'reverse'], note: 'Metro line direction assumed both ways; not recorded in data.' },
      stops: data.stations.map(s => s.id)
    });
    const linesAt = {};
    lines.forEach(l => l.stops.forEach(id => { (linesAt[id] = linesAt[id] || []).push(l); }));
    const dirOf = (line, a, b) => (line.stops.indexOf(a) < line.stops.indexOf(b) ? 'forward' : 'reverse');
    const rideAllowed = (line, a, b) => line.direction.allowed.includes(dirOf(line, a, b));

    // ---- connections (the only source of walking and same-place links) ------
    const edges = {};
    const connectionAudit = [];
    const addEdge = (a, b, e) => { (edges[a] = edges[a] || []).push({ from: a, to: b, ...e }); };
    (data.connections || []).forEach(c => {
      const straight = hav(P[c.from], P[c.to]);
      const road = straight * data.meta.detour;
      let status = 'accepted', reason = null;
      if (c.type === 'same-place') {
        if (straight >= SAME_PLACE_M) { status = 'rejected'; reason = `declared same-place but ${Math.round(straight)} m apart`; }
      } else if (c.type === 'walk') {
        if (straight < SAME_PLACE_M) { status = 'rejected'; reason = 'declared walk but the places coincide; a same-place connection is needed'; }
        else if (road > W.maxWalkM) { status = 'rejected'; reason = `estimated walk ${Math.round(road)} m exceeds the ${W.maxWalkM} m limit`; }
      }
      connectionAudit.push({
        id: c.id, from: c.from, to: c.to, type: c.type, straightLineM: Math.round(straight),
        estWalkM: c.type === 'walk' ? Math.round(road) : 0, status, reason, verification: c.verification
      });
      if (status === 'accepted') {
        const kind = c.type === 'same-place' ? 'transfer' : 'walk';
        const m = c.type === 'same-place' ? 0 : road;
        const verified = c.verification === 'verified';
        addEdge(c.from, c.to, { kind, connId: c.id, m, verified });
        addEdge(c.to, c.from, { kind, connId: c.id, m, verified });
      }
    });
    const samePlaceNeighbour = (a, b) => (edges[a] || []).some(e => e.to === b && e.kind === 'transfer');

    // ---- legs ----------------------------------------------------------------
    const rideCache = new Map();
    function ride(line, a, b) {
      if (!rideAllowed(line, a, b)) return null;
      const key = line.id + '|' + a + '|' + b;
      if (rideCache.has(key)) return rideCache.get(key);
      const ids = slice(line.stops, line.stops.indexOf(a), line.stops.indexOf(b));
      const dir = dirOf(line, a, b);
      let leg;
      if (line.mode === 'mrt') {
        leg = {
          type: 'ride', mode: 'mrt', line: line.id, lineName: line.name, operators: line.operators, ids,
          stations: ids.length - 1, km: null, fare: fareLib.mrtFare(data, a, b), studentFare: null,
          minutes: Math.round((ids.length - 1) * SP.metroMinPerStation + SP.metroBoardMin),
          verified: false, fareStatus: data.metro.fareStatus, direction: dir, directionStatus: line.direction.status
        };
      } else {
        const k = ids.slice(1).reduce((s, id, n) => s + hav(P[ids[n]], P[id]) * data.meta.detour / 1000, 0);
        const r = data.rates[line.type];
        const fare = Math.max(r.minFare, Math.round(k * r.perKm));
        leg = {
          type: 'ride', mode: 'bus', line: line.id, lineName: line.name, operators: line.operators, ids,
          km: k, fare, studentFare: Math.max(data.student.minFare, Math.round(fare * data.student.discount)),
          minutes: Math.round(k / SP.busKmh * 60 + SP.busBoardMin),
          verified: line.status === 'approved' && r.status === 'approved' && line.direction.status === 'approved',
          fareStatus: r.status, direction: dir, directionStatus: line.direction.status
        };
      }
      rideCache.set(key, leg);
      return leg;
    }
    const walkLeg = e => ({
      type: 'walk', mode: 'walk', connId: e.connId, ids: [e.from, e.to], km: null, walkM: Math.round(e.m),
      fare: 0, studentFare: 0, minutes: Math.round(e.m / 1000 / W.walkKmh * 60), verified: e.verified
    });
    const transferLeg = e => ({
      type: 'transfer', mode: 'transfer', connId: e.connId, ids: [e.from, e.to], km: null, walkM: 0,
      fare: 0, studentFare: 0, minutes: 0, verified: e.verified
    });

    // ---- enumeration with validity rules V1–V8 -------------------------------
    function enumerate(fromId, toId) {
      const paths = [];
      let explored = 0, capped = false;
      const visited = new Set([fromId]);
      const legs = [];
      const rideHist = []; // {line, segs} for V6

      function dfs(node, rides, walks, lastKind, rideLine, walkSum, minutes) {
        if (capped) return;
        if (++explored > LIM.maxExploredPaths) { capped = true; return; }
        if (node === toId) { if (legs.length) paths.push(legs.slice()); return; }

        // Walk or same-place change (V4: never two non-ride legs in a row).
        if (lastKind !== 'nonride') {
          for (const e of edges[node] || []) {
            const n = e.to;
            if (visited.has(n)) continue;
            if (e.kind === 'walk' && walks >= LIM.maxWalkLegs) continue;
            if (rideLine && rideAllowed(P_line(rideLine), node, n) && P_line(rideLine).stops.includes(n)) continue; // V7
            const leg = e.kind === 'walk' ? walkLeg(e) : transferLeg(e);
            if (walkSum + leg.walkM > LIM.maxTripWalkM) continue;
            if (minutes + leg.minutes > LIM.maxJourneyMin) continue;
            visited.add(n); legs.push(leg);
            dfs(n, rides, walks + (e.kind === 'walk' ? 1 : 0), 'nonride', rideLine, walkSum + leg.walkM, minutes + leg.minutes);
            legs.pop(); visited.delete(n);
          }
        }

        // Ride a line from here.
        if (rides < LIM.maxRides) {
          for (const line of linesAt[node] || []) {
            if (lastKind === 'ride' && line.id === rideLine) continue; // V5
            for (const n of line.stops) {
              if (n === node) continue;
              const r = ride(line, node, n);
              if (!r) continue;
              const through = r.ids.slice(1);
              if (through.some(id => visited.has(id) || (id === toId && id !== n))) continue; // V1, V2
              const segs = segKeys(r.ids);
              if (rideHist.some(h => h.line === line.id && segs.some(s => h.segs.includes(s)))) continue; // V6
              if (minutes + r.minutes > LIM.maxJourneyMin) continue;
              through.forEach(id => visited.add(id)); legs.push(r); rideHist.push({ line: line.id, segs });
              dfs(n, rides + 1, walks, 'ride', line.id, walkSum, minutes + r.minutes);
              legs.pop(); rideHist.pop(); through.forEach(id => visited.delete(id));
            }
          }
        }
      }
      const lineById = Object.fromEntries(lines.map(l => [l.id, l]));
      const P_line = id => lineById[id];
      dfs(fromId, 0, 0, null, null, 0, 0);
      return { paths, capped };
    }

    // ---- journey summaries ---------------------------------------------------
    function summarise(legs) {
      const rides = legs.filter(l => l.type === 'ride');
      const walkLegs = legs.filter(l => l.type === 'walk');
      const walkM = walkLegs.reduce((s, l) => s + l.walkM, 0);
      if (!rides.length && walkM === 0) return null; // V3: a zero-distance change is not a journey
      const minutes = legs.reduce((s, l) => s + l.minutes, 0);
      const fare = legs.reduce((s, l) => s + l.fare, 0);
      const studentFare = legs.reduce((s, l) => s + (l.studentFare ?? l.fare), 0);
      const transfers = Math.max(0, rides.length - 1);
      const legCount = rides.length + walkLegs.length; // changes at the same place are not counted as legs
      const ids = [legs[0].ids[0], ...legs.flatMap(l => l.ids.slice(1))];
      const signature = legs.map(l => `${l.type}:${l.line || l.connId || ''}:${l.ids.join('>')}`).join('|');
      return {
        legs, ids, rides: rides.length, transfers, legCount, walkM, walkCount: walkLegs.length,
        minutes, fare, studentFare, signature,
        confidence: legs.every(l => l.verified) ? 'verified' : 'estimated',
        score: minutes + RK.transferPenalty * transfers + RK.walkWeight * (walkMin(walkM)) + RK.fareWeight * fare
      };
    }
    const walkMin = m => Math.round(m / 1000 / W.walkKmh * 60);

    // ---- category rules (each has its own sort key and explanation) ----------
    const tieBreak = (a, b) => (a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0);
    const RULES = {
      easiest: {
        title: { en: 'Easiest', bn: 'সহজ' },
        rule: { en: 'Fewest ride and walk legs; then least walking; then fewest transfers; then shortest time; then lowest fare.',
          bn: 'সবচেয়ে কম রাইড ও হাঁটার পর্ব; তারপর কম হাঁটা; তারপর কম বদল; তারপর কম সময়; তারপর কম ভাড়া।' },
        cmp: (a, b) => a.legCount - b.legCount || a.walkM - b.walkM || a.transfers - b.transfers || a.minutes - b.minutes || a.fare - b.fare
      },
      cheapest: {
        title: { en: 'Cheapest', bn: 'সবচেয়ে সস্তা' },
        rule: { en: 'Lowest total normal fare; then shortest time; then fewest transfers.', bn: 'সর্বনিম্ন মোট সাধারণ ভাড়া; তারপর কম সময়; তারপর কম বদল।' },
        cmp: (a, b) => a.fare - b.fare || a.minutes - b.minutes || a.transfers - b.transfers
      },
      fastest: {
        title: { en: 'Fastest', bn: 'সবচেয়ে দ্রুত' },
        rule: { en: 'Shortest estimated total time; then lowest fare; then fewest transfers. Times are estimates.', bn: 'সর্বনিম্ন আনুমানিক মোট সময়; তারপর কম ভাড়া; তারপর কম বদল। সময় আনুমানিক।' },
        cmp: (a, b) => a.minutes - b.minutes || a.fare - b.fare || a.transfers - b.transfers
      },
      fewestTransfers: {
        title: { en: 'Fewest transfers', bn: 'সর্বনিম্ন বদল' },
        rule: { en: 'Fewest changes between rides; then shortest time; then lowest fare.', bn: 'রাইডের মধ্যে সবচেয়ে কম বদল; তারপর কম সময়; তারপর কম ভাড়া।' },
        cmp: (a, b) => a.transfers - b.transfers || a.minutes - b.minutes || a.fare - b.fare
      },
      alternatives: {
        title: { en: 'Alternative routes', bn: 'বিকল্প পথ' },
        rule: { en: 'Lowest composite score: time, plus penalties per transfer, per walking minute and per taka of fare. Weights are assumptions (see data/transit.json).',
          bn: 'সর্বনিম্ন সংমিশ্র স্কোর: সময়, বদল, হাঁটার মিনিট ও ভাড়ার জরিমানা। ওজন অনুমান (data/transit.json দেখুন)।' },
        cmp: (a, b) => a.score - b.score || a.fare - b.fare
      }
    };
    const ORDER = ['easiest', 'cheapest', 'fastest', 'fewestTransfers'];
    const TOP_N = 3, ALT_N = 5;

    // ---- public: plan --------------------------------------------------------
    function plan(fromId, toId) {
      const empty = { journeys: [], categories: {}, rankings: {}, sections: [], alternatives: [], warnings: [], coverage: null, connectionAudit };
      const warnings = [];
      if (!P[fromId] || !P[toId]) {
        return { ...empty, warnings: [{ key: 'unknownPlace', place: P[fromId] ? toId : fromId }] };
      }
      if (fromId === toId) return { ...empty, warnings: [{ key: 'samePlace', place: fromId }] };
      if (samePlaceNeighbour(fromId, toId)) return { ...empty, warnings: [{ key: 'samePlace', place: fromId }] };

      const acceptedAt = id => (edges[id] || []).length;
      const coverage = {
        origin: { lines: (linesAt[fromId] || []).length, links: acceptedAt(fromId) },
        destination: { lines: (linesAt[toId] || []).length, links: acceptedAt(toId) }
      };
      if (!coverage.origin.lines && !coverage.origin.links) warnings.push({ key: 'noCoverage', place: fromId });
      if (!coverage.destination.lines && !coverage.destination.links) warnings.push({ key: 'noCoverage', place: toId });
      connectionAudit.filter(c => c.status === 'rejected' && (c.from === fromId || c.to === fromId || c.from === toId || c.to === toId))
        .forEach(c => warnings.push({ key: 'connectionRejected', place: c.from === fromId || c.to === fromId ? fromId : toId, connId: c.id, reason: c.reason }));

      const { paths, capped } = enumerate(fromId, toId);
      if (capped) warnings.push({ key: 'searchCapped' });
      const journeys = paths.map(summarise).filter(Boolean);
      if (!journeys.length) warnings.push({ key: 'noJourney' });

      const rankings = {};
      for (const key of ORDER) {
        const cmp = RULES[key].cmp;
        rankings[key] = [...journeys].sort((a, b) => cmp(a, b) || tieBreak(a, b)).slice(0, TOP_N);
      }
      rankings.alternatives = [...journeys].sort((a, b) => RULES.alternatives.cmp(a, b) || tieBreak(a, b)).slice(0, ALT_N);

      const categories = {};
      ORDER.forEach(k => { categories[k] = rankings[k][0] || null; });

      const metricsOf = j => ({
        fare: j.fare, studentFare: j.studentFare, minutes: j.minutes, transfers: j.transfers,
        walkM: j.walkM, legCount: j.legCount, rides: j.rides, confidence: j.confidence, score: Math.round(j.score)
      });
      const sections = ORDER.filter(k => categories[k]).map(k => ({
        key: k, title: RULES[k].title, rule: RULES[k].rule, journey: categories[k], metrics: metricsOf(categories[k]),
        runnersUp: rankings[k].slice(1).map((j, i) => ({ rank: i + 2, journey: j, metrics: metricsOf(j) }))
      }));
      const alternatives = rankings.alternatives.map((j, i) => ({ rank: i + 1, journey: j, metrics: metricsOf(j) }));

      return {
        journeys, categories, rankings, sections, alternatives, warnings, coverage, connectionAudit,
        flags: { cheapest: categories.cheapest, fastest: categories.fastest }
      };
    }

    // ---- CNG reference (fare comparison only, never ranked) -----------------
    function cngReference(fromId, toId) {
      const k = hav(P[fromId], P[toId]) * data.meta.detour / 1000, m = data.cngMeter;
      return k <= 2 ? m.first2km : Math.round(m.first2km + (k - 2) * m.perKmAfter);
    }

    function routeSummary(route) {
      const k = route.stops.slice(1).reduce((s, id, i) => s + hav(P[route.stops[i]], P[id]) * data.meta.detour / 1000, 0);
      const r = data.rates[route.type], fare = Math.max(r.minFare, Math.round(k * r.perKm));
      return { km: k, fare, studentFare: Math.max(data.student.minFare, Math.round(fare * data.student.discount)), status: route.status };
    }

    return { places: P, plan, routeSummary, cngReference, lines, connectionAudit, RULES: Object.fromEntries(Object.entries(RULES).map(([k, v]) => [k, { title: v.title, rule: v.rule }])) };
  }

  const api = { createPlanner };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DhakaPlanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
