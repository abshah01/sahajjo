# Dhaka Transit Navigator: audit and roadmap

Audit date: 5 December 2026. Scope: current files in `dhaka-transit/`.

## 1. Bus-data completeness

| Item | Status |
|---|---|
| Bus corridors | 10 (target 30+). Green Cluster routes 21–26 not added. |
| Bus stoppages | 17. English and Bangla names only, no aliases. |
| Stop sequences | Reconstructed by hand, not taken from a route source. **Not verified.** |
| Operators | Assigned from the list you gave, with no evidence per route. **Unreliable; treat as placeholders.** |
| Coordinates | Approximate (about ±150 m). Not checked against any source. |
| Verification status | Added this round. Every route, stop, and fare rule is `unverified`. Status values: `approved`, `observed`, `unverified`. |
| Source and date fields | Added (`source`, `verifiedOn`, `effectiveFrom`). All empty. |

**Integrity finding.** The first dataset I produced contained operator assignments and stop sequences from memory, not from a source. The `unverified` labels now show this. Those routes should not be relied on until they are replaced with sourced data or removed.

## 2. Bus routing engine gap analysis

Implemented (`data/engine.js`):
- Direct bus (one route serves both stops).
- Bus with one transfer (new this round). Two routes meet at a shared stop.
- Bus + metro, in both directions, with the walking distance to the station shown.
- Metro only.
- CNG reference for comparison.
- Results grouped in priority order: direct, one transfer, bus + metro, metro only, CNG.
- Cheapest and fastest bus journeys flagged inside the bus sections.
- Duplicate bus + metro options collapsed to the cheapest per transfer point.

Gaps:
- Transfers only happen at a stop shared by both routes. Walking between nearby but different stops is not modelled.
- No two-transfer journeys.
- Travel speeds (12 km/h bus, 18 km/h CNG), the 4-minute transfer penalty, and the 2.5-minute metro station gap are guesses. There is no timetable, headway, or waiting time.
- Routes are treated as running in both directions. This is unverified.
- Search scans all routes. Fine for 10 routes, but it needs an index before the dataset reaches a few hundred.

Deviation from the requested order: "cheapest" and "fastest" are badges within the bus sections, not separate sections. This keeps each option listed once.

## 3. Bus fare engine audit

- Formula: `max(minFare, round(km × perKm))`. Tested against the rate table.
- Student fare: 50% of the normal fare, never below the student minimum (৳5, **assumed**, unverified). Valid hours are shown but not enforced.
- CNG bus minimum fare (৳10) is **assumed**, not from your source.
- Distance is straight-line × 1.25 (**estimate**). Fares computed from it are estimates, not official fares.
- Bus-to-bus transfer fare is the sum of two full fares. The transfer rule is **unverified**.
- No fare rule has an effective date or source yet.
- The browse table's fare column does not yet say "est.".

## 4. Metro integration status

- 16 stations, Uttara North to Motijheel. Kamalapur is not operational.
- Metro fares are placeholder bands, marked UNVERIFIED. The official matrix has not been retrieved (see the metro fare log in `data/transit.json`).
- Implemented: bus → metro, metro → bus, metro only, walking estimates to and from stations, and the metro fare tests.
- Metro does not block bus work.

## 5. Prioritized roadmap

1. **Bus data sourcing (highest).** For each route, record the approval source (BRTA, DNCC, DSCC, or Dhaka Nagar Paribahan) or a dated field observation, then set `status`. Replace placeholder operators and stop sequences, or remove them. Add stop aliases.
2. **Bus fare evidence.** Find the official BRTA rate rules with effective dates, the student-fare rule, the CNG-bus minimum, and the transfer policy. Add an "est." label to the browse fares.
3. **Transfer quality.** Allow transfers between stops within about 300 m (estimated walk). Add two-transfer search for pairs with no single-transfer option.
4. **Timing.** Replace speed guesses with observed or published headways, starting with a small set of corridors.
5. **Metro (when the official matrix is available).** Replace the placeholder bands and keep the UNVERIFIED label until then.
6. **Scale.** Index routes by stop, and add the Green Cluster routes after step 1 is done for them.

## 6. Architecture audit: generalized multimodal planning (added)

Before this change, `data/engine.js` enumerated fixed patterns: direct bus, bus to bus with one transfer, bus to metro and metro to bus with one transfer, and metro only. It was not a graph.

| Requirement | Before | Now |
|---|---|---|
| Unified transport graph | No (separate bus and metro logic) | Yes: stops, stations, bus routes and the metro line share one graph |
| Direct bus | Yes | Yes |
| Bus to bus | One transfer, at a shared stop only | Any number up to the ride limit, transfers at shared stops or walkable stops |
| Bus to metro, metro to bus | One pattern each | Any position in a path |
| Bus to metro to bus | No | Yes |
| Walking + bus, walking + metro | Only between nearby stops and their own station | Any walkable link, within walking limits |
| Metro only | Yes | Yes |
| Result categories | Cheapest and fastest bus flags only | Easiest, Cheapest, Fastest, Fewest transfers, Alternatives |
| Confidence | One status per journey | Per journey: verified only if every ride and fare is approved and no walking is used |
| Unusable journeys | Not checked | Checked: no back-to-back walks, no passing a place twice, no passing the destination, limits on walking, time and rides |

Data integrity is unchanged: the bus stops, operators, fares, and routes are the same, and all remain unverified.

Limits that remain:
- Origins and destinations must be places in the dataset. Arbitrary coordinates are not supported yet.
- The network covers 17 bus stops, 10 bus routes, and 16 metro stations. Other parts of the Dhaka Metropolitan Area produce a "not in dataset" result. They are not approximated.
- Search limits (rides, walking, time) and speeds are labelled assumptions in `data/transit.json`.
- Times and walking distances are estimates. Walking paths are not verified.
