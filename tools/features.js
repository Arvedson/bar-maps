// The features a map places (trees, rocks, crystals, geo cracks), with the game's own models and
// textures, for the 3D viewer: it draws them as the game does (viewer-models.js).
//
//   node tools/features.js path/to/map.sdz maps/<id>
//
// Writes maps/<id>/features.json and copies what it needs into models/ (shared by every map):
// the .s3o models as they are, and their textures (.dds and .tga gzipped, .png as they are).
// export.js runs it too. The models and textures come from the map's archive when it ships them,
// else from Beyond All Reason's own game package: the newest "byar:test" version in the BAR install
// (BAR_DATA, or %LOCALAPPDATA%/Programs/Beyond-All-Reason/data).
//
// How a feature name becomes a model follows the game's feature definitions (features/*.lua):
//   treetype0..15            enginetrees_override.lua: the four 0 A.D. firs in turn, upright, the
//                            tree material (alpha cutout, fixed roughness, per-tree tint)
//   rocks30_<biome>_<nn>     rocks30.lua: Beherith's rocks, tilted to the ground, PBR from tex2;
//                            also <map>_rocks30_<biome>_<nn>, a map's own copy of one (Basalt Isle
//                            2.2 ships them with less metal), drawn as the rock it copies
//   pilha_crystal_<colour><n> pilha_crystal.lua: crystals, tilted to the ground, PBR from tex2
//   editor_geocrack          geovent.lua: no model, a ground decal (the crack) 64 elmos across
//   anything else            objects3d/<name>.s3o if the map or the game has it, else nothing
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SITE = path.resolve(__dirname, '..');
const MODELS = path.join(SITE, 'models');

// --- archives --------------------------------------------------------------------------------
function unzip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const loff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('latin1');
    const start = loff + 30 + buf.readUInt16LE(loff + 26) + buf.readUInt16LE(loff + 28);
    const raw = buf.slice(start, start + csize);
    files[name.toLowerCase()] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nlen + elen + clen;
  }
  return files;
}

// BAR's game package from its rapid pool: { get(name) -> Buffer | null, version }
function barGame() {
  const data = process.env.BAR_DATA || path.join(process.env.LOCALAPPDATA || '', 'Programs/Beyond-All-Reason/data');
  const rapid = path.join(data, 'rapid');
  let line = null;
  if (fs.existsSync(rapid)) {
    for (const repo of fs.readdirSync(rapid)) {
      const v = path.join(rapid, repo, 'byar', 'versions.gz');
      if (!fs.existsSync(v)) continue;
      line = zlib.gunzipSync(fs.readFileSync(v)).toString('latin1').split('\n').find((l) => l.startsWith('byar:test,')) || line;
    }
  }
  if (!line) throw new Error(`no Beyond All Reason game package under ${data} (set BAR_DATA to BAR's data folder)`);
  const [, hash, , version] = line.split(',');
  const sdp = zlib.gunzipSync(fs.readFileSync(path.join(data, 'packages', hash + '.sdp')));
  const index = new Map();
  for (let p = 0; p < sdp.length;) {
    const n = sdp[p], name = sdp.slice(p + 1, p + 1 + n).toString('latin1').toLowerCase(); p += 1 + n;
    index.set(name, sdp.slice(p, p + 16).toString('hex')); p += 24;
  }
  return {
    version,
    get(name) {
      const md5 = index.get(name.toLowerCase());
      return md5 ? zlib.gunzipSync(fs.readFileSync(path.join(data, 'pool', md5.slice(0, 2), md5.slice(2) + '.gz'))) : null;
    },
  };
}

// --- the map's features ------------------------------------------------------------------------
function readFeatures(smf) {
  const mapx = smf.readInt32LE(24), mapy = smf.readInt32LE(28);
  const minH = smf.readFloatLE(44), maxH = smf.readFloatLE(48), hPtr = smf.readInt32LE(52);
  const W = mapx + 1, H = mapy + 1;
  const hAt = (i, j) => minH + (smf.readUInt16LE(hPtr + 2 * (Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i)))) / 65535) * (maxH - minH);
  const height = (x, z) => {
    const fx = x / 8, fz = z / 8, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    return (hAt(i, j) * (1 - tx) + hAt(i + 1, j) * tx) * (1 - tz) + (hAt(i, j + 1) * (1 - tx) + hAt(i + 1, j + 1) * tx) * tz;
  };
  let f = smf.readInt32LE(72);
  const nTypes = smf.readInt32LE(f), nFeat = smf.readInt32LE(f + 4); f += 8;
  const names = [];
  for (let i = 0; i < nTypes; i++) { const e = smf.indexOf(0, f); names.push(smf.slice(f, e).toString('latin1')); f = e + 1; }
  const items = [];
  for (let i = 0; i < nFeat; i++, f += 24) {
    const x = smf.readFloatLE(f + 4), z = smf.readFloatLE(f + 12);
    // the engine takes the rotation as a heading (short) and puts the feature on the ground
    items.push({ type: smf.readInt32LE(f), x, z, y: height(x, z), heading: Math.trunc(smf.readFloatLE(f + 16)) });
  }
  return { names, items };
}

