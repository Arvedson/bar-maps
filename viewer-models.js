// The map's features (trees, rocks, crystals, geo cracks) drawn as Beyond All Reason draws them, for
// the 3D viewer: the game's own models (.s3o) and textures, which tools/features.js copies to models/
// and lists per map in maps/<id>/features.json. They are placed the way the engine places a map's
// features (FeatureHandler, CSolidObject::UpdateDirVectors) and lit by a port of the game's model
// shader in its forward pass (modelmaterials_gl4/templates/cus_gl4.frag.glsl and .vert.glsl), with
// the options luarules/gadgets/cus_gl4.lua gives each kind:
//   tree     treetypeN and other trees: fixed material (emissive 0.2, roughness 0.8, metalness 0.1),
//            alpha cutout from tex2 (also in the shadows), a size and tint per tree, wind
//   pbr      rocks30, crystals and other "cuspbr" features: emissive, metalness and roughness from tex2
//   feature  anything else: the fixed material of trees, without the tree extras
// A geo crack is no model but a ground decal, lit as the engine's GroundDecalsFragProg lights one.
//
//   const f = await loadFeatures(options) // null when the map has no features.json
//   group (an Object3D), place() after the heights change, tick(seconds), setShadows(on),
//   setEnvironment(cube texture): what the models reflect, the engine's environment cube,
//   drawn: the kinds ('trees', 'rocks', 'crystals') these models draw. A kind with a model the site
//   does not share ("model": null in features.json, see tools/stage.js) or that failed to load is
//   left out whole, for the viewer's stand-ins to draw.
import * as THREE from 'three';
import { parseDDS, flipDXT, decodeDXT, parseTGA } from './dxt.js';
import { parseS3O } from './s3o.js';

const LUMA_GLSL = 'const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);';

// cus_gl4.vert.glsl: DoWindVertexMove, with its hash31 and GetWind
const WIND_GLSL = /* glsl */`
vec3 hash31(float p) {
  const vec3 HASHSCALE3 = vec3(0.1031, 0.1030, 0.0973);
  vec3 p3 = fract(vec3(p) * HASHSCALE3);
  p3 += dot(p3, p3.yzx + 19.19);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}
vec2 getWind(float period) { return sin(vec2(0.0, 1.56) + period * 5.0) * 10.0; }
void windMove(inout vec3 p, float id, float simFrame) {
  vec2 wind = mix(getWind(floor(simFrame * 0.001333)), getWind(floor(simFrame * 0.001333) + 1.0), smoothstep(0.0, 1.0, fract(simFrame * 0.001333)));
  vec3 m = clamp(fract(16.0 * hash31(id)), 0.4, 1.0);
  float absWind = abs(wind.x) + abs(wind.y), simTime = 0.02 * simFrame;
  vec4 c = vec4(simTime * m.x + p.x, simTime * m.z / 3.0 + m.x, simTime + p.z, 0.0);
  vec4 tri = abs(fract(c + 0.5) * 2.0 - 1.0);
  c = tri * tri * (3.0 - 2.0 * tri);
  float limit = clamp((p.x * p.z * p.y) / 3000.0, 0.0, 0.2);
  float diff = c.x * limit, diff2 = c.y * clamp(p.y / 30.0, 0.05, 0.2);
  p += c.z * limit * clamp(absWind, 1.2, 1.7);
  p.xz += diff + diff2 * wind;
}
`;

