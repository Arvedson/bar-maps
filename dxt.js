// The game's texture files read the way the engine reads them, for the viewer's models
// (viewer-models.js): DDS (DXT1, DXT3 and DXT5 with their mip levels) and TGA. No imports, so the
// site's tools can use it too.
//
// Orientation: the engine loads a 2D DDS last row first, but a TGA or PNG top row first (rows in
// the order an image viewer shows them). WebGL puts a texture's rows where they are handed over, so
// here a DDS's 4x4 blocks are turned upside down, and a TGA comes out top row first, whatever corner
// the file starts in.

export const BLOCK_BYTES = { DXT1: 8, DXT3: 16, DXT5: 16 };

// { width, height, format, levels: [{ width, height, data }] }, the levels as the file has them
export function parseDDS(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x20534444) throw new Error('not a DDS file');
  const height = dv.getUint32(12, true), width = dv.getUint32(16, true), count = Math.max(1, dv.getUint32(28, true));
  const format = String.fromCharCode(u8[84], u8[85], u8[86], u8[87]), bs = BLOCK_BYTES[format];
  if (!bs) throw new Error(`DDS format ${format} is not read here`);
  const levels = [];
  for (let m = 0, o = 128, w = width, h = height; m < count; m++) {
    const size = Math.ceil(w / 4) * Math.ceil(h / 4) * bs;
    if (o + size > u8.length) break;
    levels.push({ width: w, height: h, data: u8.subarray(o, o + size) });
    o += size;
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
  }
  return { width, height, format, levels };
}

// a level's blocks with the texel rows turned over (a new array). A level 1 or 2 texels tall keeps
// its rows at the top of its blocks, so only those are swapped
export function flipDXT(level, format) {
  const bs = BLOCK_BYTES[format], bw = Math.ceil(level.width / 4), bh = Math.ceil(level.height / 4), rowBytes = bw * bs;
  const rows = Math.min(4, level.height), src = level.data, out = new Uint8Array(src.length);
  const c = format === 'DXT1' ? 0 : 8; // where the colour half of a block starts
  const r = [0, 0, 0, 0];
  for (let j = 0; j < bh; j++) {
    for (let i = 0; i < bw; i++) {
      const s = j * rowBytes + i * bs, d = (bh - 1 - j) * rowBytes + i * bs;
      // colour: two endpoints, then a byte of 2-bit indices per texel row
      out[d + c] = src[s + c]; out[d + c + 1] = src[s + c + 1]; out[d + c + 2] = src[s + c + 2]; out[d + c + 3] = src[s + c + 3];
      for (let y = 0; y < 4; y++) out[d + c + 4 + y] = src[s + c + 4 + (y < rows ? rows - 1 - y : y)];
      if (format === 'DXT5') { // two alpha endpoints, then 3-bit indices: 12 bits per texel row
        out[d] = src[s]; out[d + 1] = src[s + 1];
        const lo = src[s + 2] | (src[s + 3] << 8) | (src[s + 4] << 16), hi = src[s + 5] | (src[s + 6] << 8) | (src[s + 7] << 16);
        r[0] = lo & 0xfff; r[1] = lo >>> 12; r[2] = hi & 0xfff; r[3] = hi >>> 12;
        const n = (y) => r[y < rows ? rows - 1 - y : y];
        const nlo = n(0) | (n(1) << 12), nhi = n(2) | (n(3) << 12);
        out[d + 2] = nlo & 255; out[d + 3] = (nlo >>> 8) & 255; out[d + 4] = nlo >>> 16;
        out[d + 5] = nhi & 255; out[d + 6] = (nhi >>> 8) & 255; out[d + 7] = nhi >>> 16;
      } else if (format === 'DXT3') { // 4-bit alpha, two bytes per texel row
        for (let y = 0; y < 4; y++) {
          const sy = y < rows ? rows - 1 - y : y;
          out[d + 2 * y] = src[s + 2 * sy]; out[d + 2 * y + 1] = src[s + 2 * sy + 1];
        }
      }
    }
  }
  return out;
}

