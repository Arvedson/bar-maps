// Exports a built .sdz into the files the web viewer loads, everything the engine draws the ground
// with: the heightmap, the ground texture (decoded from the SMT tiles), the heightmap's own normals,
// the ground's normals (the heightmap's blended with the map's detail normal map the way the engine
// blends them) with the specular exponent, the specular colour, the splat distribution and the splat
// detail normal textures, the sky (the six faces of the cube map), the metal spots, geos, features
// and start positions, and the light, fog and water values of mapinfo.lua (with the engine's
// defaults). The map's DDS images are read the way the engine reads them: last row first.
//
// Besides those (JPEGs for phones and for the first view), it writes the full-resolution set: the
// ground texture, the detail normal map and the specular map as the game itself holds them on the
// GPU (DXT1/DXT5 blocks at the game's size, gzipped), and the splat textures at their own size.
//
//   node export.js <map.sdz> <outDir>
//
// It writes PNGs; tools/jpegs.sh turns the big ones into the JPEGs the viewer loads.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const [sdzPath, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const out = (name) => path.join(outDir, name);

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
    files[name.toLowerCase()] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const files = unzip(fs.readFileSync(sdzPath));

// --- mapinfo.lua: the tables the viewer needs, read key by key ------------------------------------
const mapinfo = files['mapinfo.lua'].toString('utf8').replace(/--[^\n]*/g, '');
function section(src, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*\\{`, 'i').exec(src);
  if (!m) return '';
  let i = m.index + m[0].length, depth = 1;
  const start = i;
  for (; i < src.length && depth; i++) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; }
  return src.slice(start, i - 1);
}
const raw = (sec, key) => { const m = new RegExp(`(?:^|[\\s,{])${key}\\s*=\\s*(\\{[^}]*\\}|"[^"]*"|[^,\\s}]+)`, 'i').exec(sec); return m ? m[1] : undefined; };
const str = (sec, key, d) => { const v = raw(sec, key); return v && v[0] === '"' ? v.slice(1, -1) : d; };
const num = (sec, key, d) => { const v = raw(sec, key); return v !== undefined && !isNaN(parseFloat(v)) ? parseFloat(v) : d; };
const vec = (sec, key, d) => { const v = raw(sec, key); return v && v[0] === '{' ? v.slice(1, -1).split(',').map((s) => parseFloat(s)).filter((x) => !isNaN(x)) : d; };
const bool = (sec, key, d) => { const v = raw(sec, key); return v === 'true' ? true : v === 'false' ? false : d; };
const has = (sec, key) => raw(sec, key) !== undefined;
const TOP = mapinfo.replace(/\b\w+\s*=\s*\{[\s\S]*?\}/g, ''); // top-level keys only (rough, enough for these)
const LIGHT = section(mapinfo, 'lighting'), ATMO = section(mapinfo, 'atmosphere'), WATER = section(mapinfo, 'water');
const RES = section(mapinfo, 'resources'), SPLATS = section(mapinfo, 'splats'), SMFT = section(mapinfo, 'smf');

// --- SMF -----------------------------------------------------------------------------------
const mapfile = str(mapinfo, 'mapfile');
const smf = files[mapfile.toLowerCase()];
const I = (o) => smf.readInt32LE(o);
const mapx = I(24), mapy = I(28);
const minH = smf.readFloatLE(44), maxH = smf.readFloatLE(48);
const ptr = { height: I(52), type: I(56), tiles: I(60), minimap: I(64), metal: I(68), feature: I(72) };
const W = mapx * 8, H = mapy * 8; // elmos

// heights: (mapx+1)*(mapy+1) uint16 at 8 elmos
const hw = mapx + 1, hh = mapy + 1;
const full = new Float32Array(hw * hh);
for (let i = 0; i < hw * hh; i++) full[i] = minH + smf.readUInt16LE(ptr.height + i * 2) / 65535 * (maxH - minH);
// the viewer's mesh: every point (8 elmos), as the engine's own (phones take every second one)
const STEP = 1, gw = (hw - 1) / STEP + 1, gh = (hh - 1) / STEP + 1;
const grid = new Float32Array(gw * gh);
let lo = Infinity, hi = -Infinity;
for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) {
  const v = full[(z * STEP) * hw + x * STEP]; grid[z * gw + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
}
const q = Buffer.alloc(gw * gh * 2);
for (let i = 0; i < grid.length; i++) q.writeUInt16LE(Math.round((grid[i] - lo) / (hi - lo) * 65535), i * 2);
fs.writeFileSync(out('heights.bin'), q);
const hBil = (x, z) => {
  const gx = Math.min(hw - 1.001, Math.max(0, x / 8)), gz = Math.min(hh - 1.001, Math.max(0, z / 8));
  const x0 = gx | 0, z0 = gz | 0, fx = gx - x0, fz = gz - z0, i = z0 * hw + x0;
  return (full[i] * (1 - fx) + full[i + 1] * fx) * (1 - fz) + (full[i + hw] * (1 - fx) + full[i + hw + 1] * fx) * fz;
};

// metal spots: connected groups in the metal map (mapx/2 cells of 16 elmos)
const mw = mapx / 2, mh = mapy / 2, maxMetal = num(TOP, 'maxmetal', 0.02);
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

// features: [x, z, y, rotation, kind] grouped by what the viewer draws them as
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
  else {
    // the biome (its colours) and which of the set's models it is (its size)
    const m = name.match(/rocks\d*_(\w+?)_(\d+)$/i) || [0, 'def', 0];
    features.rocks.push(item.concat([m[1].toLowerCase(), +m[2]]));
  }
  f += 24;
}

// starts
const starts = [...mapinfo.matchAll(/startpos\s*=\s*\{\s*x\s*=\s*([\d.]+)\s*,\s*z\s*=\s*([\d.]+)/g)]
  .map((m) => { const x = +m[1], z = +m[2]; return { x, z, y: +hBil(x, z).toFixed(1) }; });

// --- images --------------------------------------------------------------------------------
function png(w, h, data, channels) {
  const stride = w * channels, rawRows = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(rawRows, y * (stride + 1) + 1);
  const chunk = (type, d) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), d]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = { 1: 0, 3: 2, 4: 6 }[channels];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rawRows, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
// 8 bit, non-interlaced PNGs (grey, grey+alpha, RGB, RGBA) to RGBA
function readPNG(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); ct = buf[p + 17]; if (buf[p + 16] !== 8 || buf[p + 20]) throw new Error('only 8 bit non-interlaced PNGs'); }
    else if (type === 'IDAT') idat.push(buf.slice(p + 8, p + 8 + len));
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct], stride = w * ch, data = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const ft = data[y * (stride + 1)], s = y * (stride + 1) + 1, d = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[d + x - ch] : 0, b = y ? px[d - stride + x] : 0, c = x >= ch && y ? px[d - stride + x - ch] : 0;
      let v = data[s + x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[d + x] = v & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * ch;
    if (ch === 1) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = px[o]; rgba[i * 4 + 3] = 255; }
    else if (ch === 2) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = px[o]; rgba[i * 4 + 3] = px[o + 1]; }
    else { rgba[i * 4] = px[o]; rgba[i * 4 + 1] = px[o + 1]; rgba[i * 4 + 2] = px[o + 2]; rgba[i * 4 + 3] = ch === 4 ? px[o + 3] : 255; }
  }
  return { w, h, rgba };
}
// the top level of a DDS: DXT1/DXT5 or uncompressed 32 bit, to RGBA (faces: the six of a cube map)
function readDDS(buf) {
  const h = buf.readUInt32LE(12), w = buf.readUInt32LE(16), mips = Math.max(1, buf.readUInt32LE(28));
  const pfFlags = buf.readUInt32LE(80), fourcc = buf.toString('latin1', 84, 88), caps2 = buf.readUInt32LE(112);
  const nFaces = (caps2 & 0x200) ? 6 : 1, faces = [];
  let o = 128;
  const levelSize = (lw, lh) => (pfFlags & 0x4) ? Math.ceil(lw / 4) * Math.ceil(lh / 4) * (fourcc === 'DXT1' ? 8 : 16) : lw * lh * 4;
  for (let fi = 0; fi < nFaces; fi++) {
    const rgba = new Uint8Array(w * h * 4);
    if (pfFlags & 0x4) decodeDXT(buf, o, w, h, fourcc, rgba);
    else {
      const masks = [92, 96, 100, 104].map((k) => buf.readUInt32LE(k));
      const sh = masks.map((m) => (m ? 31 - Math.clz32(m & -m) : 0));
      for (let i = 0; i < w * h; i++) {
        const v = buf.readUInt32LE(o + i * 4);
        for (let c = 0; c < 4; c++) rgba[i * 4 + c] = masks[c] ? (v & masks[c]) >>> sh[c] : 255;
      }
    }
    faces.push(rgba);
    let lw = w, lh = h;
    for (let m = 0; m < mips; m++) { o += levelSize(lw, lh); lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1); }
  }
  return { w, h, faces };
}
function decodeDXT(buf, o, w, h, fourcc, rgba) {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), dxt5 = fourcc === 'DXT5', bs = dxt5 ? 16 : 8;
  const al = new Uint8Array(8), pr = new Uint8Array(4), pg = new Uint8Array(4), pb = new Uint8Array(4);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++, o += bs) {
    let aLo = 0, aHi = 0;
    if (dxt5) {
      const a0 = buf[o], a1 = buf[o + 1];
      al[0] = a0; al[1] = a1;
      if (a0 > a1) for (let i = 1; i < 7; i++) al[i + 1] = Math.round(((7 - i) * a0 + i * a1) / 7);
      else { for (let i = 1; i < 5; i++) al[i + 1] = Math.round(((5 - i) * a0 + i * a1) / 5); al[6] = 0; al[7] = 255; }
      aLo = buf[o + 2] | (buf[o + 3] << 8) | (buf[o + 4] << 16);
      aHi = buf[o + 5] | (buf[o + 6] << 8) | (buf[o + 7] << 16);
    }
    const c = o + (dxt5 ? 8 : 0), c0 = buf.readUInt16LE(c), c1 = buf.readUInt16LE(c + 2), bits = buf.readUInt32LE(c + 4);
    const r0 = (c0 >> 11) * 255 / 31, g0 = ((c0 >> 5) & 63) * 255 / 63, b0 = (c0 & 31) * 255 / 31;
    const r1 = (c1 >> 11) * 255 / 31, g1 = ((c1 >> 5) & 63) * 255 / 63, b1 = (c1 & 31) * 255 / 31;
    pr[0] = r0; pg[0] = g0; pb[0] = b0; pr[1] = r1; pg[1] = g1; pb[1] = b1;
    if (dxt5 || c0 > c1) {
      pr[2] = (2 * r0 + r1) / 3; pg[2] = (2 * g0 + g1) / 3; pb[2] = (2 * b0 + b1) / 3;
      pr[3] = (r0 + 2 * r1) / 3; pg[3] = (g0 + 2 * g1) / 3; pb[3] = (b0 + 2 * b1) / 3;
    } else { pr[2] = (r0 + r1) / 2; pg[2] = (g0 + g1) / 2; pb[2] = (b0 + b1) / 2; pr[3] = pg[3] = pb[3] = 0; }
    for (let py = 0; py < 4; py++) for (let px = 0; px < 4; px++) {
      const X = bx * 4 + px, Y = by * 4 + py; if (X >= w || Y >= h) continue;
      const t = py * 4 + px, ci = (bits >>> (2 * t)) & 3, d = (Y * w + X) * 4;
      rgba[d] = pr[ci]; rgba[d + 1] = pg[ci]; rgba[d + 2] = pb[ci];
      rgba[d + 3] = dxt5 ? al[t < 8 ? (aLo >>> (3 * t)) & 7 : (aHi >>> (3 * (t - 8))) & 7] : (!dxt5 && c0 <= c1 && ci === 3 ? 0 : 255);
    }
  }
}
// --- the GPU textures of the full-resolution set --------------------------------------------------
// a gzipped DDS of DXT1/DXT5 levels (WebGL wants every level's sides in whole blocks, so a chain
// stops before a side stops being a multiple of 4)
function writeDDS(name, fourcc, levels) {
  const hdr = Buffer.alloc(128);
  hdr.write('DDS ', 0, 'latin1'); hdr.writeUInt32LE(124, 4); hdr.writeUInt32LE(0xA1007, 8);
  hdr.writeUInt32LE(levels[0].h, 12); hdr.writeUInt32LE(levels[0].w, 16); hdr.writeUInt32LE(levels[0].data.length, 20);
  hdr.writeUInt32LE(levels.length, 28);
  hdr.writeUInt32LE(32, 76); hdr.writeUInt32LE(0x4, 80); hdr.write(fourcc, 84, 'latin1');
  hdr.writeUInt32LE(0x401008, 108);
  const gz = zlib.gzipSync(Buffer.concat([hdr, ...levels.map((l) => l.data)]), { level: 9 });
  fs.writeFileSync(out(name), gz);
  return { file: name, w: levels[0].w, h: levels[0].h, levels: levels.length, bytes: gz.length };
}
// a DDS file's DXT levels turned the way the engine turns a 2D DDS (last row first): the block rows in
// reverse order and the four rows inside every block reversed
function ddsEngineRows(buf) {
  const h = buf.readUInt32LE(12), w = buf.readUInt32LE(16), mips = Math.max(1, buf.readUInt32LE(28));
  const pfFlags = buf.readUInt32LE(80), fourcc = buf.toString('latin1', 84, 88);
  if (!(pfFlags & 0x4) || (fourcc !== 'DXT1' && fourcc !== 'DXT5')) return null;
  const bs = fourcc === 'DXT1' ? 8 : 16, levels = [];
  let o = 128;
  for (let m = 0, lw = w, lh = h; m < mips && lw % 4 === 0 && lh % 4 === 0; m++, lw >>= 1, lh >>= 1) {
    const bw = lw / 4, bh = lh / 4, size = bw * bh * bs, dst = Buffer.alloc(size);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const s = o + (by * bw + bx) * bs, d = ((bh - 1 - by) * bw + bx) * bs;
      buf.copy(dst, d, s, s + bs);
      if (bs === 16) { // the alpha indices: three bits a texel, a row of four in every twelve bits
        const lo = dst[d + 2] | (dst[d + 3] << 8) | (dst[d + 4] << 16), hi = dst[d + 5] | (dst[d + 6] << 8) | (dst[d + 7] << 16);
        const nlo = (hi >>> 12) | ((hi & 0xfff) << 12), nhi = (lo >>> 12) | ((lo & 0xfff) << 12);
        dst[d + 2] = nlo & 255; dst[d + 3] = (nlo >>> 8) & 255; dst[d + 4] = nlo >>> 16;
        dst[d + 5] = nhi & 255; dst[d + 6] = (nhi >>> 8) & 255; dst[d + 7] = nhi >>> 16;
      }
      const c = d + bs - 4; // the colour indices: a byte a row
      const r0 = dst[c], r1 = dst[c + 1];
      dst[c] = dst[c + 3]; dst[c + 1] = dst[c + 2]; dst[c + 2] = r1; dst[c + 3] = r0;
    }
    levels.push({ w: lw, h: lh, data: dst });
    o += size;
  }
  return { fourcc, levels };
}
// a plain DXT1 encoder for the small levels the SMT tiles do not hold: the block's colour box along
// the diagonal its colours follow, pulled in by a sixteenth, end points in 5:6:5, each texel the
// nearest of the four colours
function encodeDXT1(rgb, w, h) {
  const bw = w >> 2, bh = h >> 2, res = Buffer.alloc(bw * bh * 8), px = new Float64Array(48);
  const q = (v, n) => Math.round(Math.min(255, Math.max(0, v)) * n / 255);
  const to565 = (c) => (q(c[0], 31) << 11) | (q(c[1], 63) << 5) | q(c[2], 31);
  const from565 = (v) => [(v >> 11) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const lo = [255, 255, 255], hi = [0, 0, 0], mean = [0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const s = ((by * 4 + (i >> 2)) * w + bx * 4 + (i & 3)) * 3;
      for (let c = 0; c < 3; c++) { const v = rgb[s + c]; px[i * 3 + c] = v; mean[c] += v / 16; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
    }
    let cg = 0, cb = 0;
    for (let i = 0; i < 16; i++) { const dr = px[i * 3] - mean[0]; cg += dr * (px[i * 3 + 1] - mean[1]); cb += dr * (px[i * 3 + 2] - mean[2]); }
    if (cg < 0) [lo[1], hi[1]] = [hi[1], lo[1]];
    if (cb < 0) [lo[2], hi[2]] = [hi[2], lo[2]];
    let c0 = to565(hi.map((v, c) => v - (v - lo[c]) / 16)), c1 = to565(lo.map((v, c) => v + (hi[c] - v) / 16));
    if (c0 < c1) [c0, c1] = [c1, c0];
    const o = (by * bw + bx) * 8;
    res.writeUInt16LE(c0, o); res.writeUInt16LE(c1, o + 2);
    if (c0 === c1) continue; // one colour: every index 0
    const p0 = from565(c0), p1 = from565(c1);
    const pal = [p0, p1, p0.map((v, c) => (2 * v + p1[c]) / 3), p0.map((v, c) => (v + 2 * p1[c]) / 3)];
    let bits = 0;
    for (let i = 0; i < 16; i++) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < 4; k++) {
        const e = (px[i * 3] - pal[k][0]) ** 2 + (px[i * 3 + 1] - pal[k][1]) ** 2 + (px[i * 3 + 2] - pal[k][2]) ** 2;
        if (e < bd) { bd = e; best = k; }
      }
      bits |= best << (2 * i);
    }
    res.writeUInt32LE(bits >>> 0, o + 4);
  }
  return res;
}
// box filter (each output texel averages the source texels it covers), any number of channels
function resample(src, sw, sh, ch, dw, dh) {
  const res = new Uint8Array(dw * dh * ch), rx = sw / dw, ry = sh / dh, acc = new Float64Array(ch);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const x0 = Math.floor(x * rx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * rx));
    const y0 = Math.floor(y * ry), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ry));
    acc.fill(0); let n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const s = (yy * sw + xx) * ch; for (let c = 0; c < ch; c++) acc[c] += src[s + c]; n++; }
    const d = (y * dw + x) * ch; for (let c = 0; c < ch; c++) res[d + c] = Math.round(acc[c] / n);
  }
  return res;
}
const channels = (rgba, n, pick) => { const o = new Uint8Array(n * pick.length); for (let i = 0; i < n; i++) for (let c = 0; c < pick.length; c++) o[i * pick.length + c] = rgba[i * 4 + pick[c]]; return o; };

