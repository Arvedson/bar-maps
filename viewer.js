// Map page: info panel plus a three.js view of the map drawn the way the game draws it. The ground
// uses the engine's own terrain formula (Recoil's SMF shader): the map's sun and ambient light, its
// normals with the detail normal map, the splat detail textures, the specular map, shadows and the
// darkening of the ground under water. The water is BAR's bump water: surface colour, sun glints
// and fresnel reflections of the sky, the sea running on past the edges when the map asks for it.
// Then the sky box and the engine's fog. Every value comes from the map's mapinfo.lua, and colours
// are written out as the engine writes them (no tone mapping), so what you see is what BAR draws.
// On desktops the ground ends up with the game's own GPU textures at the game's resolution (the SMT's
// DXT1 tiles, the DXT5 detail normal and specular maps) on the heightmap's own 8 elmo grid.
// The trees, rocks, crystals and geo cracks are the game's own models and textures, placed and lit
// as the game does it (viewer-models.js), where the export has them (features.json); before they
// have loaded, and on exports without them, simple stand-ins take their places.
// A map's earlier versions, where maps.json lists them, are exported to folders of their own and
// shown with ?version=<name>; the version buttons open the other version with the same camera.
// One elmo is 1/16 of a scene unit.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { loadFeatures } from './viewer-models.js';

const ROOT = document.body.dataset.root || './';
const ID = document.body.dataset.map;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the version shown: the current one, or one of the earlier ones maps.json lists under "versions"
// (each in a folder of its own, maps/<id>/<dir>/), asked for with ?version=<name>
const cat = await fetch(`${ROOT}maps.json`).then((r) => r.json());
const entry = cat.maps.find((m) => m.id === ID);
const status = cat.statuses[entry.status];
const older = entry.versions || [];
const shown = older.find((v) => v.version === new URLSearchParams(location.search).get('version')) || null;
const BASE = `${ROOT}maps/${ID}/${shown ? `${shown.dir.replace(/[^\w.-]/g, '')}/` : ''}`;
const [data, hbuf] = await Promise.all([
  fetch(BASE + 'data.json').then((r) => r.json()),
  fetch(BASE + 'heights.bin').then((r) => r.arrayBuffer()),
]);

// ---------------------------------------------------------------- info panel
$('badges').innerHTML = `<span class="badge ${entry.status}"><span class="dot ${entry.status}"></span>${esc(status.label)}</span>
  <span class="badge">${data.sizeX} x ${data.sizeZ}</span><span class="badge">${esc(entry.mode)}</span>
  <span class="badge">${esc(shown ? shown.version : entry.version)}</span>`;
// the download: the version shown; for a current version that is not released yet, the newest one that is
const dl = shown || (entry.download ? entry : older.find((v) => v.download));
const unreleased = !shown && !entry.download;
const metalTotal = data.mexes.reduce((s, m) => s + m.worth, 0);
const richest = Math.max(...data.mexes.map((m) => m.worth));
const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
$('info').innerHTML = `
  ${shown ? `<div class="version-note">This is <strong>${esc(shown.version)}</strong>${shown.date ? ` (${esc(shown.date)})` : ''}, an earlier version. <a href="./">See the latest, ${esc(entry.version)}</a></div>` : ''}
  <p>${esc(data.description)}</p>
  <div class="status-box ${entry.status}"><strong>${esc(status.label)}</strong>${esc(status.note)}${entry.submitted ? ` Submitted ${esc(entry.submitted)}.` : ''}</div>
  <dl class="stats">
    ${stat('Size', `${data.sizeX} x ${data.sizeZ}`)}${stat('Players', data.players)}
    ${stat('Wind', `${data.wind[0]}–${data.wind[1]}`)}${stat('Tidal', data.tidal)}
    ${stat('Metal spots', data.mexes.length)}${stat('Richest spot', richest.toFixed(1))}
    ${stat('Geo vents', data.features.geos.length)}${stat('Total metal', metalTotal.toFixed(1))}${(data.features.crystals || []).length ? stat('Energy crystals', (data.features.crystals || []).length) : ''}
  </dl>
  <div class="actions">
    ${dl && dl.download ? `<a class="btn primary" href="${esc(dl.download)}">Download${dl === entry ? '' : ` ${esc(dl.version)}`} .${esc(((dl.download.match(/\.(\w+)$/) || [])[1] || 'sdz').toLowerCase())} (${esc(dl.downloadSize)})</a>` : ''}
    ${entry.thread ? `<a class="btn" href="${esc(entry.thread)}" target="_blank" rel="noopener">Review thread on Discord</a>` : ''}
  </div>
  ${unreleased && dl ? `<p class="small">${esc(entry.version)} is not released yet: the download is ${esc(dl.version)}.</p>` : ''}
  ${(entry.changes || []).length ? `<details class="changes" open><summary>What's new in ${esc(entry.version)}</summary>
    <ul>${entry.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    ${older.length ? '<p class="small">To compare, switch the version at the top: the camera stays where it is.</p>' : ''}</details>` : ''}
  <p class="small">Author: ${esc(data.author)} · Metal values are per spot with a T1 extractor. Put the map file in BAR's data/maps folder to play it.<span id="credits"></span></p>`;

// ---------------------------------------------------------------- tabs
let view = '3d';
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  view = b.dataset.view;
  $('tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  const is3d = view === '3d';
  $('three').classList.toggle('on', is3d);
  $('img').classList.toggle('on', !is3d);
  $('controls').style.visibility = is3d ? '' : 'hidden';
  $('hint').style.visibility = is3d ? '' : 'hidden';
  $('legend').classList.toggle('on', view === 'passability.png');
  $('tip').style.display = 'none';
  if (!is3d) { $('imgEl').src = BASE + view; $('imgEl').alt = `${data.name}: ${b.textContent}`; }
});
// a version with no signature in the ground has no signature.jpg (Violet Massif took it out in 1.1):
// its page gets no Signature tab
const sigTab = $('tabs').querySelector('[data-view="signature.jpg"]');
if (sigTab) fetch(BASE + 'signature.jpg', { method: 'HEAD' }).then((r) => { if (!r.ok) sigTab.remove(); }, () => sigTab.remove());

// ---------------------------------------------------------------- the map's values
const U = 1 / 16;
const MX = data.elmosX, MZ = data.elmosZ;
const W = MX * U, H = MZ * U, D = Math.max(W, H);
const mobile = matchMedia('(max-width: 800px)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
// the heightmap at the game's own spacing; phones and tablets take every second point
const H0 = data.heights, raw = new Uint16Array(hbuf);
const thin = mobile && H0.spacing < 16 && (H0.w - 1) % 2 === 0 && (H0.h - 1) % 2 === 0 ? 2 : 1;
const gw = (H0.w - 1) / thin + 1, gh = (H0.h - 1) / thin + 1, spacing = H0.spacing * thin, hmin = H0.min, hmax = H0.max;
const heights = new Float32Array(gw * gh);
for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) heights[z * gw + x] = hmin + (raw[z * thin * H0.w + x * thin] / 65535) * (hmax - hmin);
let exag = 1; // the game's own heights; the slider stretches them
const yOf = (h) => h * U * exag;
const toX = (x) => x * U - W / 2, toZ = (z) => z * U - H / 2;

// pages exported before the full set of values get the engine's defaults
const LIGHT = { sunDir: data.sunDir, groundAmbient: data.groundAmbient, groundDiffuse: data.groundDiffuse,
  groundSpecular: [0.1, 0.1, 0.1], groundShadowDensity: 0.8, specularExponent: 100,
  unitAmbient: data.groundAmbient, unitDiffuse: data.groundDiffuse, unitShadowDensity: 0.8, ...data.light };
const ATMO = { fogStart: 0.1, fogEnd: 1, fogColor: data.fogColor || [0.7, 0.7, 0.8], skyColor: data.skyColor || [0.1, 0.15, 0.7], ...data.atmosphere };
const WATER = { absorb: [0, 0, 0], base: data.waterBase || [0, 0, 0], min: [0, 0, 0], surface: [0.75, 0.8, 0.85], surfaceAlpha: 0.55,
  diffuse: [1, 1, 1], specular: LIGHT.groundDiffuse, specularPower: 20, specularFactor: 1, ambientFactor: 1, diffuseFactor: 1,
  fresnelMin: 0.2, fresnelMax: 0.8, fresnelPower: 4, perlinStartFreq: 8, perlinLacunarity: 3, perlinAmplitude: 0.9,
  reflDistortion: 1, blurBase: 2, blurExponent: 1.5, plane: null, ...data.water };
const SPLATS = data.splats || {};
const TEXS = data.textures || {};
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const sunDir = v3(LIGHT.sunDir).normalize();
const hasWater = hmin < 0 && !WATER.voidWater;
const endless = hasWater && !!WATER.plane;

// ---------------------------------------------------------------- renderer, camera
const container = $('three');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace; // the shaders below write the engine's values as they are
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // the sun stands still: drawn again only when the heights change
container.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
container.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 1, D * 24);
camera.position.set(D * 0.12, D * 0.62, D * 0.78);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = D * 0.02; // down to the ground, as close as the game's camera goes
controls.maxDistance = D * 2.4;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.5;
// once someone takes the camera, its pivot rides on the ground (or the sea), as in the game
let followGround = false;
const takeCamera = () => { controls.autoRotate = false; $('cRotate').checked = false; followGround = true; };
controls.addEventListener('start', takeCamera);