// a level decoded to RGBA bytes, rows in the order the engine loads them (the file's last row first),
// for browsers that cannot take DXT. DXT1 is read as RGBA DXT1: a 3-colour block's fourth index is
// transparent black
export function decodeDXT(level, format) {
  const { width: w, height: h, data } = level, bs = BLOCK_BYTES[format], bw = Math.ceil(w / 4);
  const out = new Uint8Array(w * h * 4), pal = new Uint8Array(16), alpha = new Uint8Array(8);
  const c = format === 'DXT1' ? 0 : 8;
  for (let by = 0; by < Math.ceil(h / 4); by++) for (let bx = 0; bx < bw; bx++) {
    const s = (by * bw + bx) * bs;
    const c0 = data[s + c] | (data[s + c + 1] << 8), c1 = data[s + c + 2] | (data[s + c + 3] << 8);
    for (const [k, v] of [[0, c0], [1, c1]]) {
      const r5 = (v >> 11) & 31, g6 = (v >> 5) & 63, b5 = v & 31;
      pal[k * 4] = (r5 << 3) | (r5 >> 2); pal[k * 4 + 1] = (g6 << 2) | (g6 >> 4); pal[k * 4 + 2] = (b5 << 3) | (b5 >> 2); pal[k * 4 + 3] = 255;
    }
    if (format !== 'DXT1' || c0 > c1) {
      for (let q = 0; q < 3; q++) { pal[8 + q] = (2 * pal[q] + pal[4 + q] + 1) / 3 | 0; pal[12 + q] = (pal[q] + 2 * pal[4 + q] + 1) / 3 | 0; }
      pal[11] = pal[15] = 255;
    } else {
      for (let q = 0; q < 3; q++) { pal[8 + q] = (pal[q] + pal[4 + q]) >> 1; pal[12 + q] = 0; }
      pal[11] = 255; pal[15] = 0;
    }
    let abits = 0, ahi = 0;
    if (format === 'DXT5') {
      const a0 = data[s], a1 = data[s + 1];
      alpha[0] = a0; alpha[1] = a1;
      if (a0 > a1) for (let q = 1; q < 7; q++) alpha[q + 1] = ((7 - q) * a0 + q * a1 + 3) / 7 | 0;
      else { for (let q = 1; q < 5; q++) alpha[q + 1] = ((5 - q) * a0 + q * a1 + 2) / 5 | 0; alpha[6] = 0; alpha[7] = 255; }
      abits = data[s + 2] | (data[s + 3] << 8) | (data[s + 4] << 16);
      ahi = data[s + 5] | (data[s + 6] << 8) | (data[s + 7] << 16);
    }
    for (let y = 0; y < 4; y++) {
      const iy = by * 4 + y;
      if (iy >= h) break;
      const oy = h - 1 - iy, idx = data[s + c + 4 + y];
      for (let x = 0; x < 4; x++) {
        const ix = bx * 4 + x;
        if (ix >= w) break;
        const o = (oy * w + ix) * 4, p = ((idx >> (2 * x)) & 3) * 4;
        out[o] = pal[p]; out[o + 1] = pal[p + 1]; out[o + 2] = pal[p + 2]; out[o + 3] = pal[p + 3];
        if (format === 'DXT5') {
          const t = y * 4 + x, bits = t < 8 ? (abits >>> (3 * t)) & 7 : (ahi >>> (3 * (t - 8))) & 7;
          out[o + 3] = alpha[bits];
        } else if (format === 'DXT3') {
          const nib = (data[s + 2 * y + (x >> 1)] >> (4 * (x & 1))) & 15;
          out[o + 3] = nib * 17;
        }
      }
    }
  }
  return out;
}

// { width, height, data } with RGBA rows top first: uncompressed or RLE, true colour or grey
export function parseTGA(u8) {
  const idLen = u8[0], cmap = u8[1], type = u8[2];
  const w = u8[12] | (u8[13] << 8), h = u8[14] | (u8[15] << 8), bpp = u8[16], desc = u8[17];
  if (cmap !== 0 || ![2, 3, 10, 11].includes(type)) throw new Error(`TGA type ${type} is not read here`);
  const px = bpp >> 3, grey = type === 3 || type === 11, out = new Uint8Array(w * h * 4);
  const topFirst = (desc & 0x20) !== 0, rightFirst = (desc & 0x10) !== 0;
  let p = 18 + idLen, i = 0;
  const pixel = () => {
    let r, g, b, a = 255;
    if (grey) { r = g = b = u8[p]; if (px === 2) a = u8[p + 1]; }
    else if (px === 2) { const v = u8[p] | (u8[p + 1] << 8); r = ((v >> 10) & 31) * 255 / 31 | 0; g = ((v >> 5) & 31) * 255 / 31 | 0; b = (v & 31) * 255 / 31 | 0; }
    else { b = u8[p]; g = u8[p + 1]; r = u8[p + 2]; if (px === 4) a = u8[p + 3]; }
    p += px;
    return [r, g, b, a];
  };
  const put = (v) => {
    const fx = i % w, fy = (i / w) | 0, x = rightFirst ? w - 1 - fx : fx, y = topFirst ? fy : h - 1 - fy, o = (y * w + x) * 4;
    out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; out[o + 3] = v[3];
    i++;
  };
  if (type === 2 || type === 3) { while (i < w * h) put(pixel()); }
  else {
    while (i < w * h && p < u8.length) {
      const head = u8[p++], n = (head & 127) + 1;
      if (head & 128) { const v = pixel(); for (let k = 0; k < n; k++) put(v); }
      else for (let k = 0; k < n; k++) put(pixel());
    }
  }
  return { width: w, height: h, data: out };
}
