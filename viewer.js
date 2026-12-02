// Map page: info panel plus a three.js terrain built from the exported heightmap, ground texture,
// metal spots, geos, start positions and features. One elmo is 1/16 of a scene unit.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const ROOT = document.body.dataset.root || './';
const ID = document.body.dataset.map;
const BASE = `${ROOT}maps/${ID}/`;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const [cat, data, hbuf] = await Promise.all([
  fetch(`${ROOT}maps.json`).then((r) => r.json()),
  fetch(BASE + 'data.json').then((r) => r.json()),
  fetch(BASE + 'heights.bin').then((r) => r.arrayBuffer()),
]);
const entry = cat.maps.find((m) => m.id === ID);
const status = cat.statuses[entry.status];

// ---------------------------------------------------------------- info panel
$('badges').innerHTML = `<span class="badge ${entry.status}"><span class="dot ${entry.status}"></span>${esc(status.label)}</span>
  <span class="badge">${data.sizeX} x ${data.sizeZ}</span><span class="badge">${esc(entry.mode)}</span>
  <span class="badge">${esc(entry.version)}</span>`;
const metalTotal = data.mexes.reduce((s, m) => s + m.worth, 0);
const richest = Math.max(...data.mexes.map((m) => m.worth));
const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
$('info').innerHTML = `
  <p>${esc(data.description)}</p>
  <div class="status-box ${entry.status}"><strong>${esc(status.label)}</strong>${esc(status.note)}${entry.submitted ? ` Submitted ${esc(entry.submitted)}.` : ''}</div>
  <dl class="stats">
    ${stat('Size', `${data.sizeX} x ${data.sizeZ}`)}${stat('Players', data.players)}
    ${stat('Wind', `${data.wind[0]}–${data.wind[1]}`)}${stat('Tidal', data.tidal)}
    ${stat('Metal spots', data.mexes.length)}${stat('Richest spot', richest.toFixed(1))}
    ${stat('Geo vents', data.features.geos.length)}${stat('Total metal', metalTotal.toFixed(1))}${(data.features.crystals || []).length ? stat('Energy crystals', (data.features.crystals || []).length) : ''}
  </dl>
  <div class="actions">
    <a class="btn primary" href="${esc(entry.download)}">Download .sdz (${esc(entry.downloadSize)})</a>
    ${entry.thread ? `<a class="btn" href="${esc(entry.thread)}" target="_blank" rel="noopener">Review thread on Discord</a>` : ''}
  </div>
  <p class="small">Author: ${esc(data.author)} · Metal values are per spot with a T1 extractor. Put the .sdz in BAR's data/maps folder to play it.</p>`;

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

// ---------------------------------------------------------------- terrain data
const U = 1 / 16;
const W = data.elmosX * U, H = data.elmosZ * U, D = Math.max(W, H);
const { w: gw, h: gh, min: hmin, max: hmax, spacing } = data.heights;
const raw = new Uint16Array(hbuf);
const heights = new Float32Array(gw * gh);
for (let i = 0; i < heights.length; i++) heights[i] = hmin + (raw[i] / 65535) * (hmax - hmin);
let exag = 1.6;
const yOf = (h) => h * U * exag;
const toX = (x) => x * U - W / 2, toZ = (z) => z * U - H / 2;

const mobile = matchMedia('(max-width: 800px)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
const container = $('three');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
container.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.5, D * 8);
camera.position.set(D * 0.2, D * 0.72, D * 0.88);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = D * 0.12;
controls.maxDistance = D * 2.4;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.5;
controls.addEventListener('start', () => { controls.autoRotate = false; $('cRotate').checked = false; });

// lights: the map's own sun direction and colours
const sunDir = new THREE.Vector3(...data.sunDir).normalize();
const sun = new THREE.DirectionalLight(new THREE.Color(...data.sunColor), 2.0);
sun.position.copy(sunDir).multiplyScalar(D);
scene.add(sun, sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -D * 0.75, right: D * 0.75, top: D * 0.75, bottom: -D * 0.75, near: 1, far: D * 3 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.4;
scene.add(new THREE.HemisphereLight(new THREE.Color(...data.skyColor), new THREE.Color(...data.groundAmbient), 1.15));

// ---------------------------------------------------------------- terrain mesh
const pos = new Float32Array(gw * gh * 3), uv = new Float32Array(gw * gh * 2);
const sp = spacing * U;
for (let z = 0; z < gh; z++) for (let x = 0; x < gw; x++) {
  const i = z * gw + x;
  pos[i * 3] = x * sp - W / 2; pos[i * 3 + 2] = z * sp - H / 2;
  uv[i * 2] = x / (gw - 1); uv[i * 2 + 1] = 1 - z / (gh - 1);
}
const idx = new Uint32Array((gw - 1) * (gh - 1) * 6);
let k = 0;
for (let z = 0; z < gh - 1; z++) for (let x = 0; x < gw - 1; x++) {
  const a = z * gw + x, b = a + 1, c = a + gw, d = c + 1;
  idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
}
const terrainGeo = new THREE.BufferGeometry();
terrainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
terrainGeo.setIndex(new THREE.BufferAttribute(idx, 1));
const terrainMat = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.95, metalness: 0 });
const terrain = new THREE.Mesh(terrainGeo, terrainMat);
terrain.castShadow = terrain.receiveShadow = true;
scene.add(terrain);