// The wheel and the middle-button drag zoom here, not in OrbitControls: three r160 divides their step
// by (devicePixelRatio | 0), which is 0 when the page is zoomed out below 100%, so a single notch threw
// the camera all the way in or out. One notch (100 px of wheel, or of drag) keeps 88% of the distance
// to the pivot. Wheels that count lines or pages are turned into pixels, a trackpad's pinch (a wheel
// with ctrl) counts ten times, and no single event moves more than three notches. Pinching a touch
// screen stays with OrbitControls, which does it right.
const NOTCH = 0.88;
const _zoomOff = new THREE.Vector3();
function zoomBy(notches) { // more than 0 comes closer
  takeCamera();
  _zoomOff.copy(camera.position).sub(controls.target);
  const d = THREE.MathUtils.clamp(_zoomOff.length() * NOTCH ** notches, controls.minDistance, controls.maxDistance);
  camera.position.copy(controls.target).add(_zoomOff.setLength(d));
}
container.addEventListener('wheel', (e) => {
  if (!controls.enabled) return;
  e.preventDefault(); e.stopPropagation(); // OrbitControls listens on the canvas inside
  const mode = e.deltaMode; // read first, so Firefox keeps counting in lines
  const px = e.deltaY * (mode === 1 ? 33 : mode === 2 ? 800 : 1) * (e.ctrlKey ? 10 : 1);
  zoomBy(THREE.MathUtils.clamp(-px / 100, -3, 3));
}, { capture: true, passive: false });
let dragY = null;
container.addEventListener('pointerdown', (e) => {
  if (e.button !== 1 || !controls.enabled) return;
  e.preventDefault(); e.stopPropagation(); // no autoscroll, and OrbitControls stays out of it
  dragY = e.clientY;
  container.setPointerCapture(e.pointerId);
}, { capture: true });
container.addEventListener('pointermove', (e) => {
  if (dragY === null) return;
  zoomBy((dragY - e.clientY) / 100); // dragging up comes closer
  dragY = e.clientY;
});
const dragEnd = () => { dragY = null; };
container.addEventListener('pointerup', dragEnd);
container.addEventListener('pointercancel', dragEnd);

// the sun only casts the shadows: the shaders below light everything themselves
const sun = new THREE.DirectionalLight(0xffffff, 1);
scene.add(sun, sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 2048 : 4096, mobile ? 2048 : 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.3;
sun.position.copy(sunDir).multiplyScalar(D * 1.5);
Object.assign(sun.shadow.camera, { left: -D * 0.75, right: D * 0.75, top: D * 0.75, bottom: -D * 0.75, near: 1, far: D * 3.2 });
sun.shadow.camera.updateProjectionMatrix();

// ---------------------------------------------------------------- textures
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const texLoader = new THREE.TextureLoader();
function loadTex(file, repeat) {
  return new Promise((resolve) => {
    if (!file) { resolve(null); return; }
    texLoader.load(BASE + file, (t) => {
      t.flipY = false; // row 0 is the map's north edge, as in the engine
      t.anisotropy = maxAniso;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.needsUpdate = true;
      resolve(t);
    }, undefined, () => resolve(null));
  });
}
const blank = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
blank.needsUpdate = true;
// the game's own GPU textures (a gzipped DDS of DXT1/DXT5 levels), as the export writes them
const DXT = { DXT1: THREE.RGB_S3TC_DXT1_Format, DXT5: THREE.RGBA_S3TC_DXT5_Format };
async function loadDDS(file, onBytes) {
  const res = await fetch(BASE + file);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const counted = res.body.pipeThrough(new TransformStream({ transform(chunk, c) { onBytes(chunk.length); c.enqueue(chunk); } }));
  const buf = await new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const v = new DataView(buf), h = v.getUint32(12, true), w = v.getUint32(16, true), n = Math.max(1, v.getUint32(28, true));
  const fourcc = String.fromCharCode(...new Uint8Array(buf, 84, 4)), bs = fourcc === 'DXT1' ? 8 : 16;
  if (!DXT[fourcc]) throw new Error(`${file}: ${fourcc}`);
  const mipmaps = [];
  for (let m = 0, o = 128, lw = w, lh = h; m < n; m++, lw = Math.max(1, lw >> 1), lh = Math.max(1, lh >> 1)) {
    const size = Math.ceil(lw / 4) * Math.ceil(lh / 4) * bs;
    mipmaps.push({ data: new Uint8Array(buf, o, size), width: lw, height: lh });
    o += size;
  }
  const t = new THREE.CompressedTexture(mipmaps, w, h, DXT[fourcc]);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- shader pieces every material shares
const FOG_GLSL = /* glsl */`
uniform vec3 uFogColor;
uniform vec2 uFog;  // where the fog starts and ends (elmos): the camera's view range times fogstart, fogend
uniform float uU;
float fogFactor(vec3 worldPos) { return clamp((uFog.y - length(worldPos - cameraPosition) / uU) / (uFog.y - uFog.x), 0.0, 1.0); }
// the water's fog runs on the depth along the view instead (BumpWaterVS: gl_FogFragCoord is the eye-space z),
// so far off the middle of the screen the sea takes less fog than the ground
float fogFactorDepth(vec3 worldPos) { return clamp((uFog.y + (viewMatrix * vec4(worldPos, 1.0)).z / uU) / (uFog.y - uFog.x), 0.0, 1.0); }
`;
const SKY_GLSL = /* glsl */`
uniform samplerCube uSky;
uniform float uHasSky;
uniform vec4 uPlane;  // the water plane's colour below the horizon (w: on)
uniform vec3 uSkyColor, uHorizon;
vec3 skyAt(vec3 d) {
  vec3 col = uHasSky > 0.5 ? textureCube(uSky, d).rgb : mix(uHorizon, uSkyColor, smoothstep(0.0, 0.6, normalize(d).y));
  vec3 c = d / max(max(abs(d.x), abs(d.y)), abs(d.z)); // the engine draws the sky as a cube
  return mix(col, uPlane.rgb, smoothstep(0.0, 0.5, -c.y) * uPlane.w);
}
`;
const common = {
  uFogColor: { value: v3(ATMO.fogColor) }, uFog: { value: new THREE.Vector2(1e5, 2e5) }, uU: { value: U },
  uSky: { value: null }, uHasSky: { value: 0 }, uPlane: { value: new THREE.Vector4(0, 0, 0, 0) },
  uSkyColor: { value: v3(ATMO.skyColor) }, uHorizon: { value: v3(ATMO.fogColor) },
};
if (endless) common.uPlane.value.set(WATER.plane[0], WATER.plane[1], WATER.plane[2], 1);
const shared = (u) => Object.assign(u, common); // the same uniform objects in every material

// ---------------------------------------------------------------- terrain
const pos = new Float32Array(gw * gh * 3);
const sp = spacing * U;
for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) {
  const i = z * gw + x;
  pos[i * 3] = x * sp - W / 2; pos[i * 3 + 2] = z * sp - H / 2;
}
const idx = new Uint32Array((gw - 1) * (gh - 1) * 6);
let k = 0;
for (let z = 0; z < gh - 1; z++) for (let x = 0; x < gw - 1; x++) {
  const a = z * gw + x, b = a + 1, c = a + gw, d = c + 1;
  idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
}
const terrainGeo = new THREE.BufferGeometry();
terrainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
terrainGeo.setIndex(new THREE.BufferAttribute(idx, 1));

const terrainUniforms = shared(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
  uMapSize: { value: new THREE.Vector2(MX, MZ) }, uHalf: { value: new THREE.Vector2(W / 2, H / 2) }, uExag: { value: exag },
  uHasNormal: { value: 0 }, uHasHNormal: { value: 0 }, uHGrid: { value: new THREE.Vector2(MX / 8 + 1, MZ / 8 + 1) },
  uHasSpec: { value: 0 }, uHasSplat: { value: 0 }, uDiffuseAlpha: { value: SPLATS.diffuseAlpha ? 1 : 0 },
  // the game's detail normal map in use; the specular exponent in the specular map's own alpha
  uFull: { value: 0 }, uSpecA: { value: 0 },
  uSplatScales: { value: new THREE.Vector4(...(SPLATS.scales || [0.02, 0.02, 0.02, 0.02])) },
  uSplatMults: { value: new THREE.Vector4(...(SPLATS.mults || [1, 1, 1, 1])) },
  uSunDir: { value: sunDir.clone() }, uAmbient: { value: v3(LIGHT.groundAmbient) }, uDiffuseLight: { value: v3(LIGHT.groundDiffuse) },
  uSpecColor: { value: v3(LIGHT.groundSpecular) }, uSpecExp: { value: LIGHT.specularExponent }, uShadowDensity: { value: LIGHT.groundShadowDensity },
  uWater: { value: hasWater ? 1 : 0 }, uWaterBase: { value: v3(WATER.base) }, uWaterMin: { value: v3(WATER.min) }, uWaterAbsorb: { value: v3(WATER.absorb) },
}]));
for (const n of ['uDiffuse', 'uNormal', 'uHNormal', 'uSpecular', 'uSplat', 'uD1', 'uD2', 'uD3', 'uD4', 'uDetail']) terrainUniforms[n] = { value: blank };
const terrainMat = new THREE.ShaderMaterial({
  lights: true,
  uniforms: terrainUniforms,
  vertexShader: /* glsl */`
    #include <common>
    #include <shadowmap_pars_vertex>
    uniform vec2 uHalf;
    uniform float uU, uExag;
    varying vec3 vElmo;  // the engine's world position: elmos, true heights
    varying vec3 vWorld, vGeoNormal;
    void main() {
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vec3 transformedNormal = normalMatrix * normal;
      #include <shadowmap_vertex>
      vWorld = worldPosition.xyz;
      vGeoNormal = normal;
      vElmo = vec3((worldPosition.x + uHalf.x) / uU, worldPosition.y / (uU * uExag), (worldPosition.z + uHalf.y) / uU);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }`,
  fragmentShader: /* glsl */`
    #include <common>
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    ${FOG_GLSL}
    uniform sampler2D uDiffuse, uNormal, uHNormal, uSpecular, uSplat, uD1, uD2, uD3, uD4, uDetail;
    uniform float uHasNormal, uHasHNormal, uHasSpec, uHasSplat, uDiffuseAlpha, uExag, uFull, uSpecA;
    uniform vec4 uSplatScales, uSplatMults;
    uniform vec2 uMapSize, uHGrid;
    uniform vec3 uSunDir, uAmbient, uDiffuseLight, uSpecColor;
    uniform float uSpecExp, uShadowDensity, uWater;
    uniform vec3 uWaterBase, uWaterMin, uWaterAbsorb;
    varying vec3 vElmo, vWorld, vGeoNormal;
    const float SMF_INTENSITY_MULT = 210.0 / 255.0;
    // a splat detail texture: R, G the normal's x and y (z follows), B the brightness
    vec4 dnts(sampler2D t, vec2 c) {
      vec3 v = texture2D(t, c).rgb;
      vec2 xy = v.rg * 2.0 - 1.0;
      return vec4(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))), v.b * 2.0 - 1.0);
    }
    void main() {
      vec2 uv = vElmo.xz / uMapSize;
      vec4 nt = texture2D(uNormal, uv);
      // the heightmap's own normal (its 8 elmo vertices, read bilinearly)
      vec3 nb = normalize(vGeoNormal);
      if (uHasHNormal > 0.5) {
        vec2 xz = texture2D(uHNormal, (vElmo.xz / 8.0 + 0.5) / uHGrid).rg * 2.0 - 1.0;
        nb = normalize(vec3(xz.x * uExag, sqrt(max(0.0, 1.0 - dot(xz, xz))), xz.y * uExag));
      }
      // blended with the detail normal map (SMF_BLEND_NORMALS): the game's own map in tangent space,
      // its alpha how much of it replaces the heightmap's normal, turned with the engine's frame; or
      // the export's bake of the same at 4096 texels
      vec3 n = nb;
      if (uFull > 0.5) {
        vec4 dt = texture2D(uDetail, uv);
        vec3 tB = normalize(cross(nb, vec3(-1.0, 0.0, 0.0)));
        vec3 sB = cross(nb, tB);
        n = normalize(mix(nb, mat3(sB, tB, nb) * (dt.rgb * 2.0 - 1.0), dt.a));
      } else if (uHasNormal > 0.5) {
        vec2 xz = nt.rg * 2.0 - 1.0;
        n = normalize(vec3(xz.x * uExag, sqrt(max(0.0, 1.0 - dot(xz, xz))), xz.y * uExag));
      }
      // the splat detail normals (SMF_DETAIL_NORMAL_TEXTURE_SPLATTING), turned with the heightmap
      // normal's frame; where the splats add up to 1 they replace the detail normal map's work
      float detailCol = 0.0;
      if (uHasSplat > 0.5) {
        vec4 cof = texture2D(uSplat, uv) * uSplatMults;
        float strength = min(1.0, dot(cof, vec4(1.0)));
        vec4 s = dnts(uD1, vElmo.xz * uSplatScales.x) * cof.r + dnts(uD2, vElmo.xz * uSplatScales.y) * cof.g
               + dnts(uD3, vElmo.xz * uSplatScales.z) * cof.b + dnts(uD4, vElmo.xz * uSplatScales.w) * cof.a;
        s.y = max(s.y, 0.01);
        if (uDiffuseAlpha > 0.5) detailCol = clamp(s.a, -1.0, 1.0);
        vec3 tT = normalize(cross(nb, vec3(-1.0, 0.0, 0.0)));
        vec3 sT = cross(nb, tT);
        n = normalize(mix(n, normalize(mat3(sT, tT, nb) * s.xyz), strength));
      }
      vec3 V = normalize(cameraPosition - vWorld);
      float cosD = clamp(dot(uSunDir, n), 0.0, 1.0);
      float cosS = clamp(dot(normalize(uSunDir + V), n), 0.001, 1.0);
      float shadowCoeff = mix(1.0, getShadowMask(), uShadowDensity);
      vec3 shade = (uAmbient + uDiffuseLight * (cosD * shadowCoeff)) * SMF_INTENSITY_MULT;
      // the ground under the water (SMF_WATER_ABSORPTION)
      float y = vElmo.y;
      if (uWater > 0.5 && y < 0.0) {
        float a = abs(y) / 10.0;
        float decay = 0.2 + a * 0.1;
        float wl = min(cosD * 2.0 + 0.4, 1.0);
        a = min(1.0, a + (y <= -10.0 ? 1.0 : 0.0));
        vec3 ws = max(uWaterMin, uWaterBase - uWaterAbsorb * min(1023.0, -y)) * (SMF_INTENSITY_MULT * wl);
        ws *= 1.0 - decay * (1.0 - shadowCoeff);
        shade = mix(shade, ws, a);
      }
      vec3 col = (texture2D(uDiffuse, uv).rgb + vec3(detailCol)) * shade;
      // the specular map: its colour, and its alpha times 16 the exponent (the bake keeps that in its blue)
      vec4 spec = vec4(uSpecColor, uSpecExp);
      if (uHasSpec > 0.5) {
        vec4 st = texture2D(uSpecular, uv);
        if (uSpecA > 0.5) spec = vec4(st.rgb, st.a * 16.0);
        else if (uHasNormal > 0.5) spec = vec4(st.rgb, nt.b * 16.0);
      }
      col += spec.rgb * pow(cosS, spec.a) * shadowCoeff;
      gl_FragColor = vec4(mix(uFogColor, col, fogFactor(vWorld)), 1.0);
    }`,
});
const terrain = new THREE.Mesh(terrainGeo, terrainMat);
terrain.castShadow = terrain.receiveShadow = true;
scene.add(terrain);

