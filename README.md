# Dhaka Transit Planner

A bus-first, multimodal journey planner for Dhaka (bus and MRT Line-6). It ranks journeys by practical usefulness, not by transport mode.

**Status: prototype. Most data is unverified.** Coverage is a small subset of Dhaka (17 bus stops, 10 bus routes, 16 metro stations). Fares, routes, operators, walking paths and travel times are estimates or placeholders until they are verified. See `docs/validation-report.md`.

## Files

- `index.html`: the app. Loads data from `data/transit.json`, so it needs a web server (or GitHub Pages).
- `dhaka-transit-standalone.html`: one file with the code and data built in. Works without a server.
- `data/transit.json`: the dataset (source of truth).
- `data/transit.schema.json`: structure rules for the dataset.
- `data/validate.js`: checks the dataset; the planner refuses invalid data.
- `data/engine.js`: the journey planner.
- `data/fare.js`: metro fare lookup (placeholder bands, UNVERIFIED).
- `tests/`: automated tests.
- `tools/build-standalone.js`: rebuilds the standalone file.
- `docs/`: audit, validation report and roadmap.

## Run

Serve the folder and open the page:

    python3 -m http.server 8000

Then visit http://localhost:8000. Or just open `dhaka-transit-standalone.html`.

## Test

    npm test

Requires Node 18 or newer. No packages to install.

## Rebuild the standalone file

    npm run build

Run this after changing anything in `data/` or `index.html`.

## Data policy

- Nothing is marked `approved` or `observed` without a recorded source and date.
- Route directions are `unverified`; both directions are assumed and flagged.
- Walking is used only where an explicit connection record exists.
- Metro fares are placeholders and are labelled UNVERIFIED.
- Times, distances and walking are estimates.

## Licence

Unlicensed. Add a licence before publishing.