new THREE.TextureLoader().load(BASE + (mobile ? 'texture_2k.jpg' : 'texture.jpg'), (tex) => {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  terrainMat.map = tex; terrainMat.color.set(0xffffff); terrainMat.needsUpdate = true;
  $('loading').classList.add('done');
}, undefined, () => { $('loading').textContent = 'Could not load the ground texture.'; });

// skirt: the cut sides of the block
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
const skirt = new THREE.Mesh(skirtGeo, new THREE.MeshStandardMaterial({ color: 0x3a3029, roughness: 1, side: THREE.DoubleSide }));
scene.add(skirt);

// water: a translucent block up to level 0
const hasWater = hmin < 0;
const water = new THREE.Group();
let waterBox;
if (hasWater) {
  const deep = new THREE.Color(...data.waterColor);
  const side = new THREE.MeshStandardMaterial({ color: deep.clone().multiplyScalar(0.8), transparent: true, opacity: 0.78, roughness: 0.4, depthWrite: false });
  const top = new THREE.MeshPhysicalMaterial({ color: deep, transparent: true, opacity: 0.38, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  waterBox = new THREE.Mesh(new THREE.BoxGeometry(W, 1, H), [side, side, top, hidden, side, side]);
  waterBox.renderOrder = 2;
  water.add(waterBox);
  scene.add(water);
} else $('cWater').closest('label').style.display = 'none';

// ---------------------------------------------------------------- markers
const markers = new THREE.Group(), featureGroup = new THREE.Group(), startGroup = new THREE.Group();
scene.add(markers, featureGroup, startGroup);
const tmp = new THREE.Object3D();

const mexColor = (w) => new THREE.Color(w >= 3 ? 0xff8a3d : w >= 1.5 ? 0xf2c14b : 0xd6dde8);
const mexMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.5, 6),
  new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x332a10, roughness: 0.4, metalness: 0.3 }), data.mexes.length);
data.mexes.forEach((m, i) => mexMesh.setColorAt(i, mexColor(m.worth)));
markers.add(mexMesh);

const geoMat = new THREE.MeshStandardMaterial({ color: 0x55ff88, emissive: 0x1d8a3e, roughness: 0.5 });
const geoMeshes = data.features.geos.map(() => {
  const g = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.35, 8, 28), geoMat);
  g.rotation.x = Math.PI / 2; markers.add(g); return g;
});

const TEAM = ['#3d8bff', '#ff4d4d', '#3ecf8e', '#f2c14b', '#b06bff', '#ff8ad0', '#2bb5b5', '#ff8c2e', '#6f86ff', '#5fae2e', '#d9456b', '#8a6f4d'];
const startPins = data.starts.map((s, i) => {
  const col = new THREE.Color(TEAM[i % TEAM.length]);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 18, 12),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false }));
  const el = document.createElement('div');
  el.className = 'pin-label'; el.textContent = `Start ${i + 1}`; el.style.background = TEAM[i % TEAM.length];
  const label = new CSS2DObject(el);
  startGroup.add(beam, label);
  return { s, beam, label };
});

const trees = data.features.trees, rocks = data.features.rocks;
const treeMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.75, 2.6, 7),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), Math.max(1, trees.length));
const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 0),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), Math.max(1, rocks.length));
treeMesh.count = trees.length; rockMesh.count = rocks.length;
treeMesh.castShadow = rockMesh.castShadow = true;
const rnd = (i, s) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
trees.forEach((t, i) => treeMesh.setColorAt(i, new THREE.Color().setHSL(0.22 + 0.06 * rnd(i, 1), 0.38, 0.2 + 0.08 * rnd(i, 2))));
rocks.forEach((t, i) => rockMesh.setColorAt(i, new THREE.Color().setHSL(0.07, 0.12, 0.38 + 0.14 * rnd(i, 3))));
// energy crystals: glowing green shards
const crystals = data.features.crystals || [];
const crystalMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.6, 0),
  new THREE.MeshStandardMaterial({ color: 0x7dffb4, emissive: 0x2fd07a, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.1, flatShading: true }), Math.max(1, crystals.length));
crystalMesh.count = crystals.length; crystalMesh.castShadow = true;
featureGroup.add(treeMesh, rockMesh, crystalMesh);

