// Builds dhaka-transit-standalone.html: one file with the modules and dataset inline.
// It needs no server and no sibling files. Source of truth stays in data/ and index.html.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const safe = s => s.replace(/<\/script/gi, '<\\/script');

let html = read('index.html');
const inline = {
  'data/fare.js': read('data/fare.js'),
  'data/validate.js': read('data/validate.js'),
  'data/engine.js': read('data/engine.js')
};
for (const [src, code] of Object.entries(inline)) {
  const tag = `<script src="${src}"></script>`;
  if (!html.includes(tag)) throw new Error('missing tag ' + tag);
  html = html.replace(tag, `<script>\n${safe(code)}\n</script>`);
}
const data = JSON.parse(read('data/transit.json'));
const dataTag = `<script>window.DHAKA_DATA = ${safe(JSON.stringify(data))};</script>`;
const appStart = html.lastIndexOf('<script>\nconst $ = ');
if (appStart < 0) throw new Error('app script not found');
html = html.slice(0, appStart) + dataTag + '\n' + html.slice(appStart);
fs.writeFileSync(path.join(root, 'dhaka-transit-standalone.html'), html);
console.log('built dhaka-transit-standalone.html, bytes:', html.length);