// --- the ground texture from the SMT (DXT1 tiles of 32x32 texels) --------------------------------
let t = ptr.tiles;
const numFiles = I(t); t += 8;
let smtName;
for (let i = 0; i < numFiles; i++) { t += 4; const e = smf.indexOf(0, t); smtName = smf.slice(t, e).toString('latin1'); t = e + 1; }
const smt = files[path.posix.join(path.posix.dirname(mapfile), smtName).toLowerCase()];
const TW = mapx / 4, TH = mapy / 4, texW = mapx * 8, texH = mapy * 8;
const tex = new Uint8Array(texW * texH * 3), tileRGBA = new Uint8Array(32 * 32 * 4);
for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
  decodeDXT(smt, 32 + smf.readInt32LE(t + (ty * TW + tx) * 4) * 680, 32, 32, 'DXT1', tileRGBA);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const s = (y * 32 + x) * 4, d = ((ty * 32 + y) * texW + tx * 32 + x) * 3;
    tex[d] = tileRGBA[s]; tex[d + 1] = tileRGBA[s + 1]; tex[d + 2] = tileRGBA[s + 2];
  }
}
const TEX_OUT = Math.min(4096, texW), TEX_OUT_H = Math.round(TEX_OUT * texH / texW);
fs.writeFileSync(out('texture.png'), png(TEX_OUT, TEX_OUT_H, resample(tex, texW, texH, 3, TEX_OUT, TEX_OUT_H), 3));
// the full-resolution set: the ground texture as the SMT holds it, its DXT1 blocks laid out tile by tile
// at each of the tiles' four levels (32, 16, 8 and 4 texels a tile), then the smaller levels encoded here
const FULL = {};
{
  const levels = [];
  for (let L = 0; L < 4; L++) {
    const tb = 8 >> L, bw = TW * tb, at = [0, 512, 640, 672][L], lvl = Buffer.alloc(bw * TH * tb * 8);
    for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
      const s = 32 + smf.readInt32LE(t + (ty * TW + tx) * 4) * 680 + at;
      for (let by = 0; by < tb; by++) smt.copy(lvl, ((ty * tb + by) * bw + tx * tb) * 8, s + by * tb * 8, s + (by + 1) * tb * 8);
    }
    levels.push({ w: texW >> L, h: texH >> L, data: lvl });
  }
  for (let w = texW >> 4, h = texH >> 4; w >= 4 && h >= 4 && w % 4 === 0 && h % 4 === 0; w >>= 1, h >>= 1)
    levels.push({ w, h, data: encodeDXT1(resample(tex, texW, texH, 3, w, h), w, h) });
  FULL.diffuse = writeDDS('texture.dds.gz', 'DXT1', levels);
}