function placeAll() {
  for (let i = 0; i < heights.length; i++) pos[i * 3 + 1] = yOf(heights[i]);
  terrainGeo.attributes.position.needsUpdate = true;
  terrainGeo.computeVertexNormals();
  terrainGeo.computeBoundingSphere();

  const baseY = yOf(Math.min(hmin, 0)) - 4;
  edge.forEach((vi, e) => {
    const o = e * 6;
    skirtPos[o] = skirtPos[o + 3] = pos[vi * 3];
    skirtPos[o + 2] = skirtPos[o + 5] = pos[vi * 3 + 2];
    skirtPos[o + 1] = pos[vi * 3 + 1]; skirtPos[o + 4] = baseY;
  });
  skirtGeo.attributes.position.needsUpdate = true;
  skirtGeo.computeVertexNormals();
  skirtGeo.computeBoundingSphere();

  if (waterBox) { const h = -baseY - 0.05; waterBox.scale.y = h; waterBox.position.y = baseY + h / 2; }

  data.mexes.forEach((m, i) => {
    const r = 1.6 + Math.min(1.6, m.worth * 0.35);
    tmp.position.set(toX(m.x), Math.max(yOf(m.y), 0) + 0.35, toZ(m.z));
    tmp.rotation.set(0, 0, 0); tmp.scale.set(r, 1, r); tmp.updateMatrix();
    mexMesh.setMatrixAt(i, tmp.matrix);
  });
  mexMesh.instanceMatrix.needsUpdate = true;
  mexMesh.computeBoundingSphere();
  data.features.geos.forEach((g, i) => geoMeshes[i].position.set(toX(g[0]), yOf(g[2]) + 0.4, toZ(g[1])));
  startPins.forEach(({ s, beam, label }) => {
    const y = Math.max(yOf(s.y), 0);
    beam.position.set(toX(s.x), y + 9, toZ(s.z));
    label.position.set(toX(s.x), y + 19, toZ(s.z));
  });
  trees.forEach((t, i) => {
    const sc = 0.8 + 0.5 * rnd(i, 4);
    tmp.position.set(toX(t[0]), yOf(t[2]) + 1.2 * sc, toZ(t[1]));
    tmp.rotation.set(0, t[3], 0); tmp.scale.setScalar(sc); tmp.updateMatrix();
    treeMesh.setMatrixAt(i, tmp.matrix);
  });
  rocks.forEach((t, i) => {
    const sc = 0.7 + 0.7 * rnd(i, 5);
    tmp.position.set(toX(t[0]), yOf(t[2]) + 0.2 * sc, toZ(t[1]));
    tmp.rotation.set(rnd(i, 6) * 3, t[3], rnd(i, 7) * 3); tmp.scale.set(sc, sc * 0.65, sc); tmp.updateMatrix();
    rockMesh.setMatrixAt(i, tmp.matrix);
  });
  crystals.forEach((c, i) => {
    const sc = [0, 0.8, 1.1, 1.6][c[4]] || 1;
    tmp.position.set(toX(c[0]), yOf(c[2]) + 0.9 * sc, toZ(c[1]));
    tmp.rotation.set(0.25 * (rnd(i, 8) - 0.5), c[3], 0.25 * (rnd(i, 9) - 0.5)); tmp.scale.set(sc * 0.7, sc * 1.8, sc * 0.7); tmp.updateMatrix();
    crystalMesh.setMatrixAt(i, tmp.matrix);
  });
  crystalMesh.instanceMatrix.needsUpdate = true; crystalMesh.computeBoundingSphere();
  treeMesh.instanceMatrix.needsUpdate = rockMesh.instanceMatrix.needsUpdate = true;
  treeMesh.computeBoundingSphere(); rockMesh.computeBoundingSphere();
}
placeAll();

// ---------------------------------------------------------------- controls
$('cMetal').onchange = (e) => { markers.visible = e.target.checked; };
// CSS2DRenderer only looks at each label's own visible flag (not its parent's) and rewrites
// style.display every frame, so the labels are hidden through label.visible
const showStarts = (on) => { startGroup.visible = on; startPins.forEach((p) => { p.label.visible = on; }); };
$('cStarts').onchange = (e) => showStarts(e.target.checked);
showStarts($('cStarts').checked);
$('cFeatures').onchange = (e) => { featureGroup.visible = e.target.checked; };
$('cWater').onchange = (e) => { water.visible = e.target.checked; };
$('cRotate').onchange = (e) => { controls.autoRotate = e.target.checked; };
$('cExag').oninput = (e) => { exag = +e.target.value; $('exagVal').textContent = exag.toFixed(1); placeAll(); };

// hover: metal spot value / geo vent
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tip = $('tip');
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  if (!markers.visible) { tip.style.display = 'none'; return; }
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects([mexMesh, ...geoMeshes], false)[0];
  if (!hit) { tip.style.display = 'none'; return; }
  tip.textContent = hit.object === mexMesh ? `Metal spot · ${data.mexes[hit.instanceId].worth.toFixed(1)}` : 'Geothermal vent';
  tip.style.display = 'block';
  tip.style.left = `${e.clientX - r.left + 14}px`; tip.style.top = `${e.clientY - r.top + 10}px`;
});
renderer.domElement.addEventListener('pointerleave', () => { tip.style.display = 'none'; });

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
renderer.setAnimationLoop(() => {
  if (view !== '3d') return;
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
});