// the map's sides: the engine draws its border walls with the ground texture at 110/255
const edge = [];
for (let x = 0; x < gw; x++) edge.push(x);
for (let z = 1; z < gh; z++) edge.push(z * gw + gw - 1);
for (let x = gw - 2; x >= 0; x--) edge.push((gh - 1) * gw + x);
for (let z = gh - 2; z >= 0; z--) edge.push(z * gw);
const skirtPos = new Float32Array(edge.length * 2 * 3), skirtIdx = [];
for (let e = 0; e < edge.length - 1; e++) { const a = e * 2; skirtIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
const skirtGeo = new THREE.BufferGeometry();
skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirtPos, 3));
skirtGeo.setIndex(skirtIdx);
const skirtMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: shared({ uDiffuse: terrainUniforms.uDiffuse, uHalf: terrainUniforms.uHalf, uMapSize: terrainUniforms.uMapSize }),
  vertexShader: /* glsl */`
    uniform vec2 uHalf, uMapSize;
    uniform float uU;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vUv = clamp(vec2((w.x + uHalf.x) / uU, (w.z + uHalf.y) / uU) / uMapSize, 0.001, 0.999);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    ${FOG_GLSL}
    uniform sampler2D uDiffuse;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() { gl_FragColor = vec4(mix(uFogColor, texture2D(uDiffuse, vUv).rgb * (110.0 / 255.0), fogFactor(vWorld)), 1.0); }`,
});
const skirt = new THREE.Mesh(skirtGeo, skirtMat);
skirt.frustumCulled = false;
scene.add(skirt);