// --- the ground's normals, as the engine composes them, and the specular map -----------------------
// The heightmap's vertex normals (8 elmos), read bilinearly; the detail normal map (tangent space,
// alpha: how much of it replaces the heightmap's normal) mixed in with the engine's own frame:
//   t = normalize(cross(n, -x)), s = cross(n, t), n' = normalize(mix(n, mat3(s, t, n) * d, a)).
// Stored: R, G = n'.x, n'.z (n'.y follows), B = the specular exponent (the specular map's alpha).
const vnX = new Float32Array(hw * hh), vnZ = new Float32Array(hw * hh);
for (let z = 0; z < hh; z++) for (let x = 0; x < hw; x++) {
  const hx0 = full[z * hw + Math.max(0, x - 1)], hx1 = full[z * hw + Math.min(hw - 1, x + 1)];
  const hz0 = full[Math.max(0, z - 1) * hw + x], hz1 = full[Math.min(hh - 1, z + 1) * hw + x];
  const dx = (hx1 - hx0) / ((Math.min(hw - 1, x + 1) - Math.max(0, x - 1)) * 8), dz = (hz1 - hz0) / ((Math.min(hh - 1, z + 1) - Math.max(0, z - 1)) * 8);
  const l = Math.sqrt(dx * dx + dz * dz + 1);
  vnX[z * hw + x] = -dx / l; vnZ[z * hw + x] = -dz / l;
}
const bil = (arr, x, z) => {
  const gx = Math.min(hw - 1.0001, Math.max(0, x)), gz = Math.min(hh - 1.0001, Math.max(0, z));
  const x0 = gx | 0, z0 = gz | 0, fx = gx - x0, fz = gz - z0, i = z0 * hw + x0;
  return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fz) + (arr[i + hw] * (1 - fx) + arr[i + hw + 1] * fx) * fz;
};
const detailName = str(RES, 'detailnormaltex'), specName = str(RES, 'speculartex');
// the engine loads a 2D DDS last row first: the map's north edge (z = 0) gets the file's last row
const engineRows = (d) => {
  if (!d) return d;
  const src = d.faces[0], row = src.length / d.h, dst = new Uint8Array(src.length);
  for (let y = 0; y < d.h; y++) dst.set(src.subarray((d.h - 1 - y) * row, (d.h - y) * row), y * row);
  d.faces[0] = dst;
  return d;
};
const detail = detailName && files['maps/' + detailName.toLowerCase()] ? engineRows(readDDS(files['maps/' + detailName.toLowerCase()])) : null;
const spec = specName && files['maps/' + specName.toLowerCase()] ? engineRows(readDDS(files['maps/' + specName.toLowerCase()])) : null;
const NW = TEX_OUT, NH = TEX_OUT_H;
const detailOut = detail ? resample(detail.faces[0], detail.w, detail.h, 4, NW, NH) : null;
const specAlpha = spec ? resample(channels(spec.faces[0], spec.w * spec.h, [3]), spec.w, spec.h, 1, NW, NH) : null;
const nrm = new Uint8Array(NW * NH * 3);
for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
  const wx = (x + 0.5) / NW * W, wz = (y + 0.5) / NH * H;
  let nx = bil(vnX, wx / 8, wz / 8), nz = bil(vnZ, wx / 8, wz / 8), ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
  const i = y * NW + x;
  if (detailOut) {
    const a = detailOut[i * 4 + 3] / 255;
    if (a > 0) {
      const dx = detailOut[i * 4] / 127.5 - 1, dy = detailOut[i * 4 + 1] / 127.5 - 1, dz = detailOut[i * 4 + 2] / 127.5 - 1;
      // t = normalize(cross(n, (-1, 0, 0))) = (0, -nz, ny) / |..|; s = cross(n, t)
      const tl = Math.hypot(nz, ny) || 1, tx_ = 0, ty_ = -nz / tl, tz_ = ny / tl;
      const sx = ny * tz_ - nz * ty_, sy = nz * tx_ - nx * tz_, sz = nx * ty_ - ny * tx_;
      const px = sx * dx + tx_ * dy + nx * dz, py = sy * dx + ty_ * dy + ny * dz, pz = sz * dx + tz_ * dy + nz * dz;
      nx += (px - nx) * a; ny += (py - ny) * a; nz += (pz - nz) * a;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    }
  }
  nrm[i * 3] = Math.round((nx * 0.5 + 0.5) * 255); nrm[i * 3 + 1] = Math.round((nz * 0.5 + 0.5) * 255);
  nrm[i * 3 + 2] = specAlpha ? specAlpha[i] : 0;
}
fs.writeFileSync(out('normal.png'), png(NW, NH, nrm, 3));
// the heightmap's own normals at its vertices (R, G = x, z): the engine turns the splat detail
// normals into world space with their frame, and where the splats add up to 1 the splat detail
// normals replace the detail normal map's work entirely
const hn = new Uint8Array(hw * hh * 3);
for (let i = 0; i < hw * hh; i++) { hn[i * 3] = Math.round((vnX[i] * 0.5 + 0.5) * 255); hn[i * 3 + 1] = Math.round((vnZ[i] * 0.5 + 0.5) * 255); hn[i * 3 + 2] = 128; }
fs.writeFileSync(out('heightnormal.png'), png(hw, hh, hn, 3));
if (spec) {
  const SW = Math.min(2048, spec.w), SH = Math.round(SW * spec.h / spec.w);
  fs.writeFileSync(out('specular.png'), png(SW, SH, resample(channels(spec.faces[0], spec.w * spec.h, [0, 1, 2]), spec.w, spec.h, 3, SW, SH), 3));
}
// the detail normal and specular maps for the full-resolution set: the DDS files' own blocks
for (const [key, name] of [['detail', detailName], ['specular', specName]]) {
  const b = name && /\.dds$/i.test(name) && files['maps/' + name.toLowerCase()];
  const d = b ? ddsEngineRows(b) : null;
  if (d && d.levels.length) FULL[key] = writeDDS(`${key}.dds.gz`, d.fourcc, d.levels);
}