const MODEL_VS = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
attribute vec3 aTangent;
attribute float aId;
uniform float uSimFrame;
varying vec3 vWorld, vN, vT;
varying vec2 vUv;
varying float vId;
${WIND_GLSL}
void main() {
  vec3 p = position;
  #ifdef TREE
    p *= fract(aId * 0.01) * 0.2 + 0.9; // TREE_RANDOMIZATION: 0.9 to 1.1 times the model
    windMove(p, aId, uSimFrame);
  #endif
  mat4 world = modelMatrix;
  #ifdef USE_INSTANCING
    world = modelMatrix * instanceMatrix;
  #endif
  vec4 worldPosition = world * vec4(p, 1.0);
  vec3 n = dot(normal, normal) < 1e-8 ? vec3(0.0, 1.0, 0.0) : normal;
  vec3 t = dot(aTangent, aTangent) < 0.1 ? vec3(1.0, 0.0, 0.0) : aTangent; // the game's fallback
  vN = normalize(mat3(world) * n);
  vT = normalize(mat3(world) * t);
  vec3 transformedNormal = mat3(viewMatrix) * vN;
  #include <shadowmap_vertex>
  vWorld = worldPosition.xyz;
  vUv = uv;
  vId = aId;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}`;

const modelFS = (FOG_GLSL, SKY_GLSL) => /* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FOG_GLSL}
${SKY_GLSL}
${LUMA_GLSL}
uniform sampler2D uTex1, uTex2, uNormal, uBrdf;
uniform samplerCube uEnv;
uniform float uHasNormal, uHasEnv, uShadowDensity, uCast;
uniform vec3 uSunDir, uAmb, uDif, uSpec;
varying vec3 vWorld, vN, vT;
varying vec2 vUv;
varying float vId;
const float EPS = 1e-4;
// CustomTM, the game's tone map (pbrParams 4.85, 0.85, 3.5, 0.85, 1.0; gamma 1)
vec3 customTM(vec3 x) { return (x * (4.85 * x + 0.85)) / (x * (3.5 * x + 0.85) + 1.0); }
// SampleReflectionMap: the environment, a little brighter where it is bright ("HDR for poors")
vec3 envAt(vec3 d, float bias) {
  vec3 c = uHasEnv > 0.5 ? textureCube(uEnv, d, bias).rgb : skyAt(d);
  return c * (1.0 + 0.4 * smoothstep(0.55, 1.0, dot(LUMA, c)));
}
void main() {
  vec3 worldNormal = normalize(vN), worldTangent = normalize(vT);
  vec3 worldBitangent = normalize(cross(worldNormal, worldTangent));
  mat3 TBN = mat3(worldTangent, worldBitangent, worldNormal);
  vec3 tbnNormal = uHasNormal > 0.5 ? normalize(texture2D(uNormal, vUv).xyz * 2.0 - 1.0) : vec3(0.0, 0.0, 1.0);
  vec4 c1 = texture2D(uTex1, vUv, -0.5), c2 = texture2D(uTex2, vUv, -0.5); // textureLODBias -0.5
  #ifdef TREE
    if (c2.a < 0.5) discard; // HASALPHASHADOWS
    float saturation = clamp(dot(abs(c1.rgb - c1.gbr), vec3(1.0)), 0.0, 1.0);
    c1.rgb *= fract(vId * vec3(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0; // TREE_RANDOMIZATION
  #endif
  vec3 albedo = c1.rgb * (1.0 - c1.a); // mixed toward the team colour, black for a map's features
  vec3 N = normalize(TBN * tbnNormal);
  #ifdef PBR_OVERRIDE
    float emissive = 0.2, metalness = 0.1, roughness = 0.8;
  #else
    float emissive = clamp(c2.r, 0.0, 1.0), metalness = clamp(c2.g, 0.0, 1.0), roughness = c2.b;
  #endif
  roughness = clamp(roughness, 0.04, 1.0);
  float r2 = roughness * roughness, r4 = r2 * r2;
  vec3 L = normalize(uSunDir), V = normalize(cameraPosition - vWorld), H = normalize(L + V);
  vec3 Rv = -reflect(V, N);
  float NdotLu = dot(N, L), NdotL = clamp(NdotLu, 0.0, 1.0), NdotH = clamp(dot(H, N), 0.0, 1.0);
  float NdotV = clamp(dot(N, V), EPS, 1.0), VdotH = clamp(dot(V, H), 0.0, 1.0);
  // the shadow map where shadows are on, and always the shading of faces turned from the sun
  float gShadow = uCast > 0.5 ? getShadowMask() : 1.0;
  float shadowMult = mix(1.0, min(smoothstep(0.0, 0.35, NdotLu), gShadow), uShadowDensity);
  vec3 F0 = mix(vec3(0.04), albedo, metalness);
  vec3 F90 = vec3(clamp(max(F0.r, max(F0.g, F0.b)) * 50.0, 0.0, 1.0));
  vec2 envBRDF = texture2D(uBrdf, vec2(NdotV, roughness)).rg;
  vec3 energyCompensation = clamp(1.0 + F0 * (1.0 / max(envBRDF.x, EPS) - 1.0), vec3(1.0), vec3(2.0));
  vec3 dirContrib = vec3(0.0);
  if (NdotL > EPS || NdotV > EPS) {
    vec3 F = F0 + (F90 - F0) * pow(clamp(1.0 - VdotH, 0.0, 1.0), 5.0);
    float ggxv = NdotL * (NdotV * (1.0 - r2) + r2), ggxl = NdotV * (NdotL * (1.0 - r2) + r2), ggx = ggxv + ggxl;
    float Vis = ggx > 0.0 ? 0.5 / ggx : 0.0;
    float f = (NdotH * r4 - NdotH) * NdotH + 1.0, D = r4 / (f * f);
    vec3 maxSun = dot(uDif, LUMA) >= dot(uSpec, LUMA) ? uDif : uSpec; // the brighter of the two
    vec3 spec = F * Vis * D * maxSun * NdotL * shadowMult * energyCompensation;
    vec3 kD = (1.0 - F) * (1.0 - metalness);
    dirContrib = maxSun * kD * albedo * NdotL * shadowMult + spec;
  }
  Rv = mix(Rv, N, r4);
  vec3 Fa = F0 + (max(F90 - vec3(roughness), F0) - F0) * pow(1.0 - VdotH, 5.0);
  vec3 kDa = (1.0 - Fa) * (1.0 - metalness);
  vec3 diffuse = 0.77 * uAmb * albedo; // the ambient light, its environment part (23%) off in the game
  // the reflection: blurred with roughness as on the game's 1024 cube, faded out as the surface gets rough
  vec3 reflection = envAt(Rv, 6.0 * roughness) * (1.0 - roughness);
  vec3 specular = reflection * (F0 * envBRDF.x + F90 * envBRDF.y) * energyCompensation;
  vec3 col = kDa * diffuse + specular + dirContrib + emissive * albedo;
  col = customTM(col);
  col = mix(uFogColor, col, fogFactor(vWorld));
  col *= 1.3; // the feature bins' brightnessFactor
  gl_FragColor = vec4(col, c2.a); // the forward pass blends by tex2's alpha
}`;