// ---------------------------------------------------------------- the sky
const sky = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthTest: false, depthWrite: false,
  uniforms: shared({}),
  vertexShader: /* glsl */`varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`${SKY_GLSL} varying vec3 vDir; void main() { gl_FragColor = vec4(skyAt(vDir), 1.0); }`,
}));
sky.renderOrder = -1000; sky.frustumCulled = false;
scene.add(sky);
// the faces in the DDS's order, uploaded as they are: the engine's cube map, +x east, +y up, +z south
const skyLoaded = !TEXS.sky ? Promise.resolve() : new Promise((resolve) => {
  new THREE.CubeTextureLoader().load(TEXS.sky.map((f) => BASE + f), (t) => {
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.needsUpdate = true;
    common.uSky.value = t; common.uHasSky.value = 1;
    resolve();
  }, undefined, () => resolve());
});

// ---------------------------------------------------------------- water (BAR's bump water)
// the wave normals. The engine's own (bitmaps/waterbump_4tiles.dds) look like crumpled foil: rounded
// cells about a tenth of the tile across, creased where they meet, finer crumples inside, a slope
// RMS of 0.19. Made here as cellular noise in three octaves with curved creases; whole cells and
// whole waves across the tile, so it repeats without seams.
function waveTexture(N) {
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const layers = [[10, 1], [23, 0.35], [53, 0.15]].map(([C, amp]) => {
    const pts = new Float32Array(C * C * 2);
    for (let i = 0; i < pts.length; i++) pts[i] = rand();
    return [C, pts, amp];
  });
  const warps = [];
  for (let i = 0; i < 12; i++) {
    let kx = 0, kz = 0;
    while (!kx && !kz) { kx = Math.round((rand() * 2 - 1) * 6); kz = Math.round((rand() * 2 - 1) * 6); }
    warps.push([kx, kz, rand() * Math.PI * 2, rand() * Math.PI * 2, 1 / Math.hypot(kx, kz)]);
  }
  const hgt = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let wx = 0, wz = 0;
    for (const [kx, kz, p1, p2, a] of warps) { const t = 2 * Math.PI * (kx * x + kz * y) / N; wx += a * Math.sin(t + p1); wz += a * Math.sin(t + p2); }
    let v = 0;
    for (const [C, pts, amp] of layers) {
      const fx = x / N * C + wx * 0.35, fz = y / N * C + wz * 0.35, cx = Math.floor(fx), cz = Math.floor(fz);
      let f1 = 9, f2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gz = cz + j, k = (((gz % C) + C) % C) * C + ((gx % C) + C) % C;
        const dx = gx + pts[k * 2] - fx, dz = gz + pts[k * 2 + 1] - fz, d = dx * dx + dz * dz;
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      v += amp * Math.sqrt(Math.sqrt(f2) - Math.sqrt(f1)) / C; // a dome in each cell, a crease where cells meet
    }
    hgt[y * N + x] = v;
  }
  const gx = new Float32Array(N * N), gz = new Float32Array(N * N);
  let rms = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    gx[i] = (hgt[y * N + (x + 1) % N] - hgt[y * N + (x + N - 1) % N]) * N / 2;
    gz[i] = (hgt[((y + 1) % N) * N + x] - hgt[((y + N - 1) % N) * N + x]) * N / 2;
    rms += gx[i] * gx[i] + gz[i] * gz[i];
  }
  const scale = 0.19 / Math.sqrt(rms / (N * N)), px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const nx = -gx[i] * scale, nz = -gz[i] * scale, l = Math.hypot(nx, nz, 1);
    px[i * 4] = (nx / l * 0.5 + 0.5) * 255; px[i * 4 + 1] = (nz / l * 0.5 + 0.5) * 255; px[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = maxAniso; t.needsUpdate = true;
  return t;
}
const water = new THREE.Group();
let waterMat = null;
// the reflection: the scene drawn from the camera mirrored in the water (BumpWaterReflection = 2:
// ground, features and sky, into a 1024 texture), then blurred down the screen as the engine does
const reflRT = hasWater && !mobile ? new THREE.WebGLRenderTarget(1024, 1024) : null;
const reflMatrix = new THREE.Matrix4();
if (hasWater) {
  // how deep the water is, 0..8 elmos: the engine fades the surface in over the first few
  const shallowPx = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) shallowPx[i] = Math.round(Math.min(1, Math.max(0, -heights[i] / 8)) * 255);
  const shallowTex = new THREE.DataTexture(shallowPx, gw, gh, THREE.RedFormat);
  shallowTex.unpackAlignment = 1;
  shallowTex.magFilter = shallowTex.minFilter = THREE.LinearFilter;
  shallowTex.needsUpdate = true;
  // the wave texture's scale: the engine's TexGenPlane counts heightmap squares (8 elmos) in 64s
  const mx = MX / 8, mz = MZ / 8;
  const scaleX = MX > MZ ? (mz >> 6) / 16 * MX / MZ : (mx >> 6) / 16, scaleZ = MX > MZ ? (mz >> 6) / 16 : (mx >> 6) / 16 * MZ / MX;
  waterMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, lights: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: Object.assign(shared(THREE.UniformsUtils.merge([THREE.UniformsLib.lights])), {
      uRefl: { value: reflRT ? reflRT.texture : null }, uReflMatrix: { value: reflMatrix }, uHasRefl: { value: reflRT ? 1 : 0 },
      uReflParams: { value: new THREE.Vector4(WATER.reflDistortion, 0, WATER.blurExponent, 0) }, // distortion, blur base, exponent, 3 pixels
      uShadowDensity: { value: LIGHT.groundShadowDensity },
      uWave: { value: waveTexture(mobile ? 256 : 512) }, uShallow: { value: shallowTex }, uGrid: { value: new THREE.Vector3(gw, gh, spacing) },
      uMapSize: terrainUniforms.uMapSize, uHalf: terrainUniforms.uHalf, uTexScale: { value: new THREE.Vector2(scaleX / MX, scaleZ / MZ) },
      uFrame: { value: 0 }, uSunDir: { value: sunDir.clone() },
      uSurface: { value: v3(WATER.surface).multiplyScalar(0.4) }, uSurfaceAlpha: { value: WATER.surfaceAlpha },
      uDiffuseColor: { value: v3(WATER.diffuse) }, uSpecularColor: { value: v3(WATER.specular) },
      uSpecularPower: { value: WATER.specularPower }, uSpecularFactor: { value: WATER.specularFactor },
      uAmbientFactor: { value: WATER.ambientFactor }, uDiffuseFactor: { value: WATER.diffuseFactor * 15 },
      uFresnel: { value: new THREE.Vector3(WATER.fresnelMin, WATER.fresnelMax, WATER.fresnelPower) },
      uPerlin: { value: new THREE.Vector3(WATER.perlinStartFreq, WATER.perlinLacunarity, WATER.perlinAmplitude) },
    }),
    vertexShader: /* glsl */`
      #include <common>
      #include <shadowmap_pars_vertex>
      uniform vec2 uHalf;
      uniform float uU;
      varying vec3 vElmo, vWorld;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec3 transformedNormal = normalMatrix * normal;
        #include <shadowmap_vertex>
        vWorld = worldPosition.xyz;
        vElmo = vec3((worldPosition.x + uHalf.x) / uU, 0.0, (worldPosition.z + uHalf.y) / uU);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      ${FOG_GLSL}
      ${SKY_GLSL}
      uniform sampler2D uWave, uShallow, uRefl;
      uniform mat4 uReflMatrix;
      uniform vec4 uReflParams;
      uniform vec2 uMapSize, uTexScale;
      uniform vec3 uGrid;
      uniform float uFrame, uHasRefl, uShadowDensity;
      uniform vec3 uSunDir, uSurface, uDiffuseColor, uSpecularColor, uFresnel, uPerlin;
      uniform float uSurfaceAlpha, uSpecularPower, uSpecularFactor, uAmbientFactor, uDiffuseFactor;
      varying vec3 vElmo, vWorld;
      // the sun's shadow at a point of the surface (GetShadowOcclusion)
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
        float sunShadow(vec3 p) {
          DirectionalLightShadow s = directionalLightShadows[0];
          return getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowBias, s.shadowRadius, directionalShadowMatrix[0] * vec4(p, 1.0));
        }
      #else
        float sunShadow(vec3 p) { return 1.0; }
      #endif
      void main() {
        // the normal: four octaves of the wave texture drifting with the wind (BumpWaterVS/FS)
        vec2 tc = vElmo.xz * uTexScale, wind = vec2(15.0) * uFrame;
        float f = uPerlin.y, a = uPerlin.z;
        vec3 o1 = (texture2D(uWave, (vec2(-1.0, -1.0) + tc + 0.75) * uPerlin.x + wind).rgb * 2.0 - 1.0) * a;
        vec3 o2 = (texture2D(uWave, (vec2(-1.0, 1.0) + tc + 0.50) * uPerlin.x * f - wind).rgb * 2.0 - 1.0) * a * a;
        vec3 o3 = (texture2D(uWave, (vec2(1.0, -1.0) + tc + 0.25) * uPerlin.x * f * f + wind).rgb * 2.0 - 1.0) * a * a * a;
        vec3 o4 = (texture2D(uWave, (vec2(1.0, 1.0) + tc) * uPerlin.x * f * f * f + wind).rgb * 2.0 - 1.0) * a * a * a * a;
        vec3 normal = normalize(o1 + o2 + o3 + o4).xzy;
        // how much water there is to see: none at the waterline, all of it a few elmos down
        vec2 uv = vElmo.xz / uMapSize;
        bool inside = all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
        float shallow = inside ? clamp(texture2D(uShallow, (vElmo.xz / uGrid.z + 0.5) / uGrid.xy).r * 8.0 / 3.0, 0.0, 1.0) : 1.0;
        vec3 eVec = normalize(cameraPosition - vWorld);
        float eyeNormalCos = dot(-eVec, normal);
        float angle = 1.0 - abs(eyeNormalCos);
        float shadowOcc = mix(1.0, sunShadow(vWorld + vec3(normal.x, 0.0, normal.z) * 10.0 * uU), uShadowDensity);
        vec3 ligVec = normalize(uSunDir * 20000.0 + vec3(uMapSize.x * 0.5, 0.0, uMapSize.y * 0.5) - vElmo);
        float specular = angle * pow(max(dot(reflect(-ligVec, normal), eVec), 0.0), uSpecularPower) * uSpecularFactor * shallow * shadowOcc;
        float diffuse = pow(max(dot(normal, uSunDir * vec3(1.0, 0.1, 1.0)), 0.0), 3.0) * uDiffuseFactor;
        float ambient = smoothstep(-1.3, 0.0, eyeNormalCos) * uAmbientFactor;
        vec3 surface = uSurface + uDiffuseColor * diffuse + vec3(ambient);
        float m = 0.1 + (uSurfaceAlpha + diffuse) * shallow * 0.1;               // mix(refraction, surface, m)
        float F = (uFresnel.x + uFresnel.y * pow(angle, uFresnel.z)) * shallow;  // then mix(.., reflection, F)
        vec3 refl;
        if (uHasRefl > 0.5) {
          // the mirrored scene where this point shows in it, pushed about by the waves; the engine
          // offsets in screen space: right and down on the screen are -u and -v in this texture
          vec4 rc = uReflMatrix * vec4(vWorld, 1.0);
          vec2 rt = rc.xy / rc.w - normal.xz * 0.09 * uReflParams.x - vec2(0.0, uReflParams.w);
          vec2 v = vec2(0.0, -uReflParams.y);
          float s = uReflParams.z;
          refl = texture2D(uRefl, rt).rgb;
          if (uReflParams.y > 0.0) {
            refl += texture2D(uRefl, rt + v).rgb + texture2D(uRefl, rt + v * s).rgb + texture2D(uRefl, rt + v * s * s).rgb
                  + texture2D(uRefl, rt + v * s * s * s).rgb + texture2D(uRefl, rt + v * s * s * s * s).rgb
                  + texture2D(uRefl, rt + v * s * s * s * s * s).rgb + texture2D(uRefl, rt + v * s * s * s * s * s * s).rgb;
            refl *= 0.125;
          }
        } else refl = skyAt(reflect(-eVec, normal));
        float fog = fogFactorDepth(vWorld);
        // the refraction is what is already on screen behind the water: it comes in through the blending
        vec3 add = (surface * m * (1.0 - F) + refl * F + specular * uSpecularColor) * fog + uFogColor * (1.0 - fog);
        float keep = (1.0 - m) * (1.0 - F) * fog;
        gl_FragColor = vec4(add, 1.0 - keep);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(endless ? D * 16 : W, endless ? D * 16 : H), waterMat);
  plane.rotation.x = -Math.PI / 2; plane.renderOrder = 2; plane.frustumCulled = false; plane.receiveShadow = true;
  water.add(plane);
  scene.add(water);
} else $('cWater').closest('label').style.display = 'none';

