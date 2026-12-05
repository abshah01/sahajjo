# Validation report: graph planner

Date: 5 December 2026. Scope: `data/transit.json`, `data/engine.js`, `data/fare.js`, `index.html`, and the test suites. **No implementation was changed for this report.** Test IDs are referenced below.

**Coverage statement.** The dataset covers 17 bus stoppages, 10 bus routes and 16 metro stations, all in the Uttara–Motijheel corridor and Mirpur, Gabtoli, Mohammadpur, Keraniganj, Jatrabari, Badda and Azimpur. It does not cover Dhaka Metropolitan Area as a whole. Gulshan, Banani, Mohakhali, the Green Cluster routes 21–26, Kamalapur metro, and most of DNCC and DSCC are absent. Results for places outside the dataset are "not in dataset", never approximated.

---

## 1. Dataset regression report

### 1.1 The 86 stoppages and 33 routes

I searched the project, `/mnt/user-data/uploads`, `/mnt/user-data/tool_results`, the transcripts directory and the `/tmp` backups. **No dataset with 86 stoppage records or 33 routes exists in this environment, and none appears anywhere in this conversation.** The only dataset is `data/transit.json`, which I created in this conversation.

When I created it, the first reply said it contained 10 routes, not the 30+ requested. Nothing was removed later.

So the shrinkage is not something that happened inside this build. The 86/33 figures come from a source I cannot access. **I cannot reconcile records I do not have.** Please provide the earlier file (or its path) and I will produce a full record-by-record comparison. Until then, nothing from that source will be restored as verified.

### 1.2 Reconciliation of the current records against their original creation

| Record | Original (turn 1) | Current | Result |
|---|---|---|---|
| Bus stops | 17 | 17 | Unchanged |
| Bus routes | 10 | 10 | Unchanged |
| Route stop sequences (R01–R10) | as written | identical (test A2) | Unchanged |
| Metro stations | 16, line order UN→MJ | 16, same order (test A3) | Unchanged |
| Operators | as written, unverified | unchanged, now `operatorsStatus: unverified` | Unchanged values |
| Fare rates (3 types) | as written | unchanged values, `status: unverified` | Unchanged values |
| Verification status | none | every route, stop and rate = `unverified` (test A7) | Added, not restored |

Changes in data since creation are metadata only: status, source, verifiedOn, effectiveFrom, walking, ranking, speeds and search limits. No bus, fare or stop value has changed.

### 1.3 Usable records

| Category | Count | Notes |
|---|---|---|
| Usable for routing | 17 stops, 10 routes, 16 stations | All stop IDs resolve, no route repeats a stop (test A5) |
| Verified | 0 | Nothing has an approval or observation source |
| Stops on no route | 0 | Test A6 |
| Stations with no walk link to any bus stop | 9 of 16 | UN, US, PL, M11, KZ, SW, BS, SEC, and UC (UC is 861 m from its linked stop) |

### 1.4 Record-level duplicates (not errors, but affect results)

Six physical places appear twice, as a bus stop and as a metro station at the same coordinates: Agargaon, Farmgate, Karwan Bazar, Shahbag, Dhaka University, Motijheel (BUG-2, BUG-5).

---

## 2. Graph architecture report

### 2.1 Structure

- **Nodes:** 17 bus stops and 16 metro stations, 33 in total.
- **Lines:** 10 bus routes, plus the metro line MRT-6 built from the station order in the data.
- **Walk links:** any two nodes within 400 m estimated walking distance (straight line × 1.25).
- **Search:** depth-first enumeration of simple paths, limited to 3 rides, 2 walks, 800 m total walking and 180 minutes. The search never reaches its path cap in the current data (`searchCapped` never fires across all 1,056 pairs).

### 2.2 Findings by audit item

