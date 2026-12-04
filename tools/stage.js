// Copies the site into the folder it is published from (the GitHub Pages checkout of
// Arvedson/bar-maps), less what the site may not share. Of the game's files in models/, only the sets
// that models/licenses.json marks "publish": true go; a file in no set stays out. Every features.json
// gets "model": null (or "decal": null) for the types that would need a file left out, so the viewer
// draws its own stand-ins there. Files in the target that the site no longer has are removed; .git and
// .nojekyll stay. Then commit and push the target.
//   node tools/stage.js <target dir>
// Author: Arvedson.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = process.argv[2];
if (!out || !fs.existsSync(out)) { console.error('usage: node tools/stage.js <target dir (it must exist)>'); process.exit(1); }

const licences = JSON.parse(fs.readFileSync(path.join(root, 'models', 'licenses.json'), 'utf8'));
const OWN = new Set(['LICENSES.md', 'licenses.json']); // the site's own notes in models/
const shared = (file) => OWN.has(file) || licences.sets.some((s) => s.publish && s.prefixes.some((p) => file.startsWith(p)));
const SKIP = /(^|\/)(\.git|node_modules)(\/|$)|\.bak$|~$/;

const walk = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  if (SKIP.test(r)) return [];
  return e.isDirectory() ? walk(path.join(dir, e.name), r) : [r];
});

const all = walk(root);
const files = all.filter((r) => !r.startsWith('models/') || shared(r.slice('models/'.length)));
const withheld = all.filter((r) => r.startsWith('models/') && !shared(r.slice('models/'.length)));
let written = 0, marked = 0;
for (const r of files) {
  const src = path.join(root, r), dst = path.join(out, r);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  let body = fs.readFileSync(src);
  if (/(^|\/)features\.json$/.test(r)) {
    const spec = JSON.parse(body.toString('utf8'));
    for (const t of spec.types || []) {
      if ([t.model, t.tex1, t.tex2, t.normal, t.decal].filter(Boolean).every(shared)) continue;
      if ('decal' in t) t.decal = null; else t.model = null;
      marked++;
    }
    body = Buffer.from(JSON.stringify(spec));
  }
  if (fs.existsSync(dst) && fs.readFileSync(dst).equals(body)) continue;
  fs.writeFileSync(dst, body);
  written++;
}

// what the site doesn't have any more, or may not share
const keep = new Set(files);
let removed = 0;
for (const r of walk(out)) {
  if (r === '.nojekyll' || keep.has(r)) continue;
  fs.rmSync(path.join(out, r));
  removed++;
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');

console.log(`${files.length} files, ${written} written, ${removed} removed from the target`);
console.log(`${marked} feature types left to the viewer's stand-ins; ${withheld.length} model files not published:`);
const sets = new Map();
for (const r of withheld) {
  const f = r.slice('models/'.length), s = licences.sets.find((x) => x.prefixes.some((p) => f.startsWith(p)));
  const k = s ? `${s.what} (${s.license})` : 'in no set of models/licenses.json';
  sets.set(k, (sets.get(k) || 0) + 1);
}
for (const [k, n] of sets) console.log(`  ${n} ${k}`);