// the camera mirrored in the water plane (CCamera::CopyStateReflect), its near plane bent onto a
// clip plane so nothing under the water gets drawn: the ground from 5 elmos down, as the engine
const reflCam = new THREE.PerspectiveCamera();
const UP = new THREE.Vector3(0, 1, 0), _rot = new THREE.Matrix4(), _look = new THREE.Vector3(), _plane = new THREE.Plane();
const _clip = new THREE.Vector4(), _q = new THREE.Vector4(), _p = new THREE.Vector3();
function renderReflection() {
  camera.updateMatrixWorld();
  _rot.extractRotation(camera.matrixWorld);
  reflCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
  _look.set(0, 0, -1).applyMatrix4(_rot).add(camera.position);
  _look.y = -_look.y;
  reflCam.up.set(0, 1, 0).applyMatrix4(_rot).reflect(UP);
  reflCam.lookAt(_look);
  reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.near = camera.near; reflCam.far = camera.far;
  reflCam.updateProjectionMatrix();
  reflCam.updateMatrixWorld();
  reflMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);

  const vis = [water.visible, markers.visible, startGroup.visible], autoClear = renderer.autoClear;
  water.visible = markers.visible = startGroup.visible = false;
  renderer.setRenderTarget(reflRT);
  renderer.clear();
  renderer.autoClear = false;
  // the sky first, with the plain projection: its box sits round the mirrored camera, under the
  // water, where the bent near plane would clip all of it (the engine clips only the ground and models)
  sky.position.copy(reflCam.position);
  renderer.render(sky, reflCam);
  // then the ground and the features, with the near plane bent onto the water
  _plane.setFromNormalAndCoplanarPoint(UP, _p.set(0, -5 * U, 0)).applyMatrix4(reflCam.matrixWorldInverse);
  _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const e = reflCam.projectionMatrix.elements;
  _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _clip.multiplyScalar(2 / _clip.dot(_q));
  e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1; e[14] = _clip.w;
  reflCam.projectionMatrixInverse.copy(reflCam.projectionMatrix).invert();
  sky.visible = false;
  renderer.render(scene, reflCam);
  sky.visible = true;
  renderer.autoClear = autoClear;
  renderer.setRenderTarget(null);
  [water.visible, markers.visible, startGroup.visible] = vis;
}

// ---------------------------------------------------------------- features, lit the way the engine lights units
const featureLight = {
  uSunDir: { value: sunDir.clone() }, uAmb: { value: v3(LIGHT.unitAmbient) }, uDif: { value: v3(LIGHT.unitDiffuse) },
  uShadowDensity: { value: LIGHT.unitShadowDensity },
};
function featureMat(glow) {
  return new THREE.ShaderMaterial({
    lights: true, vertexColors: true,
    uniforms: Object.assign(shared(THREE.UniformsUtils.merge([THREE.UniformsLib.lights])), featureLight, { uGlow: { value: glow } }),
    vertexShader: /* glsl */`
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 vN, vCol, vWorld;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 nn = normal;
        #ifdef USE_INSTANCING
          mat3 im = mat3(instanceMatrix);
          nn = im * (nn / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])));
          p = instanceMatrix * p;
        #endif
        vec4 worldPosition = modelMatrix * p;
        vec3 transformedNormal = normalMatrix * nn;
        #include <shadowmap_vertex>
        vN = normalize(mat3(modelMatrix) * nn);
        vCol = vec3(1.0);
        #ifdef USE_COLOR
          vCol *= color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vCol *= instanceColor;
        #endif
        vWorld = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${FOG_GLSL}
      uniform vec3 uSunDir, uAmb, uDif;
      uniform float uShadowDensity, uGlow;
      varying vec3 vN, vCol, vWorld;
      void main() {
        float sh = mix(1.0, getShadowMask(), uShadowDensity);
        vec3 col = vCol * (uAmb + uDif * max(dot(normalize(vN), uSunDir), 0.0) * sh + uGlow);
        gl_FragColor = vec4(mix(uFogColor, col, fogFactor(vWorld)), 1.0);
      }`,
  });
}
const colored = (geo, rgb) => {
  const n = geo.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(rgb, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
};
const merge = (geos) => {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return out;
};
// a pine: a trunk and four tiers of needles, slender, about 65 elmos tall
function firGeometry() {
  const parts = [colored(new THREE.CylinderGeometry(0.06, 0.1, 1.2, 6).translate(0, 0.6, 0), [0.32, 0.24, 0.16])];
  [[0.95, 1.5, 0.7], [0.8, 1.35, 1.5], [0.62, 1.2, 2.3], [0.42, 1.05, 3.0]].forEach(([r, h, y], i) =>
    parts.push(colored(new THREE.ConeGeometry(r, h, 9).translate(0, y + h / 2 - 0.25, 0), [0.29 + i * 0.02, 0.345 + i * 0.025, 0.16 + i * 0.01])));
  return merge(parts);
}
// a rock: a lumpy, faceted stone with a flat underside, halfway from a ball to a block, so that
// stretched tall it makes a column rather than a spike
function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    x = x * 0.45 + x / m * 0.55; y = y * 0.45 + y / m * 0.55; z = z * 0.45 + z / m * 0.55;
    const n = 0.84 + 0.14 * (Math.sin(x * 4.1 + y * 2.3) + Math.sin(z * 3.7 - x * 1.9)) * 0.5;
    p.setXYZ(i, x * n, Math.max(-0.2, y) * n, z * n);
  }
  g.computeVertexNormals();
  return colored(g, [1, 1, 1]);
}
const ROCK_TINT = { moss: [0.29, 0.285, 0.18], def: [0.5, 0.48, 0.45], desert: [0.51, 0.33, 0.23], snow: [0.82, 0.83, 0.86] };
// BAR's rocks30 set: half the width, the height and half the depth in elmos of each of its 30 models
// (their vertices, read from the .s3o files), from flat stones to tall columns; the same shapes in
// every biome
const ROCKS30 = [[8.7, 6.2, 10], [9.2, 5.4, 9.2], [9.1, 6.4, 9], [9.3, 5, 9.3], [9.7, 5.2, 9.7], [15.2, 10.1, 10.4],
  [12.6, 7.6, 12.5], [14.8, 10, 13.9], [21.1, 10.7, 20.5], [17.9, 20.7, 18.2], [16.7, 34, 16.8], [15.7, 31.8, 15.8],
  [18.3, 38.5, 18.6], [29.9, 32.3, 16], [16.4, 33.8, 20.6], [17.3, 51.2, 17.3], [27.1, 44.3, 19.4], [26.3, 28, 26.9],
  [24.3, 47.1, 24.5], [23.7, 48.5, 23.6], [29.1, 37.9, 24.3], [18.5, 57.1, 18.2], [16.7, 50.8, 16.6], [26.9, 56.2, 22.5],
  [18.7, 60.2, 16.2], [23.3, 75.6, 23.2], [38.1, 40.7, 20.3], [42.8, 58.4, 21.3], [45.8, 37.5, 45.7], [39.8, 58.5, 37.2]];