// --- a feature name -> what the game draws for it ---------------------------------------------
const FIRS = ['fir_tree_smallest.s3o', 'fir_tree_small.s3o', 'fir_tree_medium.s3o', 'fir_tree_large.s3o'];
function resolve(name, has) {
  const n = name.toLowerCase();
  let m;
  if ((m = n.match(/^treetype(\d+)$/))) {
    return { model: FIRS[+m[1] % FIRS.length], normal: 'tree_fir_tall_5_normal.dds', material: 'tree', upright: true };
  }
  if ((m = n.match(/^(?:\w+?_)?rocks30_([a-z]+)_(\d\d)$/))) {
    // the "map" biome draws the def rocks unless the map ships its own rocks30_map textures
    const biome = m[1] === 'map' && !has('unittextures/rocks30_map_color.dds') ? 'def' : m[1];
    return { model: `rocks30/rocks30_${biome}_${m[2]}.s3o`, normal: `rocks30_${biome}_normal.dds`, material: 'pbr', upright: false };
  }
  if ((m = n.match(/^pilha_crystal((?:_[a-z]+)?)(\d)$/))) {
    return { model: `pilha_crystal${m[1]}_${m[2]}.s3o`, normal: 'pilha_crystal_normal.png', material: 'pbr', upright: false };
  }
  if (n === 'editor_geocrack') return { decal: 'editor_geovent_crack.dds', half: 32 };
  if (has(`objects3d/${n}.s3o`)) return { model: `${n}.s3o`, normal: null, material: 'feature', upright: true };
  return null;
}

// the two texture names in an .s3o's header
function s3oTextures(b) {
  const str = (o) => (o ? b.slice(o, b.indexOf(0, o)).toString('latin1') : '');
  return [str(b.readInt32LE(44)), str(b.readInt32LE(48))];
}

function exportFeatures(files, outDir, log = console.log) {
  const smfName = Object.keys(files).find((n) => n.endsWith('.smf'));
  const { names, items } = readFeatures(files[smfName]);
  let game = null;
  const fromGame = (name) => { game = game || barGame(); return game.get(name); };
  const get = (name) => files[name.toLowerCase()] || fromGame(name);
  const has = (name) => !!get(name);

  const copied = new Set();
  const copy = (src, dst, gz) => { // into models/, once per run
    if (copied.has(dst)) return true;
    const buf = get(src);
    if (!buf) return false;
    const out = path.join(MODELS, dst);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, gz ? zlib.gzipSync(buf, { level: 9 }) : buf);
    copied.add(dst);
    return true;
  };
  const texture = (name) => { // the file the viewer loads for a texture
    if (!name) return null;
    const n = name.toLowerCase(), gz = /\.(dds|tga)$/.test(n);
    return copy(`unittextures/${n}`, `tex/${n}${gz ? '.gz' : ''}`, gz) ? `tex/${n}${gz ? '.gz' : ''}` : null;
  };

  const used = [...new Set(items.map((it) => it.type))].sort((a, b) => a - b);
  const types = [], typeOf = new Map(), missing = [];
  for (const t of used) {
    const r = resolve(names[t], has);
    if (!r) { missing.push(names[t]); continue; }
    let def;
    if (r.decal) {
      const tex = texture(r.decal);
      if (!tex) { missing.push(names[t]); continue; }
      def = { name: names[t], decal: tex, half: r.half };
    } else {
      const s3o = get(`objects3d/${r.model}`);
      if (!s3o) { missing.push(names[t]); continue; }
      copy(`objects3d/${r.model}`, r.model, false);
      const [t1, t2] = s3oTextures(s3o);
      def = { name: names[t], model: r.model, tex1: texture(t1), tex2: texture(t2), normal: texture(r.normal), material: r.material, upright: r.upright };
    }
    typeOf.set(t, types.length);
    types.push(def);
  }
  // the BRDF lookup table of the game's model shader (CC0)
  if (!fs.existsSync(path.join(MODELS, 'brdf.png'))) {
    const lut = get('modelmaterials_gl4/brdf_0.png');
    if (lut) { fs.mkdirSync(MODELS, { recursive: true }); fs.writeFileSync(path.join(MODELS, 'brdf.png'), lut); }
  }
  const out = {
    game: game ? game.version : null,
    types,
    // [type, x, z, ground height, heading (the engine's short: 65536 a turn)]
    items: items.filter((it) => typeOf.has(it.type)).map((it) => [typeOf.get(it.type), +it.x.toFixed(1), +it.z.toFixed(1), +it.y.toFixed(1), it.heading]),
  };
  fs.writeFileSync(path.join(outDir, 'features.json'), JSON.stringify(out));
  log(`features.json: ${out.items.length} features of ${types.length} types${missing.length ? `; no model for ${missing.join(', ')}` : ''}${game ? ` (models from ${game.version})` : ''}`);
  return out;
}

module.exports = { exportFeatures, unzip };

if (require.main === module) {
  const [sdz, outDir] = process.argv.slice(2);
  if (!sdz || !outDir) { console.error('usage: node tools/features.js path/to/map.sdz maps/<id>'); process.exit(1); }
  fs.mkdirSync(outDir, { recursive: true });
  exportFeatures(unzip(fs.readFileSync(sdz)), outDir);
}