| Audit item | Finding | Evidence |
|---|---|---|
| Directed bus edges and stop sequences | Routes are treated as **two-way**. Forward and reverse rides are both produced. Stop order is taken from the data, which is unverified. | B1 passes. Direction is an assumption. |
| Boarding and alighting | A ride may alight at any later or earlier stop on its line. Intermediate stops are passed through in order. | B2 passes. |
| Bus route directionality | Not modelled. No one-way routes can be represented. | Schema has no direction field. |
| Metro station connections | Rides go station to station in data order. Each station is on the line once. | B3 passes. Station order is unverified. |
| Transfer validity | A transfer is a change of line at a node. Bus-to-bus changes at a shared stop, or across a walk link. | B4 passes. |
| Walking connection validity | Walks ≤ 400 m, never two in a row. The threshold is an assumption. | B5 passes. Walking is unverified (see §4). |
| Duplicate stops and aliases | Six co-located stop/station pairs are separate nodes. Their walk link is 0 m. There is no alias field. | B6, B7, B13 fail (BUG-1, BUG-2, BUG-5). |
| Stop-to-station links in the data | The `stop.station` field is never read by the engine. | B8 fails (BUG-3). |
| Fare accumulation | Journey fare = sum of leg fares. Student total ≤ normal total. | B12 and E1 pass. |
| Invalid loops and repeated journeys | No place is visited twice, and rides do not pass the destination. | B9 and B10 pass. One gap: a line can be ridden twice around a walk (BUG-4). |
| Destination matching | Matching is by node ID. A journey ends at the destination ID. A same-spot trip produces a 0 m walk (BUG-2). | G3 passes. B7 fails. |

### 2.3 Real walking connections in the current data

Exactly 7 undirected walk links exist:
- 6 are **0 m** links between co-located duplicates (Mirpur-10, Farmgate, Karwan Bazar, Shahbag, Dhaka University, Motijheel).
- 1 is a real link of **116 m estimated**: Agargaon metro station to the Agargaon bus stop.

Consequence: almost all bus-to-metro connections in the current data depend on duplicate records at the same coordinates, or on the single Agargaon link. The Uttara Sector-4 to Uttara Centre link (861 m) is excluded.

---

## 3. Bugs

Severity: **High** = wrong result shown to user. **Medium** = misleading or incomplete. **Low** = latent, not triggered by current data.

| ID | Sev. | Description | Evidence | Test |
|---|---|---|---|---|
| BUG-1 | High | Co-located stop/station pairs produce **0 m walk legs**. They count as legs, inflating `legCount`, and bias Easiest. 96,712 zero-length walk legs across all pairs. 2,426 of 4,224 category picks contain one. | `graph_audit` | B6 TODO |
| BUG-2 | High | A trip between two places at the same spot (e.g. M10 station → Mirpur-10 stop) returns a **0 m walk-only journey**, and it is picked as Easiest, Cheapest, Fastest and Fewest transfers. 56 category picks are of this kind. | `graph_audit2` | B7 TODO |
| BUG-3 | Medium | The data's `stop.station` links are never read. Uttara Sector-4 is linked to Uttara Centre in the data but 861 m away, so the link is dropped with no warning. | B8 | B8 TODO |
| BUG-4 | Medium | A line can be ridden twice in one journey, if a walk separates the two rides. Reproduced with a fixture: ride O→X, walk X→Y, ride Y→D on the same line. Not present in current data. | B11 fixture | B11 TODO |
| BUG-5 | Medium | Six place names appear twice (stop and station at the same spot). The UI lists both with no marker. | B13 | B13 TODO |
| BUG-6 | Medium | Duplicate stop within a route is not rejected. The schema has no `uniqueItems` rule. | A9, F5 | F5 TODO |
| BUG-7 | Medium | The schema has no uniqueness rule on stop IDs. | A10 | **fails** |
| BUG-8 | High (UI) | **The interface hides journeys that win several categories.** In 1,046 of 1,056 pairs one journey wins two or more categories. The UI shows "Same journey as above" under every category after the first, so the user never sees the journey under that category. This is the behaviour you asked me to prevent. | `index.html` lines 199–201 | Not yet tested in the suite; reproduced by reading the code and by the 1,046 count |
| BUG-9 | Low | `speeds.transferMin` is defined but unused. Boarding time is applied through `busBoardMin` and `metroBoardMin` instead. | grep of `engine.js` | none |
| BUG-10 | Low | Ties in every category fall back to enumeration order. Ranking is deterministic only because the data order is fixed. | §4 | none |
| BUG-11 | Low | The score counts walking time twice: once in `minutes`, and again through `walkWeight`. This may be intended as a discomfort penalty, but it is not documented in the UI. | §4 | none |

