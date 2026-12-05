/* Dataset validator. Pure function, no DOM.
 * validate(data) -> { errors: [...], warnings: [...] }
 *   errors   = the dataset is invalid. The planner refuses to run (fails closed).
 *   warnings = the dataset is valid but a record cannot be used (reported, never dropped).
 * JSON Schema cannot enforce id uniqueness over arrays of objects, so those checks live here. */
(function (root) {
  const ROUTE_TYPES = ['large', 'mini', 'cng_bus'];
  const DIR_STATUS = ['unverified', 'two-way', 'one-way', 'approved'];
  const DIRS = ['forward', 'reverse'];
  const rad = x => x * Math.PI / 180;
  function straightM(a, b) {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  function validate(data) {
    const errors = [], warnings = [];
    const err = (code, msg) => errors.push({ code, msg });
    const warn = (code, msg) => warnings.push({ code, msg });
    const dupes = list => list.filter((x, i) => list.indexOf(x) !== i);

    const stops = data.stops || [], stations = data.stations || [], routes = data.routes || [], conns = data.connections || [];
    const stopIds = stops.map(s => s.id), stationIds = stations.map(s => s.id);

    // Ids
    dupes(stopIds).forEach(id => err('DUP_STOP_ID', `Duplicate stop id ${id}`));
    dupes(stationIds).forEach(id => err('DUP_STATION_ID', `Duplicate station id ${id}`));
    dupes([...stopIds, ...stationIds]).forEach(id => err('ID_COLLISION', `Id ${id} is used for both a stop and a station`));
    dupes(routes.map(r => r.id)).forEach(id => err('DUP_ROUTE_ID', `Duplicate route id ${id}`));
    dupes(conns.map(c => c.id)).forEach(id => err('DUP_CONNECTION_ID', `Duplicate connection id ${id}`));
    const stopSet = new Set(stopIds), stationSet = new Set(stationIds);
    const coords = p => typeof p.lat === 'number' && typeof p.lng === 'number';
    stops.concat(stations).forEach(p => { if (!coords(p)) err('BAD_COORDS', `${p.id} has no numeric lat/lng`); });

    // Routes
    routes.forEach(r => {
      if (!Array.isArray(r.stops) || r.stops.length < 2) err('ROUTE_TOO_SHORT', `Route ${r.id} needs at least 2 stops`);
      dupes(r.stops || []).forEach(id => err('DUP_STOP_IN_ROUTE', `Route ${r.id} lists stop ${id} more than once`));
      (r.stops || []).forEach(id => {
        if (stationSet.has(id)) err('ROUTE_USES_STATION', `Route ${r.id} lists station ${id} as a bus stop`);
        else if (!stopSet.has(id)) err('MISSING_STOP_REF', `Route ${r.id} references missing stop ${id}`);
      });
      if (!ROUTE_TYPES.includes(r.type)) err('BAD_ROUTE_TYPE', `Route ${r.id} has unknown type ${r.type}`);
      if (!r.operators || !r.operators.length) err('NO_OPERATORS', `Route ${r.id} has no operator list`);
      if (!r.direction) err('NO_DIRECTION', `Route ${r.id} has no direction record`);
      else {
        if (!DIR_STATUS.includes(r.direction.status)) err('BAD_DIRECTION_STATUS', `Route ${r.id} direction status ${r.direction.status}`);
        const allowed = r.direction.allowed || [];
        if (!allowed.length || allowed.some(a => !DIRS.includes(a))) err('BAD_DIRECTION_ALLOWED', `Route ${r.id} allowed directions must be a subset of forward, reverse`);
        if (r.direction.status === 'one-way' && allowed.length !== 1) err('ONE_WAY_MISMATCH', `Route ${r.id} is one-way but allows ${allowed.length} directions`);
        if (r.direction.status === 'unverified') warn('DIRECTION_UNVERIFIED', `Route ${r.id} direction is unverified; both directions are assumed`);
      }
      if (r.status !== 'unverified' && r.status !== 'approved' && r.status !== 'observed') err('BAD_ROUTE_STATUS', `Route ${r.id} status ${r.status}`);
    });

    // Stop -> station links (the stop.station field)
    stops.forEach(s => {
      if (s.station !== undefined) {
        if (!stationSet.has(s.station)) err('INVALID_STATION_LINK', `Stop ${s.id} links to unknown station ${s.station}`);
        const c = conns.find(c => c.from === s.id && c.to === s.station);
        if (!c) err('STATION_LINK_NOT_RECORDED', `Stop ${s.id} has station ${s.station} but no connection record`);
      }
    });

    // Connections
    conns.forEach(c => {
      if (!stopSet.has(c.from) && !stationSet.has(c.from)) err('MISSING_CONN_FROM', `Connection ${c.id} from unknown place ${c.from}`);
      if (!stopSet.has(c.to) && !stationSet.has(c.to)) err('MISSING_CONN_TO', `Connection ${c.id} to unknown place ${c.to}`);
      if (c.from === c.to) err('SELF_CONNECTION', `Connection ${c.id} connects a place to itself`);
      if (c.type !== 'walk' && c.type !== 'same-place') err('BAD_CONN_TYPE', `Connection ${c.id} type ${c.type}`);
      const a = [...stops, ...stations].find(p => p.id === c.from), b = [...stops, ...stations].find(p => p.id === c.to);
      if (a && b && coords(a) && coords(b)) {
        const m = straightM(a, b);
        if (c.type === 'same-place' && m >= 5) err('SAME_PLACE_TOO_FAR', `Connection ${c.id} is same-place but ${m.toFixed(0)} m apart`);
        if (c.type === 'walk' && m < 5) warn('WALK_IS_SAME_PLACE', `Connection ${c.id} is a walk but the places coincide; it should be same-place`);
      }
      if (c.verification === 'verified' && !c.source) err('VERIFIED_WITHOUT_SOURCE', `Connection ${c.id} is verified without a source`);
    });

    // Duplicate places (same name, different id) are allowed but reported.
    const names = {};
    [...stations, ...stops].forEach(p => (names[p.en] = (names[p.en] || []).concat(p.id)));
    Object.entries(names).filter(([, v]) => v.length > 1).forEach(([n, v]) => warn('DUP_NAME', `Name "${n}" is used by ${v.join(', ')}`));

    return { errors, warnings };
  }

  const api = { validate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DhakaValidate = api;
})(typeof window !== 'undefined' ? window : globalThis);
