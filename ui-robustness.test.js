// Run: node --test tests/ui-robustness.test.js
// Regression tests for the screenshot bug: "Cannot read properties of undefined (reading 'routes')"
// when the data file could not be loaded and the student toggle was clicked. Also covers the
// missing validator script tag and the single-file standalone build.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const D = JSON.parse(read('data/transit.json'));

function sandbox({ fetchImpl, embedded = null }) {
  const els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} } });
  const ctx = {
    document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null },
    console, setTimeout: f => { if (typeof f === 'function') f(); return 0; }, Date, Math, Object, Array, Promise, JSON, Map, Set, Number, String, Intl
  };
  if (fetchImpl) ctx.fetch = fetchImpl;
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, els };
}
const appScript = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).pop();

test('the page loads the validator before the engine (regression: missing tag)', () => {
  const html = read('index.html');
  const v = html.indexOf('data/validate.js'), e = html.indexOf('data/engine.js');
  assert.ok(v > 0 && e > 0 && v < e, 'validate.js must be loaded before engine.js');
});

test('the screenshot bug: with the data unavailable, clicking the student toggle does not throw', () => {
  const html = read('index.html');
  const { ctx, els } = sandbox({ fetchImpl: () => Promise.reject(new Error('no server')) });
  for (const f of ['data/fare.js', 'data/validate.js', 'data/engine.js']) vm.runInContext(read(f), ctx);
  vm.runInContext(appScript(html), ctx);
  assert.doesNotThrow(() => vm.runInContext('S.stu = !S.stu; renderTop(); browse(); results();', ctx));
  assert.doesNotThrow(() => vm.runInContext("S.from = null; S.to = null; search();", ctx));
});

test('with no data, the page shows a clear message instead of an empty or broken view', async () => {
  const html = read('index.html');
  const { ctx, els } = sandbox({ fetchImpl: () => Promise.reject(new Error('no server')) });
  for (const f of ['data/fare.js', 'data/validate.js', 'data/engine.js']) vm.runInContext(read(f), ctx);
  vm.runInContext(appScript(html), ctx);
  await new Promise(r => setTimeout(r, 5));
  assert.match(els.results.innerHTML, /Could not load data\/transit\.json/);
});

test('the standalone build has no sibling script files, only the Leaflet CDN script', () => {
  const html = read('dhaka-transit-standalone.html');
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js']);
});

test('the standalone build embeds exactly the data in data/transit.json', () => {
  const html = read('dhaka-transit-standalone.html');
  const m = html.match(/window\.DHAKA_DATA = (\{[\s\S]*?\});<\/script>/);
  assert.ok(m, 'embedded data not found');
  assert.deepEqual(JSON.parse(m[1]), D);
});

test('the standalone page plans a journey and renders category sections with no errors', () => {
  const html = read('dhaka-transit-standalone.html');
  const { ctx, els } = sandbox({ fetchImpl: undefined });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  for (const s of scripts.slice(0, -1)) vm.runInContext(s, ctx);
  vm.runInContext(scripts[scripts.length - 1], ctx);
  vm.runInContext("S.from = P['B-UT4']; S.to = P['B-FG']; search(); S.stu = true; renderTop(); browse(); results();", ctx);
  const out = els.results.innerHTML;
  for (const t of ['Easiest', 'Cheapest', 'Fastest', 'Fewest transfers']) assert.ok(out.includes(t), t);
  assert.ok(!out.includes('Same journey as above'));
});

test('the standalone page works with no fetch at all (file:// and sandboxed previews)', () => {
  const html = read('dhaka-transit-standalone.html');
  const { ctx } = sandbox({ fetchImpl: undefined });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.doesNotThrow(() => { for (const s of scripts) vm.runInContext(s, ctx); });
});