---

## 4. Ranking definitions (precise)

### 4.1 Per-journey measures

| Measure | Definition |
|---|---|
| `fare` | Sum of leg fares. Bus leg: `max(minFare, round(km × perKm))`. Metro leg: placeholder band (UNVERIFIED). |
| `minutes` | Sum of leg times + walking time. Ride: `km / busKmh × 60 + busBoardMin` (bus) or `stations × metroMinPerStation + metroBoardMin` (metro). Walk: `walkM / 1000 / walkKmh × 60`. |
| `transfers` | `rides − 1` (0 if no rides). |
| `walkM` | Sum of walk legs, estimated metres. |
| `legCount` | Count of all legs, rides and walks. **Includes 0 m walks (BUG-1).** |
| `score` | `minutes + transferPenalty × transfers + walkWeight × walkMinutes + fareWeight × fare` |

### 4.2 Categories

Each category is computed **independently** over all journeys. A journey may win several categories (test C2). The table gives the sort key in order. Ties go to the next key. If all keys tie, the choice falls to enumeration order (BUG-10).

| Category | Sort key (ascending = better) | Tie-breaks |
|---|---|---|
| **Easiest** | `legCount`, then `walkM`, then `transfers`, then `minutes` | Enumeration order. No fare tie-break. |
| **Cheapest** | `fare`, then `minutes` | Enumeration order. |
| **Fastest** | `minutes`, then `fare` | Enumeration order. |
| **Fewest transfers** | `transfers`, then `minutes` | Enumeration order. |
| **Alternatives** | `score` ascending, excluding journeys already chosen as a category winner, top 5 | Enumeration order. |

### 4.3 Weights (all assumptions, all labelled in `data/transit.json`)

| Weight | Value | Meaning | Status |
|---|---|---|---|
| `transferPenalty` | 6 | Extra minutes for each transfer, on top of the boarding time already in `minutes` | Assumption |
| `walkWeight` | 1.5 | Extra minutes per walking minute, on top of walking time already in `minutes`. Effective walking weight is 2.5 per minute. | Assumption (BUG-11) |
| `fareWeight` | 0.1 | Minutes per taka. 10 BDT ≈ 1 minute. | Assumption |
| `busKmh` | 12 | Average bus speed | Assumption, unmeasured |
| `busBoardMin` | 4 | Boarding time per bus ride | Assumption |
| `metroMinPerStation` | 2.5 | Metro time per station gap | Assumption |
| `metroBoardMin` | 5 | Metro boarding time | Assumption |
| `walkKmh` | 4.8 | Walking speed | Assumption |

### 4.4 Recommended tie-break rule (not yet implemented)

To make each category deterministic and independent of data order: break all remaining ties by `(minutes, fare, transfers, walkM)`, then by a stable string of leg IDs. This fixes BUG-10.

---

## 5. Walking validation

### 5.1 Is straight-line × 1.25 sufficient?

**No, not on current evidence.** The factor 1.25 is an assumption. Dhaka's walking network is shaped by flyovers, canals, fenced metro corridors, median barriers and uncontrolled crossings. None of these is in the data, so the true detour factor for any given pair is unknown and can be far above 1.25. There is no pedestrian graph and no crossing data.

The 400 m walking limit is also an assumption.

### 5.2 Classification

| Class | Meaning | Current status |
|---|---|---|
| **Verified pedestrian path** | Route checked on a pedestrian network or on site, with a recorded date and source | **None.** Zero walk links are verified. |
| **Estimated walking connection** | Straight-line distance × 1.25, within 400 m, labelled estimate | **7 undirected links** (6 are 0 m duplicates; 1 is 116 m Agargaon) |
| **Unsupported walking connection** | Pairs over 400 m, pairs whose path is unknown, or any link that crosses an unknown barrier | **All other pairs** |

