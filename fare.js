/* MRT fare lookup. Returns the fare for a station pair from the dataset's
 * mrtFareBands. Values are UNVERIFIED placeholders until an official DMTCL
 * station-to-station matrix is loaded (see data.metro.fareStatus). */
(function (root) {
  function indexOf(stations, id) {
    const i = stations.findIndex(s => s.id === id);
    if (i < 0) throw new Error('Unknown station: ' + id);
    return i;
  }

  function mrtFare(data, from, to) {
    if (from === to) throw new Error('Origin and destination are the same station: ' + from);
    const gap = Math.abs(indexOf(data.stations, from) - indexOf(data.stations, to));
    const band = data.mrtFareBands.find(b => gap <= b.maxStops); // bands are sorted ascending
    if (!band) throw new Error('No fare band covers a gap of ' + gap + ' stations');
    return band.fare;
  }

  const api = { mrtFare };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DhakaFare = api;
})(typeof window !== 'undefined' ? window : globalThis);