// ---------------------------------------------------------------- markers (the viewer's own, not the game's)
const markers = new THREE.Group(), featureGroup = new THREE.Group(), startGroup = new THREE.Group();
scene.add(markers, featureGroup, startGroup);
const tmp = new THREE.Object3D();
const mexColor = (w) => new THREE.Color(w >= 3 ? 0xff8a3d : w >= 1.5 ? 0xf2c14b : 0xd6dde8);
const mexR = (m) => 1.6 + Math.min(1.6, m.worth * 0.35); // a marker's radius, and how far its hover reaches when hidden
const mexMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.5, 6),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }), data.mexes.length);
data.mexes.forEach((m, i) => mexMesh.setColorAt(i, mexColor(m.worth)));
markers.add(mexMesh);
const geoMat = new THREE.MeshBasicMaterial({ color: 0x55ff88 });
const geoMeshes = data.features.geos.map(() => {
  const g = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.3, 8, 28), geoMat);
  g.rotation.x = Math.PI / 2; markers.add(g); return g;
});
const TEAM = ['#3d8bff', '#ff4d4d', '#3ecf8e', '#f2c14b', '#b06bff', '#ff8ad0', '#2bb5b5', '#ff8c2e', '#6f86ff', '#5fae2e', '#d9456b', '#8a6f4d'];
const startPins = data.starts.map((s, i) => {
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 18, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAM[i % TEAM.length]), transparent: true, opacity: 0.55, depthWrite: false }));
  const el = document.createElement('div');
  el.className = 'pin-label'; el.textContent = `Start ${i + 1}`; el.style.background = TEAM[i % TEAM.length];
  const label = new CSS2DObject(el);
  startGroup.add(beam, label);
  return { s, beam, label };
});

const trees = data.features.trees, rocks = data.features.rocks, crystals = data.features.crystals || [];
const rnd = (i, s) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
const treeMesh = new THREE.InstancedMesh(firGeometry(), featureMat(0), Math.max(1, trees.length));
const rockMesh = new THREE.InstancedMesh(rockGeometry(), featureMat(0), Math.max(1, rocks.length));
const crystalMesh = new THREE.InstancedMesh(colored(new THREE.OctahedronGeometry(0.6, 0), [0.49, 1, 0.71]), featureMat(0.55), Math.max(1, crystals.length));
treeMesh.count = trees.length; rockMesh.count = rocks.length; crystalMesh.count = crystals.length;
for (const m of [treeMesh, rockMesh, crystalMesh]) m.castShadow = m.receiveShadow = true;
trees.forEach((t, i) => { const v = 0.85 + 0.3 * rnd(i, 2); treeMesh.setColorAt(i, new THREE.Color(v, v * (0.95 + 0.1 * rnd(i, 1)), v)); });
rocks.forEach((t, i) => { const c = ROCK_TINT[t[4]] || ROCK_TINT.def, v = 0.85 + 0.3 * rnd(i, 3); rockMesh.setColorAt(i, new THREE.Color(c[0] * v, c[1] * v, c[2] * v)); });
featureGroup.add(treeMesh, rockMesh, crystalMesh);
let gameFeatures = null; // the game's own models, once loaded (below)