The interface labels walks as "est." and the status is `unverified`, but it does not yet name the class of each walk. It should.

### 5.3 Safety and accessibility

Nothing in the data says any walk is safe, lit, step-free or accessible. The planner must not imply otherwise. The current UI does not claim this, but it does not say so either. Add an explicit notice: "Walking links are estimates. No safety or accessibility information is available."

---

## 6. Test results

Suites: `tests/planner.test.js`, `tests/mrt-fare.test.js`, `tests/validation.test.js`. Full run:

| Result | Count |
|---|---|
| Pass | 59 |
| Fail (real, not TODO) | 2 (A9, A10: schema uniqueness missing, BUG-6 and BUG-7) |
| TODO (known defect, reported, not hidden) | 6 (B6, B7, B8, B11, B13, F5) |
| **Total** | **67** |

### 6.1 Coverage of requested test groups

| Requested | Test IDs | Result |
|---|---|---|
| Existing tests | planner.test.js (12), mrt-fare.test.js (9) | All pass |
| Fare calculation | E1, E2, E3, B12 | Pass |
| Directionality | B1, F6 | Pass (two-way assumption) |
| Unreachable destination | F1 | Pass |
| Invalid transfer | F2 | Pass |
| Duplicate stops | A5, A9, F5, B13 | A5 passes; A9 and F5 fail, B13 TODO |
| Multi-transfer | F3, F4 | Pass |
| Walking limit | D3, D4, B5 | Pass (boundary tested at 375 m and 425 m walk) |
| Regression | A1–A8 | Pass |
| All origin–destination pairs | G1–G4 | Pass, 1,056 pairs, about 1.5 s |

### 6.2 All-pair results

- 1,056 ordered pairs of the 33 places, all planned without error.
- Every pair has at least one journey.
- Average 75.7 journeys per pair, maximum 329.
- No search reached its path cap.
- 0 journeys break the usability rules (B9, B10, G3).

---

## 7. Remaining limitations

1. **Coverage is a small subset of Dhaka.** See the coverage statement above. The planner cannot route anywhere that has no data.
2. **Almost nothing is verified.** No route, stop, fare or walk is approved.
3. **Speeds, weights and walking limits are assumptions.** Travel times and rankings reflect them, and they are not measured.
4. **Metro fares are placeholders.** The official matrix has not been retrieved.
5. **Routes are assumed two-way.** Real one-way routes cannot be represented.
6. **Destinations must be dataset nodes.** Arbitrary coordinates are not accepted.
7. **Walking is straight-line based.** No pedestrian network is used.
8. **The dataset cannot be reconciled with the 86/33 source** because that source is not available.

---

## 8. Recommended next priorities

1. **Fix the interface (BUG-8).** Show a journey under every category it wins. This is the most visible violation of the spec. It needs no change to the engine.
2. **Fix the zero-length walk and same-spot cases (BUG-1, BUG-2).** Treat co-located stop and station as one node, or as a zero-cost transfer that is not counted as a walk leg.
3. **Read the data's station links (BUG-3).** Either honour them or report them as rejected because they exceed the walking limit.
4. **Make ranking deterministic (BUG-10, BUG-11).** Apply the tie-break rule in §4.4, and document the walking weight in the UI.
5. **Add a schema uniqueness check and reject duplicate stops (BUG-6, BUG-7).**
6. **Prevent repeated lines around walks (BUG-4).**
7. **Obtain the earlier dataset (86 stops, 33 routes)** and reconcile it record by record. Restore records only as `unverified`, with their source.
8. **Verify walking.** Add a pedestrian routing source for each walk link, record its path length and status, and classify each link as verified, estimated, or unsupported.
9. **Verify bus routes and stops** from BRTA, DNCC, DSCC or Dhaka Nagar Paribahan, or from dated field observation. Replace the placeholder operators.
10. **Expand coverage** only with sourced data, and report coverage per area in the UI.

---

## 9. Phase 2 results: critical graph and journey result corrections

