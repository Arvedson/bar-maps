// Writes maps/<id>/index.html for every map in maps.json from tools/map-template.html, so each
// map has its own link with its own share preview. Run after editing maps.json:
//   node tools/build-pages.js
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(root, 'maps.json'), 'utf8'));
const template = fs.readFileSync(path.join(__dirname, 'map-template.html'), 'utf8');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

for (const m of cat.maps) {
  const dir = path.join(root, 'maps', m.id);
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  const html = template
    .replace(/{{ID}}/g, esc(m.id))
    .replace(/{{NAME}}/g, esc(m.name))
    .replace(/{{SIZE}}/g, `${data.sizeX}x${data.sizeZ}`)
    .replace(/{{MODE}}/g, esc(m.mode))
    .replace(/{{STATUS}}/g, esc(cat.statuses[m.status].label))
    .replace(/{{DESC}}/g, esc(m.summary));
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  console.log(`maps/${m.id}/index.html`);
}