function placeAll() {
  for (let i = 0; i < heights.length; i++) pos[i * 3 + 1] = yOf(heights[i]);
  terrainGeo.attributes.position.needsUpdate = true;
  terrainGeo.computeVertexNormals();
  terrainGeo.computeBoundingSphere();
  terrainUniforms.uExag.value = exag;

  const baseY = yOf(Math.min(hmin, 0)) - 4;
  edge.forEach((vi, e) => {
    const o = e * 6;
    skirtPos[o] = skirtPos[o + 3] = pos[vi * 3];
    skirtPos[o + 2] = skirtPos[o + 5] = pos[vi * 3 + 2];
    skirtPos[o + 1] = pos[vi * 3 + 1]; skirtPos[o + 4] = baseY;
  });
  skirtGeo.attributes.position.needsUpdate = true;

  data.mexes.forEach((m, i) => {
    const r = mexR(m);
    tmp.position.set(toX(m.x), Math.max(yOf(m.y), 0) + 0.35, toZ(m.z));
    tmp.rotation.set(0, 0, 0); tmp.scale.set(r, 1, r); tmp.updateMatrix();
    mexMesh.setMatrixAt(i, tmp.matrix);
  });
  data.features.geos.forEach((g, i) => geoMeshes[i].position.set(toX(g[0]), yOf(g[2]) + 0.4, toZ(g[1])));
  startPins.forEach(({ s, beam, label }) => {
    const y = Math.max(yOf(s.y), 0);
    beam.position.set(toX(s.x), y + 9, toZ(s.z));
    label.position.set(toX(s.x), y + 19, toZ(s.z));
  });
  trees.forEach((t, i) => {
    const sc = 0.85 + 0.35 * rnd(i, 4);
    tmp.position.set(toX(t[0]), yOf(t[2]) - 0.1, toZ(t[1]));
    tmp.rotation.set(0, t[3], 0); tmp.scale.set(sc, sc * (0.9 + 0.25 * rnd(i, 9)), sc); tmp.updateMatrix();
    treeMesh.setMatrixAt(i, tmp.matrix);
  });
  rocks.forEach((t, i) => {
    // the model's own size where the export says which rock it is; older exports: a boulder
    const m = ROCKS30[(t[5] || 0) - 1], sc = 1.1 + 0.9 * rnd(i, 5);
    const sx = m ? m[0] * U / 0.95 : sc * 1.1, sy = m ? m[1] * U / 0.95 : sc * 0.75, sz = m ? m[2] * U / 0.95 : sc;
    const tilt = m ? 0.5 * Math.min(1, m[0] / m[1] / 2) : 0.6; // columns stand upright, flat stones lean
    tmp.position.set(toX(t[0]), yOf(t[2]) + (m ? -0.04 * sy : 0.1 * sc), toZ(t[1]));
    tmp.rotation.set(rnd(i, 6) * tilt, t[3], rnd(i, 7) * tilt); tmp.scale.set(sx, sy, sz); tmp.updateMatrix();
    rockMesh.setMatrixAt(i, tmp.matrix);
  });
  crystals.forEach((c, i) => {
    const sc = [0, 0.8, 1.1, 1.6][c[4]] || 1;
    tmp.position.set(toX(c[0]), yOf(c[2]) + 0.9 * sc, toZ(c[1]));
    tmp.rotation.set(0.25 * (rnd(i, 8) - 0.5), c[3], 0.25 * (rnd(i, 9) - 0.5)); tmp.scale.set(sc * 0.7, sc * 1.8, sc * 0.7); tmp.updateMatrix();
    crystalMesh.setMatrixAt(i, tmp.matrix);
  });
  for (const m of [mexMesh, treeMesh, rockMesh, crystalMesh]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
  if (gameFeatures) gameFeatures.place();
  renderer.shadowMap.needsUpdate = true;
}
placeAll();

// ---------------------------------------------------------------- the game's own features
// The ground as the engine reads it for what stands on it: CGround::GetHeightReal (each square as its
// two triangles, split from its top right corner to its bottom left) and CGround::GetSmoothNormal (the
// squares' centre normals, each the mean of its two triangles' normals, blended between the four
// nearest centres). In elmos, on the heights the viewer has (every other one on phones), stretched
// as the slider stretches the ground.
const hGrid = (i, j) => heights[Math.min(gh - 1, Math.max(0, j)) * gw + Math.min(gw - 1, Math.max(0, i))];
function engineHeight(x, z) {
  const fx = Math.min(Math.max(x / spacing, 0), gw - 1.0001), fz = Math.min(Math.max(z / spacing, 0), gh - 1.0001);
  const i = Math.floor(fx), j = Math.floor(fz), dx = fx - i, dz = fz - j;
  if (dx + dz < 1) { const h00 = hGrid(i, j); return h00 + dx * (hGrid(i + 1, j) - h00) + dz * (hGrid(i, j + 1) - h00); }
  const h11 = hGrid(i + 1, j + 1);
  return h11 + (1 - dx) * (hGrid(i, j + 1) - h11) + (1 - dz) * (hGrid(i + 1, j) - h11);
}
function centreNormal(i, j) {
  const k = exag / spacing, h00 = hGrid(i, j), h10 = hGrid(i + 1, j), h01 = hGrid(i, j + 1), h11 = hGrid(i + 1, j + 1);
  const a = [-(h10 - h00) * k, 1, -(h01 - h00) * k], b = [-(h11 - h01) * k, 1, -(h11 - h10) * k];
  const la = Math.hypot(...a), lb = Math.hypot(...b), n = [a[0] / la + b[0] / lb, a[1] / la + b[1] / lb, a[2] / la + b[2] / lb], l = Math.hypot(...n);
  return [n[0] / l, n[1] / l, n[2] / l];
}
function smoothNormal(x, z) {
  const sx = Math.min(Math.max(Math.floor(x / spacing), 1), gw - 3), sz = Math.min(Math.max(Math.floor(z / spacing), 1), gh - 3);
  const dx = x / spacing - sx, dz = z / spacing - sz;
  const sx2 = dx > 0.5 ? sx + 1 : sx - 1, fx = dx > 0.5 ? dx - 0.5 : 0.5 - dx;
  const sz2 = dz > 0.5 ? sz + 1 : sz - 1, fz = dz > 0.5 ? dz - 0.5 : 0.5 - dz;
  const n1 = centreNormal(sx, sz), n2 = centreNormal(sx2, sz), n3 = centreNormal(sx, sz2), n4 = centreNormal(sx2, sz2);
  const w1 = (1 - fx) * (1 - fz), w2 = fx * (1 - fz), w3 = (1 - fx) * fz, w4 = fx * fz;
  const n = [0, 1, 2].map((c) => n1[c] * w1 + n2[c] * w2 + n3[c] * w3 + n4[c] * w4), l = Math.hypot(...n);
  return [n[0] / l, n[1] / l, n[2] / l];
}
// What the models reflect: the engine renders the sky and the ground into a cube round the camera
// (CubeMapHandler, mipmapped); here one cube from high over the middle of the map, drawn again when
// the ground, its textures or the sky change.
const envRT = new THREE.WebGLCubeRenderTarget(mobile ? 256 : 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const envCam = new THREE.CubeCamera(0.5, D * 24, envRT);
let shadowsOn = true, envTimer = 0;
function renderEnv() {
  if (!gameFeatures) return;
  clearTimeout(envTimer);
  envCam.position.set(0, Math.max(yOf(hmax), 0) + 0.25 * D, 0);
  envCam.updateMatrixWorld();
  const vis = [featureGroup.visible, markers.visible, startGroup.visible, water.visible];
  featureGroup.visible = markers.visible = startGroup.visible = water.visible = false;
  sky.position.copy(envCam.position);
  envCam.update(renderer, scene);
  [featureGroup.visible, markers.visible, startGroup.visible, water.visible] = vis;
  sky.position.copy(camera.position);
  gameFeatures.setEnvironment(envRT.texture);
}
const scheduleEnv = () => { clearTimeout(envTimer); envTimer = setTimeout(renderEnv, 250); };
const featuresLoaded = loadFeatures({
  renderer, root: ROOT, base: BASE, U, toX, toZ, yOf, groundY: engineHeight, groundNormal: smoothNormal,
  sunDir, light: LIGHT, shared, FOG_GLSL, SKY_GLSL, mobile,
}).then((f) => {
  if (!f || !f.count) return null;
  gameFeatures = f;
  // the stand-ins stay for what the game's models don't draw on this site (viewer-models.js: drawn)
  treeMesh.visible = !f.drawn.has('trees'); rockMesh.visible = !f.drawn.has('rocks'); crystalMesh.visible = !f.drawn.has('crystals');
  $('credits').innerHTML = (f.credits || []).map((c) => ` · ${esc(c.what)}: ${esc(c.author)}${c.license ? `, ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.license)}</a>` : esc(c.license)}` : ''}`).join('');
  featureGroup.add(f.group);
  f.setShadows(shadowsOn);
  renderEnv();
  renderer.shadowMap.needsUpdate = true;
  return f;
}).catch((e) => { console.warn('features:', e); return null; });

// ---------------------------------------------------------------- the ground's textures: a small set first, then the full one
async function loadGround() {
  const [diff, nrm, hnrm, spec, splat, d1, d2, d3, d4] = await Promise.all([
    loadTex('texture_2k.jpg').then((t) => t || loadTex('texture.jpg')),
    loadTex(TEXS.normal && TEXS.normal.replace('.jpg', '_2k.jpg')),
    loadTex(TEXS.heightNormal),
    loadTex(TEXS.specular), loadTex(TEXS.splat),
    ...(TEXS.dnts || []).map((f) => loadTex(f, true)),
  ]);
  if (!diff) { $('loading').textContent = 'Could not load the ground texture.'; return; }
  terrainUniforms.uDiffuse.value = diff;
  if (nrm) { terrainUniforms.uNormal.value = nrm; terrainUniforms.uHasNormal.value = 1; }
  if (hnrm) { hnrm.anisotropy = 1; terrainUniforms.uHNormal.value = hnrm; terrainUniforms.uHasHNormal.value = 1; }
  if (spec) { terrainUniforms.uSpecular.value = spec; terrainUniforms.uHasSpec.value = 1; }
  if (splat && d1 && d2 && d3 && d4) {
    terrainUniforms.uSplat.value = splat;
    [d1, d2, d3, d4].forEach((t, i) => { terrainUniforms[`uD${i + 1}`].value = t; });
    terrainUniforms.uHasSplat.value = 1;
  }
  $('loading').classList.add('done');
  if (canFull && await loadFull()) return;
  if (mobile) return;
  const [bigDiff, bigNrm] = await Promise.all([loadTex('texture.jpg'), loadTex(TEXS.normal)]);
  if (bigDiff) { terrainUniforms.uDiffuse.value = bigDiff; diff.dispose(); }
  if (bigNrm) { terrainUniforms.uNormal.value = bigNrm; terrainUniforms.uHasNormal.value = 1; if (nrm) nrm.dispose(); }
}
// the full set: the textures the game itself puts on the GPU, at its resolution (DXT, so desktops;
// ?tex=jpg keeps the JPEGs, ?tex=full asks for the full set on any device that takes DXT)
const FULLSET = TEXS.full && TEXS.full.diffuse ? TEXS.full : null;
const texParam = new URLSearchParams(location.search).get('tex');
const canFull = !!FULLSET && texParam !== 'jpg' && (!mobile || texParam === 'full')
  && typeof DecompressionStream === 'function' && renderer.extensions.has('WEBGL_compressed_texture_s3tc');
async function loadFull() {
  const note = $('texnote'), total = FULLSET.bytes || 0;
  let got = 0;
  const say = (s) => { if (note) { note.textContent = s; note.classList.add('on'); } };
  const onBytes = (n) => { got += n; if (total) say(`Full-resolution textures · ${Math.min(99, Math.round(got / total * 100))}%`); };
  say('Full-resolution textures…');
  try {
    const [dif, det, spe, spl, ...dn] = await Promise.all([
      loadDDS(FULLSET.diffuse.file, onBytes),
      FULLSET.detail ? loadDDS(FULLSET.detail.file, onBytes) : null,
      FULLSET.specular ? loadDDS(FULLSET.specular.file, onBytes) : null,
      FULLSET.splat ? loadTex(FULLSET.splat) : null,
      ...(FULLSET.dnts || []).map((f) => loadTex(f, true)),
    ]);
    const u = terrainUniforms, old = [];
    const put = (name, t) => { if (u[name].value !== blank && u[name].value !== t) old.push(u[name].value); u[name].value = t; };
    put('uDiffuse', dif);
    if (det) { put('uDetail', det); u.uFull.value = 1; }
    if (spe) { put('uSpecular', spe); u.uHasSpec.value = 1; u.uSpecA.value = 1; }
    if (spl && dn.length === 4 && dn.every(Boolean)) { put('uSplat', spl); dn.forEach((t, i) => put(`uD${i + 1}`, t)); u.uHasSplat.value = 1; }
    old.forEach((t) => t.dispose());
    say(`Full resolution · ${FULLSET.diffuse.w} × ${FULLSET.diffuse.h}, the game's own textures`);
    setTimeout(() => note && note.classList.remove('on'), 4000);
    return true;
  } catch (e) {
    console.warn('full-resolution textures:', e);
    if (note) note.classList.remove('on');
    return false;
  }
}
const groundLoaded = loadGround();
// the models' reflections once the ground and the sky are in
Promise.all([groundLoaded, skyLoaded, featuresLoaded]).then(renderEnv);

// ---------------------------------------------------------------- controls
// the viewer's own metal and geo markers start hidden: the map shows its spots as the game paints them
$('cMetal').onchange = (e) => { markers.visible = e.target.checked; };
markers.visible = $('cMetal').checked;
// CSS2DRenderer only looks at each label's own visible flag (not its parent's) and rewrites
// style.display every frame, so the labels are hidden through label.visible
const showStarts = (on) => { startGroup.visible = on; startPins.forEach((p) => { p.label.visible = on; }); };
$('cStarts').onchange = (e) => showStarts(e.target.checked);
showStarts($('cStarts').checked);
// the shadow map is drawn only when something in it changes: hiding the features is such a change
$('cFeatures').onchange = (e) => { featureGroup.visible = e.target.checked; renderer.shadowMap.needsUpdate = true; };
$('cWater').onchange = (e) => { water.visible = e.target.checked; };
$('cRotate').onchange = (e) => { controls.autoRotate = e.target.checked; };
$('cExag').value = String(exag);
$('exagVal').textContent = exag.toFixed(1);
$('cExag').oninput = (e) => { exag = +e.target.value; $('exagVal').textContent = exag.toFixed(1); placeAll(); scheduleEnv(); };

// ---------------------------------------------------------------- full screen
// the viewer and its controls fill the screen (the corner button or F; Esc leaves). Where the browser
// gives no full screen to a page element (iPhone), or leaves the request unanswered (some embedded
// browsers), the same layout covers the window instead.
const stage = $('stage'), fsBtn = $('fsBtn');
const fsApi = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement;
let inWindow = false; // the layout alone, over the window
const isFs = () => inWindow || (!!stage && fsNow() === stage);
function syncFs() {
  if (!stage || !fsBtn) return;
  if (fsNow() === stage) inWindow = false; // the real full screen took over
  const on = isFs();
  stage.classList.toggle('is-fs', on);
  document.documentElement.classList.toggle('fs-lock', inWindow);
  fsBtn.title = on ? 'Leave full screen (F)' : 'Full screen (F)';
  fsBtn.setAttribute('aria-label', fsBtn.title); fsBtn.setAttribute('aria-pressed', String(on));
}
const fillWindow = (on) => { inWindow = on; syncFs(); };
function setFs(on) {
  if (!stage) return;
  if (!on) {
    if (inWindow) fillWindow(false);
    else if (fsNow()) Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen).call(document)).catch(() => {});
    return;
  }
  if (isFs()) return;
  const req = fsApi && (stage.requestFullscreen || stage.webkitRequestFullscreen);
  if (!req) { fillWindow(true); return; }
  let answered = false;
  Promise.resolve(req.call(stage)).then(() => { answered = true; }, () => { answered = true; if (!fsNow()) fillWindow(true); });
  setTimeout(() => { if (!answered && !fsNow()) fillWindow(true); }, 1500);
}
document.addEventListener('fullscreenchange', syncFs);
document.addEventListener('webkitfullscreenchange', syncFs);
if (fsBtn) fsBtn.addEventListener('click', () => setFs(!isFs()));
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=range]), textarea, select, [contenteditable]')) return;
  if (e.key === 'f' || e.key === 'F') { setFs(!isFs()); e.preventDefault(); }
  else if (e.key === 'Escape' && inWindow) setFs(false);
});
syncFs();