Date: 5 December 2026. Source of truth for the defects: sections 3 and 8 above. The architecture was not redesigned. The graph, search and ranking logic were corrected in place.

### 9.1 What changed

| Area | Change |
|---|---|
| Walking | Walking and same-place links come **only** from explicit `connections` records. No pedestrian link is inferred from coordinates any more. |
| Same-place | A co-located stop and station are joined by a `transfer` leg (zero distance, no walking). Such a change never forms a journey on its own. |
| Connection audit | Every connection is listed in `connectionAudit` with `accepted` or `rejected` and a reason. None is dropped. |
| Validity | Journey rules V1–V8 are written out in `data/engine.js`. V6 and V7 are new (route reuse). |
| Categories | Each category sorts independently, with its own rule text and metrics. Ties break on a stable journey signature. Each category winner is shown under its own heading, even when it repeats another winner. |
| Dataset validation | New `data/validate.js` checks duplicate ids, duplicate stops in a route, missing references, invalid station links, invalid route sequences, connection and direction records. The planner refuses to run on invalid data. |
| Directionality | Every route has a `direction` record: `status: unverified`, `allowed: [forward, reverse]`. Rides carry their direction and its status. `one-way` routes forbid the reverse ride. No reverse route was created. |
| Schema | `stops` lists are unique. `direction` and `connections` are defined. Object-id uniqueness is enforced by the validator, since JSON Schema cannot check it. |
| Removed | `speeds.transferMin` (unused, BUG-9). |
| Preserved | All 17 stops, 10 routes, 16 stations, 3 fare rates, route stop sequences, operator lists, and all `stop.station` fields. No fare value changed. |

### 9.2 Before and after, per defect

| ID | Before (Phase 1) | After (Phase 2) | Status |
|---|---|---|---|
| BUG-1 | 96,712 zero-length walk legs. 2,426 of 4,224 category picks contained one. | 0 zero-length walk legs. 0 of 4,176 category picks contain one. Co-located pairs are transfer legs. | **Fixed** |
| BUG-2 | 56 category picks were 0 m walk-only "journeys" (e.g. M10 → Mirpur-10 stop). | Co-located places return `samePlace` and no journeys. 0 zero-distance journeys across all pairs. | **Fixed** |
| BUG-3 | `stop.station` never read. Uttara Sector-4 link (861 m) dropped silently. | 8 connections migrated to explicit records. Each has an audit entry. C-UT4-UC rejected with reason "861 m exceeds the 400 m limit", and reported as a warning when it touches a query. | **Fixed** |
| BUG-4 | A line could be re-boarded after a walk (fixture reproduced). | Rules V5–V7 forbid it. A legitimate non-overlapping reuse (L, M, walk, L) remains valid (tested). | **Fixed** |
| BUG-5 | Six place names appear twice (stop and station at the same spot). UI shows both. | Unchanged. Out of Phase 2 scope. | **Open (TODO)** |
| BUG-6 | Duplicate stop within a route accepted. | Rejected by validator (`DUP_STOP_IN_ROUTE`). Planner refuses to build. Schema `uniqueItems` added. | **Fixed** |
| BUG-7 | No uniqueness check on stop or route ids. Schema could not check object arrays. | Validator checks stop, station, route and connection ids, missing references, invalid links and sequences. | **Fixed** |
| BUG-8 | Interface replaced repeated winners with "Same journey as above". 1,046 of 1,056 pairs had repeats. | Each category renders its own card, rule, metrics and runners-up. Placeholder removed. Checked by a sandboxed render of the real page script. | **Fixed** |
| BUG-9 | `speeds.transferMin` defined, never read. | Removed from data. Test confirms it is absent and unread. | **Fixed** |
| BUG-10 | Ties fell back to enumeration order. | Ties break on a stable journey signature. Rankings are identical across runs (tested). | **Fixed** |
| BUG-11 | Walking time counted twice in the score. Not stated in the UI. | Unchanged in the formula. The alternatives rule now states the weights in the UI text. | **Documented, not changed** |

### 9.3 Journey totals, before and after (all 1,056 ordered pairs)