// GroundDecalsFragProg.glsl: a building decal's colour lit by the ground's sun and ambient
const DECAL_VS = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vec3 transformedNormal = mat3(viewMatrix) * vN;
  #include <shadowmap_vertex>
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}`;
const DECAL_FS = /* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D uTex;
uniform vec3 uSunDir, uGAmb, uGDif;
uniform float uGShadow, uCast;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv);
  vec3 N = normalize(vN);
  float NdotL = max(dot(uSunDir, N), 0.0);
  float sh = uCast > 0.5 ? mix(1.0, min(getShadowMask(), smoothstep(0.0, 0.35, dot(uSunDir, N))), uGShadow) : 1.0;
  gl_FragColor = vec4(c.rgb * (NdotL * uGDif * sh + uGAmb), c.a);
}`;

// the feature IDs the game hands out are shuffled; these stand in for them (the tint and size of a
// tree come from its ID)
const featureID = (n) => (Math.imul(n + 1, 2654435761) >>> 0) % 32000;

// v: { renderer, root, base, U, toX, toZ, yOf, groundY(x, z), groundNormal(x, z), sunDir, light,
//      shared(uniforms), FOG_GLSL, SKY_GLSL, mobile }
export async function loadFeatures(v) {
  if (typeof DecompressionStream === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  const res = await fetch(v.base + 'features.json').catch(() => null);
  if (!res || !res.ok) return null;
  const spec = await res.json();
  if (!Array.isArray(spec.types) || !Array.isArray(spec.items)) return null;

  const renderer = v.renderer, s3tc = renderer.extensions.has('WEBGL_compressed_texture_s3tc');
  const maxAniso = renderer.capabilities.getMaxAnisotropy(), maxDecoded = v.mobile ? 512 : 2048;
  const MODELS = v.root + 'models/';
  // who made each set of models and under what licence (models/licenses.json), for the page's credits
  const licences = fetch(MODELS + 'licenses.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const bytes = async (file) => {
    const r = await fetch(MODELS + file);
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    const body = file.endsWith('.gz') ? r.body.pipeThrough(new DecompressionStream('gzip')) : r.body;
    return new Uint8Array(await new Response(body).arrayBuffer());
  };

  // ------------------------------------------------------------------ textures, the engine's way up
  const DXT = { DXT1: THREE.RGBA_S3TC_DXT1_Format, DXT3: THREE.RGBA_S3TC_DXT3_Format, DXT5: THREE.RGBA_S3TC_DXT5_Format };
  const finish = (t, mips) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.anisotropy = maxAniso;
    t.needsUpdate = true;
    return t;
  };
  async function loadTexture(file) {
    const u8 = await bytes(file), name = file.replace(/\.gz$/, '').toLowerCase();
    if (name.endsWith('.dds')) {
      const d = parseDDS(u8);
      if (s3tc) {
        const full = d.levels[d.levels.length - 1].width === 1 && d.levels[d.levels.length - 1].height === 1;
        const levels = full ? d.levels : d.levels.slice(0, 1);
        const mipmaps = levels.map((l) => ({ data: flipDXT(l, d.format), width: l.width, height: l.height }));
        return finish(new THREE.CompressedTexture(mipmaps, d.width, d.height, DXT[d.format]), full);
      }
      const l = d.levels.find((x) => Math.max(x.width, x.height) <= maxDecoded) || d.levels[d.levels.length - 1];
      const t = new THREE.DataTexture(decodeDXT(l, d.format), l.width, l.height, THREE.RGBAFormat);
      t.generateMipmaps = true;
      return finish(t, true);
    }
    if (name.endsWith('.tga')) {
      const img = parseTGA(u8), t = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat);
      t.generateMipmaps = true;
      return finish(t, true);
    }
    const bmp = await createImageBitmap(new Blob([u8]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new THREE.Texture(bmp);
    t.flipY = false; // the top row first, as the engine loads a PNG
    t.generateMipmaps = true;
    return finish(t, true);
  }
  const texCache = new Map();
  const texture = (file) => {
    if (!file) return Promise.resolve(null);
    if (!texCache.has(file)) texCache.set(file, loadTexture(file).catch((e) => { console.warn('feature texture', file, e); return null; }));
    return texCache.get(file);
  };
  const solid = (r, g, b, a) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
  const white = solid(255, 255, 255, 255), flat = solid(128, 128, 255, 255);

  const brdf = await texture('brdf.png');
  if (brdf) { brdf.generateMipmaps = false; brdf.minFilter = THREE.LinearFilter; brdf.wrapS = brdf.wrapT = THREE.ClampToEdgeWrapping; }

  // ------------------------------------------------------------------ models
  const geoCache = new Map();
  const loadModel = (file) => {
    if (!geoCache.has(file)) {
      geoCache.set(file, bytes(file).then((u8) => {
        const m = parseS3O(u8), g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
        g.setAttribute('aTangent', new THREE.BufferAttribute(m.tangent, 3));
        g.setIndex(new THREE.BufferAttribute(m.index, 1));
        return g;
      }).catch((e) => { console.warn('feature model', file, e); return null; }));
    }
    return geoCache.get(file);
  };

  // ------------------------------------------------------------------ materials
  const L = v.light, v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const lightU = {
    uSunDir: { value: v.sunDir.clone() }, uAmb: { value: v3(L.unitAmbient) }, uDif: { value: v3(L.unitDiffuse) },
    uSpec: { value: v3(L.unitSpecular || L.unitDiffuse) }, uShadowDensity: { value: L.unitShadowDensity }, uCast: { value: 1 },
    uEnv: { value: null }, uHasEnv: { value: 0 }, uBrdf: { value: brdf || white }, uSimFrame: { value: 0 },
  };
  const FS = modelFS(v.FOG_GLSL, v.SKY_GLSL);
  function modelMaterial(kind, tex1, tex2, normal) {
    const defines = kind === 'tree' ? { TREE: 1, PBR_OVERRIDE: 1 } : kind === 'pbr' ? {} : { PBR_OVERRIDE: 1 };
    return new THREE.ShaderMaterial({
      lights: true, defines,
      uniforms: Object.assign(v.shared(THREE.UniformsUtils.merge([THREE.UniformsLib.lights])), lightU, {
        uTex1: { value: tex1 || white }, uTex2: { value: tex2 || white }, uNormal: { value: normal || flat }, uHasNormal: { value: normal ? 1 : 0 },
      }),
      vertexShader: MODEL_VS, fragmentShader: FS,
      side: THREE.FrontSide, // the game culls back faces
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  }
  // a tree's shadow: the same size and the same cutout
  function treeDepthMaterial(tex2) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex2, alphaTest: 0.5 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSimFrame = lightU.uSimFrame;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float aId;\nuniform float uSimFrame;\n${WIND_GLSL}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed *= fract(aId * 0.01) * 0.2 + 0.9;\nwindMove(transformed, aId, uSimFrame);');
    };
    m.customProgramCacheKey = () => 'bar-tree-depth';
    return m;
  }

  // ------------------------------------------------------------------ the features, by model and look
  const groups = new Map(), decals = [];
  spec.items.forEach((it, n) => {
    const t = spec.types[it[0]];
    if (!t) return;
    const item = { x: it[1], z: it[2], heading: it[4] | 0, id: featureID(n) };
    if ('decal' in t) { if (t.decal) decals.push({ t, ...item }); return; }
    const key = [t.model, t.material, t.tex1, t.tex2, t.normal].join('|');
    if (!groups.has(key)) groups.set(key, { t, items: [] });
    groups.get(key).items.push(item);
  });

  const kindOf = (t) => (t.material === 'tree' || /^treetype/i.test(t.name) ? 'trees' : /crystal/i.test(t.name) ? 'crystals' : 'rocks');
  const group = new THREE.Group();
  const meshes = [], missing = new Set();
  await Promise.all([...groups.values()].map(async (g) => {
    if (!g.t.model) { missing.add(kindOf(g.t)); return; }
    const [geo, tex1, tex2, normal] = await Promise.all([loadModel(g.t.model), texture(g.t.tex1), texture(g.t.tex2), texture(g.t.normal)]);
    if (!geo || !tex1) { missing.add(kindOf(g.t)); return; }
    const own = new THREE.BufferGeometry(); // the model's buffers, shared; the IDs its own
    for (const name of ['position', 'normal', 'uv', 'aTangent']) own.setAttribute(name, geo.getAttribute(name));
    own.setIndex(geo.getIndex());
    own.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(g.items.map((it) => it.id)), 1));
    const mesh = new THREE.InstancedMesh(own, modelMaterial(g.t.material, tex1, tex2, normal), g.items.length);
    mesh.castShadow = mesh.receiveShadow = true;
    if (g.t.material === 'tree' && tex2) mesh.customDepthMaterial = treeDepthMaterial(tex2);
    mesh.name = g.t.name;
    group.add(mesh);
    meshes.push({ mesh, g, kind: kindOf(g.t) });
  }));
  // a kind is drawn by the game's models whole or not at all, so the two never mix
  for (let i = meshes.length - 1; i >= 0; i--) if (missing.has(meshes[i].kind)) { group.remove(meshes[i].mesh); meshes.splice(i, 1); }

  // a geo crack: the decal's square of ground, 8 elmos a step, following the heights
  const decalU = { uSunDir: lightU.uSunDir, uGAmb: { value: v3(L.groundAmbient) }, uGDif: { value: v3(L.groundDiffuse) }, uGShadow: { value: L.groundShadowDensity }, uCast: lightU.uCast };
  const decalMeshes = [];
  for (const d of decals) {
    const tex = await texture(d.t.decal);
    if (!tex) continue;
    const half = d.t.half || 32, steps = Math.max(1, Math.round(2 * half / 8)), n = steps + 1;
    const cx = Math.floor(d.x / 8) * 8, cz = Math.floor(d.z / 8) * 8;
    const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { uv[(j * n + i) * 2] = i / steps; uv[(j * n + i) * 2 + 1] = j / steps; }
    for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
      const a = j * n + i, b = a + 1, c = a + n, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      lights: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights]), decalU, { uTex: { value: tex } }),
      vertexShader: DECAL_VS, fragmentShader: DECAL_FS,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.name = d.t.name;
    group.add(mesh);
    decalMeshes.push({ mesh, x0: cx - half, z0: cz - half, steps, n, step: 2 * half / steps });
  }

  // ------------------------------------------------------------------ where each one stands
  const m4 = new THREE.Matrix4(), TAU = Math.PI * 2;
  const turn = (q, p) => { // a unit quaternion (x, y, z, w) applied to p
    const [x, y, z, w] = q, [px, py, pz] = p;
    const tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px);
    return [px + w * tx + (y * tz - z * ty), py + w * ty + (z * tx - x * tz), pz + w * tz + (x * ty - y * tx)];
  };
  // the engine's matrix: columns -right, up, front, the position; a tilted feature turned from
  // straight up to the ground's smoothed normal (CSolidObject::UpdateDirVectors)
  function matrixFor(it, upright) {
    const a = it.heading * TAU / 65536;
    let front = [Math.sin(a), 0, Math.cos(a)], right = [-Math.cos(a), 0, Math.sin(a)], up = [0, 1, 0];
    if (!upright) {
      const n = v.groundNormal(it.x, it.z);
      const q = [n[2], 0, -n[0], 1 + n[1]], l = Math.hypot(...q);
      for (let i = 0; i < 4; i++) q[i] /= l;
      front = turn(q, front); right = turn(q, right); up = n;
    }
    const s = v.U;
    return m4.set(
      -right[0] * s, up[0] * s, front[0] * s, v.toX(it.x),
      -right[1] * s, up[1] * s, front[1] * s, v.yOf(v.groundY(it.x, it.z)),
      -right[2] * s, up[2] * s, front[2] * s, v.toZ(it.z),
      0, 0, 0, 1);
  }
  function place() {
    for (const { mesh, g } of meshes) {
      g.items.forEach((it, i) => mesh.setMatrixAt(i, matrixFor(it, g.t.upright)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    for (const d of decalMeshes) {
      const p = d.mesh.geometry.attributes.position;
      for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
        const x = d.x0 + i * d.step, z = d.z0 + j * d.step;
        p.setXYZ(j * d.n + i, v.toX(x), v.yOf(v.groundY(x, z)), v.toZ(z));
      }
      p.needsUpdate = true;
      d.mesh.geometry.computeVertexNormals();
      d.mesh.geometry.computeBoundingSphere();
    }
  }
  place();
  const lic = await licences, sets = (lic && lic.sets) || [];
  const setOf = (file) => sets.find((s) => s.prefixes.some((p) => file.startsWith(p)));
  const credits = [...new Set(meshes.map((m) => setOf(m.g.t.model)).filter(Boolean))]
    .map((s) => ({ what: s.what, author: s.author, license: s.publish ? s.license : '', url: s.publish ? s.licenseUrl : '' }));

  return {
    group,
    count: meshes.reduce((s, m) => s + m.g.items.length, 0) + decalMeshes.length,
    drawn: new Set(meshes.map((m) => m.kind)),
    credits, // [{ what, author, license, url }] of the sets drawn
    game: spec.game,
    place,
    tick(seconds) { lightU.uSimFrame.value = seconds * 30; }, // the game's frames, for the wind
    setShadows(on) { lightU.uCast.value = on ? 1 : 0; },
    setEnvironment(tex) { lightU.uEnv.value = tex; lightU.uHasEnv.value = tex ? 1 : 0; },
  };
}