// --- splats: the distribution (RGBA, one channel per detail texture) and the four detail textures,
// stored as R, G = the normal's x, y (z follows), B = the diffuse alpha (when the map uses it)
const splatName = str(RES, 'splatdistrtex'), dntsNames = [1, 2, 3, 4].map((k) => str(RES, 'splatdetailnormaltex' + k));
const loadImage = (name) => {
  const b = name && files['maps/' + name.toLowerCase()];
  if (!b) return null;
  if (/\.dds$/i.test(name)) { const d = readDDS(b); return { w: d.w, h: d.h, rgba: d.faces[0] }; }
  if (/\.png$/i.test(name)) return readPNG(b);
  return null;
};
const splat = loadImage(splatName);
let dntsCount = 0;
if (splat && dntsNames.every(Boolean)) {
  const SW = Math.min(512, splat.w), SH = Math.round(SW * splat.h / splat.w);
  fs.writeFileSync(out('splat.png'), png(SW, SH, resample(splat.rgba, splat.w, splat.h, 4, SW, SH), 4));
  // the full-resolution set takes them at their own size, lossless
  FULL.splat = splat.w > SW ? 'splat_full.png' : 'splat.png';
  if (splat.w > SW) fs.writeFileSync(out('splat_full.png'), png(splat.w, splat.h, splat.rgba, 4));
  FULL.dnts = [];
  dntsNames.forEach((n, k) => {
    const img = loadImage(n);
    if (!img) return;
    const DW = Math.min(512, img.w), DH = Math.round(DW * img.h / img.w), rga = channels(img.rgba, img.w * img.h, [0, 1, 3]);
    fs.writeFileSync(out(`dnts${k + 1}.png`), png(DW, DH, resample(rga, img.w, img.h, 3, DW, DH), 3));
    if (img.w > DW) fs.writeFileSync(out(`dnts${k + 1}_full.png`), png(img.w, img.h, rga, 3));
    FULL.dnts[k] = img.w > DW ? `dnts${k + 1}_full.png` : `dnts${k + 1}.jpg`;
    dntsCount++;
  });
}

