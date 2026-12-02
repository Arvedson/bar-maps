// Exports a built .sdz into the files the web viewer loads: a downsampled heightmap (uint16),
// the ground texture decoded from the SMT tiles, metal spots, geos, features, start positions and
// the mapinfo numbers. Usage: node export.js <map.sdz> <outDir> [extra images to copy...]
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const [sdzPath, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });

// --- zip -----------------------------------------------------------------------------------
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
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const files = unzip(fs.readFileSync(sdzPath));
const mapinfo = files['mapinfo.lua'].toString('utf8');
const str = (key) => (mapinfo.match(new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`)) || [])[1];
const num = (key) => parseFloat((mapinfo.match(new RegExp(`\\b${key}\\s*=\\s*(-?[\\d.]+)`)) || [])[1]);
const vec = (key) => ((mapinfo.match(new RegExp(`\\b${key}\\s*=\\s*\\{([^}]*)\\}`)) || [])[1] || '').split(',').map(parseFloat);

// --- SMF -----------------------------------------------------------------------------------
const smf = files[str('mapfile')];
const I = (o) => smf.readInt32LE(o);
const mapx = I(24), mapy = I(28);
const minH = smf.readFloatLE(44), maxH = smf.readFloatLE(48);
const ptr = { height: I(52), type: I(56), tiles: I(60), minimap: I(64), metal: I(68), feature: I(72) };
const W = mapx * 8, H = mapy * 8; // elmos

// heights: (mapx+1)*(mapy+1) uint16 at 8 elmos; keep every 2nd point (16 elmos)
const hw = mapx + 1, hh = mapy + 1;
const heightAt = (ix, iz) => minH + smf.readUInt16LE(ptr.height + (iz * hw + ix) * 2) / 65535 * (maxH - minH);
const STEP = 2, gw = (hw - 1) / STEP + 1, gh = (hh - 1) / STEP + 1;
const grid = new Float32Array(gw * gh);
let lo = Infinity, hi = -Infinity;
for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) {
  const v = heightAt(x * STEP, z * STEP); grid[z * gw + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
}
const q = Buffer.alloc(gw * gh * 2);
for (let i = 0; i < grid.length; i++) q.writeUInt16LE(Math.round((grid[i] - lo) / (hi - lo) * 65535), i * 2);
fs.writeFileSync(path.join(outDir, 'heights.bin'), q);
const hBil = (x, z) => {
  const gx = Math.min(gw - 1.001, Math.max(0, x / (STEP * 8))), gz = Math.min(gh - 1.001, Math.max(0, z / (STEP * 8)));
  const x0 = gx | 0, z0 = gz | 0, fx = gx - x0, fz = gz - z0, i = z0 * gw + x0;
  return (grid[i] * (1 - fx) + grid[i + 1] * fx) * (1 - fz) + (grid[i + gw] * (1 - fx) + grid[i + gw + 1] * fx) * fz;
};

// metal spots: connected groups in the metal map (mapx/2 cells of 16 elmos)
const mw = mapx / 2, mh = mapy / 2, maxMetal = num('maxmetal');
const metal = smf.slice(ptr.metal, ptr.metal + mw * mh);
const seen = new Uint8Array(mw * mh), mexes = [];
for (let i = 0; i < mw * mh; i++) {
  if (!metal[i] || seen[i]) continue;
  let sum = 0, sx = 0, sz = 0; const st = [i]; seen[i] = 1;
  while (st.length) {
    const c = st.pop(), cx = c % mw, cz = (c / mw) | 0, v = metal[c] * maxMetal;
    sum += v; sx += (cx + 0.5) * 16 * v; sz += (cz + 0.5) * 16 * v;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz, n = nz * mw + nx;
      if (nx >= 0 && nx < mw && nz >= 0 && nz < mh && metal[n] && !seen[n]) { seen[n] = 1; st.push(n); }
    }
  }
  const x = sx / sum, z = sz / sum;
  mexes.push({ x: Math.round(x), z: Math.round(z), y: +hBil(x, z).toFixed(1), worth: +(sum / 1000).toFixed(2) });
}

// features
let f = ptr.feature;
const nTypes = I(f), nFeat = I(f + 4); f += 8;
const typeNames = [];
for (let i = 0; i < nTypes; i++) { const e = smf.indexOf(0, f); typeNames.push(smf.slice(f, e).toString('latin1')); f = e + 1; }
const features = { trees: [], rocks: [], geos: [], crystals: [] };
for (let i = 0; i < nFeat; i++) {
  const name = typeNames[smf.readInt32LE(f)];
  const x = smf.readFloatLE(f + 4), z = smf.readFloatLE(f + 12), rot = smf.readFloatLE(f + 16);
  const item = [Math.round(x), Math.round(z), +hBil(x, z).toFixed(1), +((rot / 32768) * Math.PI).toFixed(3)];
  if (/geo/i.test(name)) features.geos.push(item);
  else if (/crystal/i.test(name)) features.crystals.push(item.concat([+(name.match(/(\d)$/) || [0, 1])[1]]));
  else if (/tree/i.test(name)) features.trees.push(item);
  else features.rocks.push(item);
  f += 24;
}

// starts
const starts = [...mapinfo.matchAll(/startpos\s*=\s*\{\s*x\s*=\s*([\d.]+)\s*,\s*z\s*=\s*([\d.]+)/g)]
  .map((m) => { const x = +m[1], z = +m[2]; return { x, z, y: +hBil(x, z).toFixed(1) }; });

// --- ground texture from the SMT (DXT1 tiles of 32x32 texels) --------------------------------
let t = ptr.tiles;
const numFiles = I(t); t += 8;
let smtName;
for (let i = 0; i < numFiles; i++) { t += 4; const e = smf.indexOf(0, t); smtName = smf.slice(t, e).toString('latin1'); t = e + 1; }
const smt = files[path.posix.join(path.posix.dirname(str('mapfile')), smtName)];
const TW = mapx / 4, TH = mapy / 4, texW = mapx * 8, texH = mapy * 8;
const tex = Buffer.alloc(texW * texH * 3);
const c565 = (v) => [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];
for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
  const tile = smf.readInt32LE(t + (ty * TW + tx) * 4);
  const base = 32 + tile * 680;
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
    const o = base + (by * 8 + bx) * 8;
    const v0 = smt.readUInt16LE(o), v1 = smt.readUInt16LE(o + 2), bits = smt.readUInt32LE(o + 4);
    const a = c565(v0), b = c565(v1);
    const pal = v0 > v1
      ? [a, b, a.map((c, k) => (2 * c + b[k]) / 3), a.map((c, k) => (c + 2 * b[k]) / 3)]
      : [a, b, a.map((c, k) => (c + b[k]) / 2), [0, 0, 0]];
    for (let py = 0; py < 4; py++) for (let px = 0; px < 4; px++) {
      const col = pal[(bits >>> (2 * (py * 4 + px))) & 3];
      const X = tx * 32 + bx * 4 + px, Y = ty * 32 + by * 4 + py, d = (Y * texW + X) * 3;
      tex[d] = col[0]; tex[d + 1] = col[1]; tex[d + 2] = col[2];
    }
  }
}
// box-filter down to at most 4096 wide
function resample(src, sw, sh, dw, dh) {
  const out = Buffer.alloc(dw * dh * 3), rx = sw / dw, ry = sh / dh;
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const x0 = Math.floor(x * rx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * rx));
    const y0 = Math.floor(y * ry), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ry));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const s = (yy * sw + xx) * 3; r += src[s]; g += src[s + 1]; b += src[s + 2]; n++; }
    const d = (y * dw + x) * 3; out[d] = r / n; out[d + 1] = g / n; out[d + 2] = b / n;
  }
  return out;
}
function png(w, h, data, channels) {
  const stride = w * channels, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const chunk = (type, d) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), d]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const TEX_OUT = Math.min(4096, texW), TEX_OUT_H = Math.round(TEX_OUT * texH / texW);
fs.writeFileSync(path.join(outDir, 'texture.png'), png(TEX_OUT, TEX_OUT_H, resample(tex, texW, texH, TEX_OUT, TEX_OUT_H), 3));

// heightmap view: greyscale, one pixel per grid point
const hm = Buffer.alloc(gw * gh);
for (let i = 0; i < grid.length; i++) hm[i] = Math.round((grid[i] - lo) / (hi - lo) * 255);
fs.writeFileSync(path.join(outDir, 'heightmap.png'), png(gw, gh, hm, 1));

// --- data.json ---------------------------------------------------------------------------------
const data = {
  name: str('name'), shortname: str('shortname'), description: str('description'), author: str('author'),
  sizeX: mapx / 64, sizeZ: mapy / 64, elmosX: W, elmosZ: H,
  players: starts.length,
  wind: [num('minwind'), num('maxwind')], tidal: num('tidalstrength'), gravity: num('gravity'),
  heights: { file: 'heights.bin', w: gw, h: gh, min: +lo.toFixed(2), max: +hi.toFixed(2), spacing: STEP * 8 },
  sunDir: vec('sundir'), sunColor: vec('suncolor'), groundAmbient: vec('groundambientcolor'),
  groundDiffuse: vec('grounddiffusecolor'), skyColor: vec('skycolor'), fogColor: vec('fogcolor'),
  waterColor: vec('planecolor'), waterBase: vec('basecolor'),
  starts, mexes, features,
};
fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data));
console.log(`${data.name}: ${mapx / 64}x${mapy / 64}, grid ${gw}x${gh} (${lo.toFixed(0)}..${hi.toFixed(0)}), texture ${TEX_OUT}x${TEX_OUT_H} from ${texW}x${texH}, ` +
  `${mexes.length} mexes, ${features.geos.length} geos, ${features.trees.length} trees, ${features.rocks.length} rocks, ${features.crystals.length} crystals, ${starts.length} starts`);