| Measure | Before | After |
|---|---|---|
| Journeys returned | 79,958 | 79,160 |
| Average per pair | 75.7 | 75.0 |
| Pairs with no journey | 0 | 0 |
| Pairs at the same spot (samePlace) | 0 (returned a 0 m journey) | 12 directed pairs (6 co-located places, both ways) |
| Zero-length walk legs | 96,712 | 0 |
| Journeys made only of zero-distance legs | 12 | 0 |
| Walk-only journeys (real distance) | 2 (AG ↔ Agargaon bus stop, 116 m est.) | 2 (same two journeys) |
| Walk-only journeys, total | 14 | 2 |

The 798 fewer journeys come from removing zero-distance walks and inferred walks. I did not itemise each removed journey, so this is a limitation (§9.6).

Note: 1,044 pairs still have one journey winning two or more categories. This is correct. Each category shows that journey under its own heading.

### 9.4 Test results

Command: `node --test tests/planner.test.js tests/mrt-fare.test.js tests/validation.test.js tests/phase2.test.js`

| Suite | Total | Pass | Fail | TODO |
|---|---|---|---|---|
| `planner.test.js` | 12 | 12 | 0 | 0 |
| `mrt-fare.test.js` | 9 | 9 | 0 | 0 |
| `validation.test.js` | 46 | 45 | 0 | 1 (B13, BUG-5) |
| `phase2.test.js` | 38 | 38 | 0 | 0 |
| **All** | **105** | **104** | **0** | **1** |

Before Phase 2: 67 tests, 59 pass, 2 fail (A9, A10), 6 TODO. Phase 2 removed 5 TODO markers (B6, B7, B8, B11, F5) by fixing the defects, and fixed the 2 failures (A9, A10).

Groups covered: fare calculation (E1–E3, BUG-1 fare checks), directionality (B1, B2, DIR), unreachable destinations (F1), invalid transfers (F2, BUG-3), duplicate stops (A5, A9, F5, BUG-6), multi-transfer (F3, F4), walking limits (B5, D3, D4), regression against the original dataset (A1–A8, PRESERVE), all origin–destination pairs (G1–G4, BUG-1/2 all-pair checks).

### 9.5 Test corrections (honest record)

These tests were changed. Each change is listed with the reason.

| Test | Change | Reason |
|---|---|---|
| A10 | Now checks the validator rejects duplicate stop ids. | JSON Schema `uniqueItems` compares whole objects, so it cannot check ids. The original expectation was impossible to meet. |
| F5 | Now checks the planner refuses to build. | Same reason as A10: the duplicate is caught by the validator, not by the schema. |
| D3, D4 | Each route now has two stops, and walks are declared as connections. | The fixtures had single-stop routes, which the validator correctly rejects. |
| Planner "alternatives" test | Alternatives may now repeat category winners. | Winners must not be hidden (BUG-8). |
| Combination test | Change legs are ignored in the journey signature. | A change at the same place is not a walk. |
| G2 | Pairs at the same spot are excluded. | They return `samePlace` by design (BUG-2). |
| Same-place fixture test | Asserts the validator's fail-closed error, not the audit entry. The test name is corrected to 1,000 m. | The validator rejects a same-place link between distant places before the engine is reached, which is the intended behaviour. |

### 9.6 Remaining limitations

1. **No walking between different stops anywhere in the network.** Before, every pair within 400 m was linked automatically, but this was an inferred pedestrian path. Now only declared connections are used. None exists between different stops, so transfers between nearby stops are unavailable until connection data is supplied. This is correct, but it means fewer options.
2. **Only one real walking link** (Agargaon station to Agargaon bus stop, 116 m estimated). The 7 connections are: 6 same-place (co-located) and 1 walk. Connection verification is `unverified` for all.
3. **Walking distance is still straight-line × 1.25**, an assumption. No pedestrian path is verified, and no safety or accessibility data exists.
4. **Route directions are unverified.** Both directions are assumed for every route, and this is flagged on each ride. Real one-way routes can now be recorded, but none is recorded yet.
5. **The 798 fewer journeys are not itemised** by removed cause (§9.3).
6. **Interface tested in a sandbox**, not in a real browser. The DOM is stubbed. Layout, touch targets and map rendering are not checked.
7. **BUG-5 remains open.** Duplicate place names are still shown without a "same place" marker.
8. **Coverage is unchanged.** 17 stops, 10 routes, 16 stations. This is a small part of the Dhaka Metropolitan Area. Gulshan and most of DNCC and DSCC are absent. Results for them are "not in dataset".
9. **The validator checks structure, not truth.** A route can be structurally valid and still factually wrong. Verification comes from sources, which are not yet attached.
10. **BUG-11 is documented, not changed.** Walking time still counts twice in the composite score.