// --- the sky: the six faces of the cube map in GL order (+x, -x, +y, -y, +z, -z) -------------------
const skyName = str(ATMO, 'skybox');
let skyFaces = 0;
if (skyName && files['maps/' + skyName.toLowerCase()]) {
  const sky = readDDS(files['maps/' + skyName.toLowerCase()]);
  if (sky.faces.length === 6) {
    ['px', 'nx', 'py', 'ny', 'pz', 'nz'].forEach((n, k) => fs.writeFileSync(out(`sky_${n}.png`), png(sky.w, sky.h, channels(sky.faces[k], sky.w * sky.h, [0, 1, 2]), 3)));
    skyFaces = 6;
  }
}

// heightmap view: greyscale, one pixel per grid point
const hm = new Uint8Array(gw * gh);
for (let i = 0; i < grid.length; i++) hm[i] = Math.round((grid[i] - lo) / (hi - lo) * 255);
fs.writeFileSync(out('heightmap.png'), png(gw, gh, hm, 1));

// --- data.json ---------------------------------------------------------------------------------
const groundDiffuse = vec(LIGHT, 'grounddiffusecolor', [0.5, 0.5, 0.5]);
const unitDiffuse = vec(LIGHT, 'unitdiffusecolor', [0.7, 0.7, 0.7]);
const data = {
  name: str(mapinfo, 'name'), shortname: str(mapinfo, 'shortname'), description: str(mapinfo, 'description'), author: str(mapinfo, 'author'),
  sizeX: mapx / 64, sizeZ: mapy / 64, elmosX: W, elmosZ: H,
  players: starts.length,
  wind: [num(ATMO, 'minwind', 5), num(ATMO, 'maxwind', 25)], tidal: num(TOP, 'tidalstrength', 0), gravity: num(TOP, 'gravity', 130),
  heights: { file: 'heights.bin', w: gw, h: gh, min: +lo.toFixed(2), max: +hi.toFixed(2), spacing: STEP * 8 },
  // kept for older pages
  sunDir: vec(LIGHT, 'sundir', [0, 1, 2]), sunColor: vec(ATMO, 'suncolor', [1, 1, 1]), groundAmbient: vec(LIGHT, 'groundambientcolor', [0.5, 0.5, 0.5]),
  groundDiffuse, skyColor: vec(ATMO, 'skycolor', [0.1, 0.15, 0.7]), fogColor: vec(ATMO, 'fogcolor', [0.7, 0.7, 0.8]),
  waterColor: has(WATER, 'planecolor') ? vec(WATER, 'planecolor') : vec(WATER, 'basecolor', [0, 0, 0]), waterBase: vec(WATER, 'basecolor', [0, 0, 0]),
  // everything the engine draws the map with (mapinfo values, the engine's defaults where unset)
  light: {
    sunDir: vec(LIGHT, 'sundir', [0, 1, 2]),
    groundAmbient: vec(LIGHT, 'groundambientcolor', [0.5, 0.5, 0.5]), groundDiffuse,
    groundSpecular: vec(LIGHT, 'groundspecularcolor', [0.1, 0.1, 0.1]), groundShadowDensity: num(LIGHT, 'groundshadowdensity', 0.8),
    specularExponent: num(LIGHT, 'specularexponent', 100),
    unitAmbient: vec(LIGHT, 'unitambientcolor', [0.4, 0.4, 0.4]), unitDiffuse, unitSpecular: vec(LIGHT, 'unitspecularcolor', unitDiffuse),
    unitShadowDensity: num(LIGHT, 'unitshadowdensity', 0.8),
  },
  atmosphere: {
    fogStart: num(ATMO, 'fogstart', 0.1), fogEnd: num(ATMO, 'fogend', 1), fogColor: vec(ATMO, 'fogcolor', [0.7, 0.7, 0.8]),
    sunColor: vec(ATMO, 'suncolor', [1, 1, 1]), skyColor: vec(ATMO, 'skycolor', [0.1, 0.15, 0.7]),
  },
  water: {
    absorb: vec(WATER, 'absorb', [0, 0, 0]), base: vec(WATER, 'basecolor', [0, 0, 0]), min: vec(WATER, 'mincolor', [0, 0, 0]),
    surface: vec(WATER, 'surfacecolor', [0.75, 0.8, 0.85]), surfaceAlpha: num(WATER, 'surfacealpha', 0.55),
    diffuse: vec(WATER, 'diffusecolor', [1, 1, 1]), specular: vec(WATER, 'specularcolor', groundDiffuse),
    specularPower: num(WATER, 'specularpower', 20), specularFactor: num(WATER, 'specularfactor', 1),
    ambientFactor: num(WATER, 'ambientfactor', 1), diffuseFactor: num(WATER, 'diffusefactor', 1),
    fresnelMin: num(WATER, 'fresnelmin', 0.2), fresnelMax: num(WATER, 'fresnelmax', 0.8), fresnelPower: num(WATER, 'fresnelpower', 4),
    perlinStartFreq: num(WATER, 'perlinstartfreq', 8), perlinLacunarity: num(WATER, 'perlinlacunarity', 3), perlinAmplitude: num(WATER, 'perlinamplitude', 0.9),
    windSpeed: num(WATER, 'windspeed', 1), shoreWaves: bool(WATER, 'shorewaves', true),
    reflDistortion: num(WATER, 'reflectiondistortion', 1), blurBase: num(WATER, 'blurbase', 2), blurExponent: num(WATER, 'blurexponent', 1.5),
    plane: has(WATER, 'planecolor') ? vec(WATER, 'planecolor') : null, // set: the sea runs on past the map's edges
    voidWater: bool(TOP, 'voidwater', false),
  },
  splats: { scales: vec(SPLATS, 'texscales', [0.02, 0.02, 0.02, 0.02]), mults: vec(SPLATS, 'texmults', [1, 1, 1, 1]), diffuseAlpha: bool(RES, 'splatdetailnormaldiffusealpha', false) },
  textures: { normal: 'normal.jpg', heightNormal: 'heightnormal.jpg', specular: spec ? 'specular.jpg' : null, splat: dntsCount === 4 ? 'splat.png' : null, dnts: dntsCount === 4 ? [1, 2, 3, 4].map((k) => `dnts${k}.jpg`) : null, sky: skyFaces ? ['px', 'nx', 'py', 'ny', 'pz', 'nz'].map((n) => `sky_${n}.jpg`) : null,
    // the game's own GPU textures at its resolution, for browsers that take DXT (desktops)
    full: FULL.diffuse ? { ...FULL, splat: dntsCount === 4 ? FULL.splat : null, dnts: dntsCount === 4 ? FULL.dnts : null,
      bytes: ['diffuse', 'detail', 'specular'].reduce((s, k) => s + (FULL[k] ? FULL[k].bytes : 0), 0) } : null },
  starts, mexes, features,
};
fs.writeFileSync(out('data.json'), JSON.stringify(data));
console.log(`${data.name}: ${mapx / 64}x${mapy / 64}, grid ${gw}x${gh} (${lo.toFixed(0)}..${hi.toFixed(0)}), texture ${TEX_OUT}x${TEX_OUT_H} from ${texW}x${texH}, ` +
  `normals${detail ? ' with the detail normal map' : ''}${spec ? ', specular' : ''}, ${dntsCount} splat detail textures, ${skyFaces ? 'sky' : 'no sky'}, ` +
  `${mexes.length} mexes, ${features.geos.length} geos, ${features.trees.length} trees, ${features.rocks.length} rocks, ${features.crystals.length} crystals, ${starts.length} starts`);
console.log('full set: ' + ['diffuse', 'detail', 'specular'].filter((k) => FULL[k])
  .map((k) => `${k} ${FULL[k].w}x${FULL[k].h} (${FULL[k].levels} levels, ${(FULL[k].bytes / 1048576).toFixed(1)} MB)`).join(', ')
  + (FULL.splat ? `, splats ${FULL.splat}` : ''));

// the features with the game's own models and textures (features.js): features.json here, the models
// and their textures in the site's models/ (shared by every map)
require('./features').exportFeatures(files, outDir);
