// An .s3o model read the way the engine reads it (rts/Rendering/Models/S3OParser.cpp), flattened for
// drawing: every piece moved to its place in the model (an .s3o piece carries only an offset from its
// parent), strips and quads cut into triangles as the engine cuts them, and per vertex the tangent
// along the texture's u that ModelUtils::CalculateTangents gives the normal maps. No imports, so the
// site's tools can use it too.
//
//   parseS3O(bytes) -> { tex1, tex2, position, normal, uv, tangent, index, min, max }

export function parseS3O(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (String.fromCharCode(...u8.subarray(0, 11)) !== 'Spring unit') throw new Error('not an .s3o model');
  const f32 = (o) => dv.getFloat32(o, true), i32 = (o) => dv.getInt32(o, true);
  const str = (o) => {
    if (o <= 0 || o >= u8.length) return '';
    let e = o;
    while (e < u8.length && u8[e]) e++;
    return String.fromCharCode(...u8.subarray(o, e));
  };
  const P = [], N = [], UV = [], T = [], I = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];

  function piece(off, gx, gy, gz, depth) {
    if (depth > 64 || off <= 0 || off + 52 > u8.length) return;
    const numChildren = i32(off + 4), children = i32(off + 8);
    const numVertices = i32(off + 12), vertices = i32(off + 16), primType = i32(off + 24);
    const tableSize = i32(off + 28), table = i32(off + 32);
    const ox = gx + f32(off + 40), oy = gy + f32(off + 44), oz = gz + f32(off + 48);
    const base = P.length / 3;
    const nv = vertices > 0 && vertices + numVertices * 32 <= u8.length ? numVertices : 0;
    for (let a = 0; a < nv; a++) {
      const o = vertices + a * 32;
      const x = ox + f32(o), y = oy + f32(o + 4), z = oz + f32(o + 8);
      P.push(x, y, z);
      if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
      let nx = f32(o + 12), ny = f32(o + 16), nz = f32(o + 20);
      const l = Math.hypot(nx, ny, nz);
      if (!Number.isFinite(l)) nx = ny = nz = 0; else if (l > 1e-8) { nx /= l; ny /= l; nz /= l; }
      N.push(nx, ny, nz);
      UV.push(f32(o + 24), f32(o + 28));
    }
    // the draw indices, cut into triangles: a strip into every run of three (no winding swap, -1 ends
    // a strip), a quad into (0 1 2) and (0 2 3)
    const idx = [];
    if (table > 0 && table + tableSize * 4 <= u8.length) for (let a = 0; a < tableSize; a++) idx.push(i32(table + 4 * a));
    const tri = [];
    if (primType === 0) for (let a = 0; a + 2 < idx.length; a += 3) tri.push(idx[a], idx[a + 1], idx[a + 2]);
    else if (primType === 1) {
      for (let a = 0; a + 2 < idx.length; a++) {
        if (idx[a] === -1 || idx[a + 1] === -1 || idx[a + 2] === -1) continue;
        tri.push(idx[a], idx[a + 1], idx[a + 2]);
      }
    } else if (primType === 2 && idx.length % 4 === 0) {
      for (let a = 0; a < idx.length; a += 4) tri.push(idx[a], idx[a + 1], idx[a + 2], idx[a], idx[a + 2], idx[a + 3]);
    }
    // tangents: the texture's u direction summed over the triangles at a vertex, then made square to
    // the normal
    const S = new Float32Array(nv * 3);
    for (let a = 0; a + 2 < tri.length; a += 3) {
      const i0 = tri[a], i1 = tri[a + 1], i2 = tri[a + 2];
      if (i0 < 0 || i1 < 0 || i2 < 0 || i0 >= nv || i1 >= nv || i2 >= nv) continue;
      I.push(base + i0, base + i1, base + i2);
      const p = (i, c) => P[(base + i) * 3 + c], t = (i, c) => UV[(base + i) * 2 + c];
      const e1 = [p(i1, 0) - p(i0, 0), p(i1, 1) - p(i0, 1), p(i1, 2) - p(i0, 2)];
      const e2 = [p(i2, 0) - p(i0, 0), p(i2, 1) - p(i0, 1), p(i2, 2) - p(i0, 2)];
      const du1 = t(i1, 0) - t(i0, 0), dv1 = t(i1, 1) - t(i0, 1), du2 = t(i2, 0) - t(i0, 0), dv2 = t(i2, 1) - t(i0, 1);
      const div = du1 * dv2 - du2 * dv1;
      if (div === 0) continue;
      const r = 1 / div;
      for (const i of [i0, i1, i2]) for (let c = 0; c < 3; c++) S[i * 3 + c] += (e1[c] * dv2 - e2[c] * dv1) * r;
    }
    for (let a = 0; a < nv; a++) {
      const n = [N[(base + a) * 3], N[(base + a) * 3 + 1], N[(base + a) * 3 + 2]];
      const s = [S[a * 3], S[a * 3 + 1], S[a * 3 + 2]], d = n[0] * s[0] + n[1] * s[1] + n[2] * s[2];
      for (let c = 0; c < 3; c++) s[c] -= n[c] * d;
      const l = Math.hypot(s[0], s[1], s[2]);
      // a vertex without one gets none: the game's shader then takes the model's x
      if (l > 1e-8 && Number.isFinite(l)) T.push(s[0] / l, s[1] / l, s[2] / l); else T.push(0, 0, 0);
    }
    for (let c = 0; c < numChildren; c++) {
      const at = children + 4 * c;
      if (children > 0 && at + 4 <= u8.length) piece(i32(at), ox, oy, oz, depth + 1);
    }
  }
  piece(i32(36), 0, 0, 0, 0);

  return {
    tex1: str(i32(44)), tex2: str(i32(48)),
    position: new Float32Array(P), normal: new Float32Array(N), uv: new Float32Array(UV), tangent: new Float32Array(T),
    index: new Uint32Array(I), min, max,
  };
}