### 9.7 Recommended next priorities

1. Supply sourced connection data (pedestrian access, crossings) for stop-to-stop walks. Each connection needs a source and a verification status.
2. Record route directions from BRTA, DNCC, DSCC or operator sources. Set `one-way` where known, and keep `unverified` otherwise.
3. Resolve BUG-5 (mark same-place duplicates in the UI).
4. Itemise the 798 journeys removed in Phase 2, to confirm that none was a real option.
5. Test the interface in a real browser (layout, touch, map).
6. Verify routes, stops and fares from official sources, and label each with its source and date.
7. Reconcile the earlier 86-stop, 33-route dataset when it becomes available.

---

## 10. UI regression fix: data-load crash and missing validator tag

Reported from a browser screenshot: after typing a search and clicking "Student fares ON", the console showed `Cannot read properties of undefined (reading 'routes')`.

### 10.1 Cause

1. The page loaded its data with `fetch('data/transit.json')`. In the preview the relative file is not reachable, so `D` stayed undefined. The failure was caught, but the student toggle then called `browse()`, which reads `D.routes`. It crashed.
2. Separately, `index.html` never loaded `data/validate.js`, which the engine needs. A real browser would have failed when creating the planner. The Phase 2 tests missed this because they loaded the modules manually in the sandbox instead of reading the page's own script tags.

### 10.2 Fix

| Item | Change |
|---|---|
| Guards | `browse`, `results`, `search` do nothing until the data and planner exist. `results` shows "Loading the dataset…" meanwhile. |
| Loader | If `window.DHAKA_DATA` is set, it is used. Otherwise the page fetches the data, and if that fails it shows a message that names the fix. |
| Validator tag | `data/validate.js` is now loaded before `data/engine.js`. |
| Standalone build | `tools/build-standalone.js` writes `dhaka-transit-standalone.html`: the fare module, validator, engine and dataset inline, with no sibling files. Only the Leaflet CDN script remains. |

### 10.3 Before and after

| Check | Before | After |
|---|---|---|
| Student toggle with data unavailable | Uncaught TypeError (reading 'routes') | No error. Message shown. |
| `validate.js` loaded by the page | No | Yes |
| Page runs with no server or sibling files | No | Yes (standalone file) |
| Dataset in standalone equals `data/transit.json` | n/a | Yes (tested) |

### 10.4 Test results

`node --test tests/planner.test.js tests/mrt-fare.test.js tests/validation.test.js tests/phase2.test.js tests/ui-robustness.test.js`

| Suite | Total | Pass | Fail | TODO |
|---|---|---|---|---|
| planner | 12 | 12 | 0 | 0 |
| mrt-fare | 9 | 9 | 0 | 0 |
| validation | 46 | 45 | 0 | 1 (B13, BUG-5) |
| phase2 | 38 | 38 | 0 | 0 |
| ui-robustness (new) | 7 | 7 | 0 | 0 |
| **All** | **112** | **111** | **0** | **1** |

### 10.5 Limitations

- The screenshot run was not reproduced in a real browser. The crash was reproduced in a sandbox with a failing fetch, and the fix was verified the same way. The map (Leaflet from the CDN) and layout were not checked in a browser.
- Students should use `dhaka-transit-standalone.html` for preview or offline use. `index.html` still needs a server (or the standalone) to load data unless `DHAKA_DATA` is provided.
- Rebuild the standalone file after any change to `data/` or `index.html`: `node tools/build-standalone.js`.
