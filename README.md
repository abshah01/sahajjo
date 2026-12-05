# Dhaka Transit Navigator — v0.3 official-chart seed

A React + Vite single-page prototype for Dhaka bus, MRT Line-6 and walking-transfer journey comparisons. Uses Leaflet + OpenStreetMap and a local JSON dataset. The requested geography is DNCC + DSCC.

## Run locally

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run check:data
npm test
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). For a production bundle run `npm run build`.

## What changed in v0.3

- Expanded the stop index from 40 to 86 records. 73 have an evidence pointer to the official BRTA/Dhaka Metro Passenger and Goods Transport Committee route-wise fare-chart document.
- Added three complete route stop sequences transcribed from the official chart: A-78, A-380 and A-459. A-40 stop names are retained as source evidence only because the chart table ends at Basila while the route title and printed total distance indicate Ghatarchar.
- Added published stop-distance-from-origin values for those three complete sequences, so their bus segment distances use the chart's stop distances rather than coordinate-derived distance.
- Stops without verified coordinates remain searchable but are excluded from map pins and coordinate-based walking-transfer edges.
- Journey cards distinguish official fare-chart stop sequences from legacy prototype route seeds.
- Dataset metadata now explicitly records the legal/data limitations and what is still required from authorities.

## Critical legal and completeness limitation

**This is not yet the complete legal DNCC + DSCC designated bus-stop register. Do not describe it as such.**

The BRTA website publishes four parts of the Dhaka Metro bus fare-chart collection, each updated 23 April 2026. The PDF currently transcribed into this project is an official route-wise fare chart issued under the Dhaka Metro Passenger and Goods Transport Committee. It contains route labels, stoppage names and stop-distance/fare tables. That is valuable official evidence, but a stoppage printed in a fare chart is not necessarily proof that a physical bus bay is currently designated, built, open or in service. It also does not by itself prove that the route permit remains active today.

The current source document is here:

- BRTA official Dhaka Metro bus fare chart page: https://brta.gov.bd/pages/static-pages/6922de89933eb65569e1b600
- Official route-wise chart PDF transcribed in this release: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-brta/2026/3/ffa4f3a5-f2e8-4af9-831b-b3d848cadf12.pdf
- DTCA official website and bus-route rationalisation section: https://dtca.gov.bd/
- BRTA route permit process: https://www.bsp.brta.gov.bd/routePermit

The BRTA page lists four parts of the fare-chart collection. This release must be treated as partial until all four parts have been downloaded, parsed and cross-checked. A separate, current stop asset register with unique stop IDs, physical designation status and coordinates is still required from DTCA, DNCC and DSCC.

### What is and is not verified

| Data item | Current status |
|---|---|
| 73 stop records with BRTA chart source evidence | Source-backed appearance in fare chart |
| Three complete route stop sequences (A-78, A-380, A-459) | Transcribed from official fare chart |
| A-40 stop-name evidence | Partial chart table; not used as a complete routable route |
| Physical designated-stop status / bus bay status | Not independently verified |
| Current route-permit validity / cancellations | Not verified |
| Operator allocation for the chart routes | Not specified in the chart |
| Exact DNCC vs DSCC polygon membership for all locations | Requires official boundary GIS check |
| Coordinates for newly added stops | Pending geocoding and field validation |
| Remaining legacy bus route records | Prototype seeds; unverified |

### Why the count is not called “all legal stops”

The official BRTA page lists four parts of fare charts; only one route-chart PDF has been transcribed in this iteration. The DTCA site also distinguishes draft/proposed bus-route lists from final approvals. A complete legal inventory requires the current permit schedules and amendments, a designated physical stop register, and DNCC/DSCC boundary verification. The app therefore labels evidence honestly instead of silently promoting every place name to a legally designated stop.

## Data model additions

Each stop may include:

- `officialEvidence[]`: source ID, route code(s), evidence type and designation-status caveat.
- `coordinateStatus`: `not_geocoded` until a source-backed location is verified.
- `administrativeScopeStatus`: boundary review marker.

Official fare-chart bus routes include:

- `routeCode`
- `sourceIds[]`
- `stopDistancesKm[]` (aligned with `stopIds[]`)
- `operationalStatus`
- `operatorStatus`
- `fareStatus`

## Routing and fare assumptions

- Diesel large bus: `max(৳10, ceil(segmentKm × ৳2.70))`.
- Diesel minibus: `max(৳8, ceil(segmentKm × ৳2.60))`.
- Current diesel rates are from the Gazette effective 22 September 2026. The April 2026 route chart is used for stop order/distance evidence, not its superseded fare amounts.
- Student fare is a conditional estimate and needs current enforceable policy confirmation.
- MRT/Rapid Pass discount is modelled at 10% on the metro segment.
- CNG meter fare remains a reference assumption pending current official tariff confirmation.
- Legacy bus routes remain unverified seeds.
- Bus travel times are modelled, not live traffic or timetable data.
- Map lines are schematic stop-to-stop connections, not surveyed road geometries.

## Tests

```bash
npm run check:data
npm test
```

The validator checks stop references, route distances, official stop-distance array alignment, source references and the metro fare matrix.

## Work required before claiming complete coverage

1. Obtain and transcribe all four parts of the BRTA Dhaka Metro fare charts.
2. Obtain the current BRTA/DMPFTC route-permit register and all amendments/cancellations.
3. Request the DTCA/DNCC/DSCC designated bus-stop register, including stop IDs, official names, physical status, ward/city-corporation jurisdiction and coordinates.
4. Geocode only after name reconciliation; validate coordinates against official GIS or field GPS.
5. Check each stop against DNCC and DSCC boundary polygons.
6. Confirm active routes and operator assignments with permit records and operators.
7. Add a review log, effective dates, source snapshots and a public correction workflow.

Until these steps are complete, the correct product label is **“official-source partial stop inventory”**, not “all legally approved Dhaka bus stops.”