// hover: metal spot value / geo vent. With the markers hidden the spot is found where the cursor
// meets the ground, so the clean map still tells each spot's value.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tip = $('tip');
function groundHit(o, d) {
  // from where the ray drops below the highest ground, one height square at a time; the step that
  // crosses the ground is then halved down to a point
  const top = Math.max(yOf(hmax), 0), far = D * 4;
  let t = 0;
  if (o.y > top) { if (d.y >= 0) return null; t = (o.y - top) / -d.y; }
  const under = (s) => o.y + d.y * s <= groundAt(o.x + d.x * s, o.z + d.z * s);
  if (under(t)) return null;
  for (let prev = t; t < far; prev = t) {
    t += sp;
    if (!under(t)) continue;
    let a = prev, b = t;
    for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; }
    return { x: o.x + d.x * b, z: o.z + d.z * b };
  }
  return null;
}
function spotAt(g) {
  let best = Infinity, text = null;
  data.mexes.forEach((m) => {
    const dd = Math.hypot(g.x - toX(m.x), g.z - toZ(m.z));
    if (dd < mexR(m) && dd < best) { best = dd; text = `Metal spot · ${m.worth.toFixed(1)}`; }
  });
  data.features.geos.forEach((v) => {
    const dd = Math.hypot(g.x - toX(v[0]), g.z - toZ(v[1]));
    if (dd < 2.5 && dd < best) { best = dd; text = 'Geothermal vent'; }
  });
  return text;
}
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  let text = null;
  if (markers.visible) {
    const hit = ray.intersectObjects([mexMesh, ...geoMeshes], false)[0];
    if (hit) text = hit.object === mexMesh ? `Metal spot · ${data.mexes[hit.instanceId].worth.toFixed(1)}` : 'Geothermal vent';
  } else {
    const g = groundHit(ray.ray.origin, ray.ray.direction);
    if (g) text = spotAt(g);
  }
  if (!text) { tip.style.display = 'none'; return; }
  tip.textContent = text;
  tip.style.display = 'block';
  tip.style.left = `${e.clientX - r.left + 14}px`; tip.style.top = `${e.clientY - r.top + 10}px`;
});
renderer.domElement.addEventListener('pointerleave', () => { tip.style.display = 'none'; });

// ---------------------------------------------------------------- the engine's fog, every frame
// CCamera::UpdateViewRange: the view range follows the camera's height and how far it looks over
// the map; ISky::SetupFog puts the fog's start and end at fogstart and fogend times that range
const fwd = new THREE.Vector3();
function updateFog() {
  camera.getWorldDirection(fwd);
  const cx = (camera.position.x + W / 2) / U, cy = camera.position.y / U, cz = (camera.position.z + H / 2) / U;
  const maxEdge = Math.hypot(Math.max(cx, MX - cx), Math.max(cz, MZ - cz));
  const range = Math.max((cy - Math.max(0, hmin)) * 2, (1 - Math.min(0, fwd.y)) * maxEdge, 16);
  common.uFog.value.set(range * ATMO.fogStart, range * ATMO.fogEnd);
}

function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
  labelRenderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(container);
resize();
const t0 = performance.now(), _size = new THREE.Vector2();
function draw() {
  updateFog();
  if (waterMat) {
    waterMat.uniforms.uFrame.value = (performance.now() - t0) / 1000 * 30 / 15000; // sim frames / 15000
    const h = renderer.getDrawingBufferSize(_size).y;
    waterMat.uniforms.uReflParams.value.y = WATER.blurBase / h;
    waterMat.uniforms.uReflParams.value.w = 3 / h;
    if (reflRT && water.visible) renderReflection();
  }
  if (gameFeatures) gameFeatures.tick((performance.now() - t0) / 1000);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
}
// the ground (or the sea) under a point of the scene, in scene units
function groundAt(sx, sz) {
  const x = Math.min(gw - 1.001, Math.max(0, (sx + W / 2) / U / spacing)), z = Math.min(gh - 1.001, Math.max(0, (sz + H / 2) / U / spacing));
  const x0 = x | 0, z0 = z | 0, fx = x - x0, fz = z - z0, i = z0 * gw + x0;
  const h = (heights[i] * (1 - fx) + heights[i + 1] * fx) * (1 - fz) + (heights[i + gw] * (1 - fx) + heights[i + gw + 1] * fx) * fz;
  return Math.max(yOf(h), hasWater && water.visible ? 0 : -Infinity);
}
renderer.setAnimationLoop(() => {
  if (view !== '3d') return;
  if (followGround) { // the pivot rides on the ground and the camera keeps its height over it
    const dy = (groundAt(controls.target.x, controls.target.z) - controls.target.y) * 0.2;
    controls.target.y += dy; camera.position.y += dy;
  }
  controls.update();
  if (followGround) camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 1);
  draw();
  labelRenderer.render(scene, camera);
});

// ---------------------------------------------------------------- a camera from the game
// #cam=x,y,z,dx,dy,dz[,fov]: position and direction in elmos (as Spring.GetCameraPosition and
// Spring.GetCameraDirection give them) and the vertical field of view in degrees
function setCamera(px, py, pz, dx, dy, dz, fov = 45) {
  controls.autoRotate = false; $('cRotate').checked = false; followGround = false;
  controls.enableDamping = false; controls.update(); // drop any motion still damping out
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(toX(px), py * U, toZ(pz));
  const t = dy < -1e-3 ? py / -dy : 2000; // where the view meets the water level
  controls.target.set(toX(px + dx * t), (py + dy * t) * U, toZ(pz + dz * t));
  camera.lookAt(controls.target);
  controls.update();
  controls.enableDamping = true;
}
const camHash = /cam=([-\d.,]+)/.exec(location.hash);
if (camHash) setCamera(...camHash[1].split(',').map(Number));

// ---------------------------------------------------------------- the versions
// one button per version; the other version opens with this camera (#cam=, in elmos)
if (older.length && $('versions')) {
  const all = [{ version: entry.version, href: './' }, ...older.map((v) => ({ version: v.version, href: `?version=${encodeURIComponent(v.version)}`, v }))];
  $('versions').innerHTML = '<span class="vlabel">Version</span>' + all.map((x) => {
    const on = x.v ? x.v === shown : !shown;
    return `<a class="vbtn${on ? ' on' : ''}" href="${x.href}"${on ? ' aria-current="page"' : ''}>${esc(x.version)}${x.v ? '' : ' <small>latest</small>'}</a>`;
  }).join('');
  $('versions').addEventListener('click', (e) => {
    const a = e.target.closest('a.vbtn');
    if (!a || a.classList.contains('on')) return;
    e.preventDefault();
    const p = camera.position, d = controls.target.clone().sub(p).normalize();
    const cam = [(p.x + W / 2) / U, p.y / U, (p.z + H / 2) / U, d.x, d.y, d.z, camera.fov].map((n) => +n.toFixed(4));
    location.href = `${a.getAttribute('href')}#cam=${cam.join(',')}`;
  });
}
window.mapViewer = {
  setCamera,
  loaded: Promise.all([groundLoaded, skyLoaded, featuresLoaded]).then(renderEnv),
  features: () => gameFeatures,
  terrain: terrainUniforms,
  water: waterMat ? waterMat.uniforms : null,
  // the game's shadows can be off (Shadows = 0 in springsettings): the same look without them
  setShadows(on) {
    terrainUniforms.uShadowDensity.value = on ? LIGHT.groundShadowDensity : 0;
    featureLight.uShadowDensity.value = on ? LIGHT.unitShadowDensity : 0;
    if (waterMat) waterMat.uniforms.uShadowDensity.value = on ? LIGHT.groundShadowDensity : 0;
    // the game's models keep their own shading of the faces turned from the sun; only the shadow map goes
    shadowsOn = on;
    if (gameFeatures) gameFeatures.setShadows(on);
  },
  // one frame at the given size (the canvas on the page keeps its own) as a JPEG data URL, by
  // default without the viewer's own markers, as the game would show it
  snapshot(w = 1600, h = 900, { marks = false } = {}) {
    const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio(), aspect = camera.aspect;
    const vis = [markers.visible, startGroup.visible];
    if (!marks) markers.visible = startGroup.visible = false;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    draw();
    const url = renderer.domElement.toDataURL('image/jpeg', 0.92);
    [markers.visible, startGroup.visible] = vis;
    renderer.setPixelRatio(ratio); renderer.setSize(size.x, size.y, false); camera.aspect = aspect; camera.updateProjectionMatrix();
    return url;
  },
};
