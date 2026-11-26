// Gulfside Spaceport - 3D view (Three.js). Reads Game.state, never changes it.
// Player input goes through the UI object (ui.js), which calls Game.act().
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MapControls } from 'three/addons/controls/MapControls.js';

const G = window.Game;
const { MAP, T } = G;
const MODEL_FILES = { rocket1: 'rocket', pad1: 'launch_pad', factory1: 'factory', hangar1: 'refurb_hangar', depot1: 'fuel_depot' };
// Models being made in the Blender environment. A key goes into READY once its GLB is in assets/models;
// until then the level-1 model (or a simple stand-in for the machines) is used.
const LATER = {
  pad2: 'launch_pad_2', pad3: 'launch_pad_3', factory2: 'factory_2', factory3: 'factory_3', hangar2: 'refurb_hangar_2',
  hangar3: 'refurb_hangar_3', depot2: 'fuel_depot_2', depot3: 'fuel_depot_3', rocket2: 'rocket_2', rocket3: 'rocket_3',
  loader: 'wheel_loader', dozer: 'bulldozer', excavator: 'excavator',
};
const READY = new Set(Object.keys(LATER));   // all handed over by the Blender session on 2026-11-24
// Where each model's origin sits relative to its footprint centre (metres, in the model's own frame).
const MODEL_OFFSET = { pad: [0, -4], factory: [0, 0], hangar: [0, 0], depot: [0, 0] };
const V = '12';

export async function init(container, UI) {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  container.appendChild(canvas);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#d3e2ea');
  scene.fog = new THREE.Fog('#d8e3e6', 1600, 3400);
  const camera = new THREE.PerspectiveCamera(18, 1, 10, 9000);

  const n = MAP.n, cell = MAP.cell, size = n * cell;
  const OX = MAP.ox, OZ = MAP.oz, CX = OX + size / 2, CZ = OZ + size / 2;

  // warm late-afternoon light, as in the reference: a golden sun fairly low in the west, soft sky fill
  scene.add(new THREE.HemisphereLight('#dbe9f5', '#6f8a4c', 1.05));
  const sunDir = new THREE.Vector3(-300, 330, 210).normalize();
  const sun = new THREE.DirectionalLight('#fff0d8', 2.8);
  sun.position.set(CX, 0, CZ).addScaledVector(sunDir, 900);
  sun.target.position.set(CX, 0, CZ);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera; sc.left = -520; sc.right = 520; sc.top = 520; sc.bottom = -520; sc.near = 200; sc.far = 1700;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.8;
  scene.add(sun, sun.target);

  // The opening view copies my coastline reference image (camera fitted to its plot outlines).
  const HOME = { target: new THREE.Vector3(151, 0, 27), dir: new THREE.Vector3(-729.1, 615.7, 1186.6).normalize(), dist: 1377 };
  camera.position.copy(HOME.target).addScaledVector(HOME.dir, HOME.dist);
  const controls = new MapControls(camera, canvas);
  controls.target.copy(HOME.target);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.minDistance = 140; controls.maxDistance = 1400;   // locked: the edge of the scenery stays out of sight
  // the camera angle is locked to the opening view's angle: the map can only be moved and zoomed
  controls.enableRotate = false;
  const HOME_POLAR = Math.acos(HOME.dir.y), HOME_AZ = Math.atan2(HOME.dir.x, HOME.dir.z);
  controls.minPolarAngle = controls.maxPolarAngle = HOME_POLAR;
  controls.minAzimuthAngle = controls.maxAzimuthAngle = HOME_AZ;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;

  const loader = new GLTFLoader();

  // Fine grass on top of the baked ground texture: world-space noise that darkens and lightens green areas in
  // little blades and clumps, fading out with distance so it never shimmers. Sand and water are left alone.
  function addGrassDetail(mat) {
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vGW;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float green = smoothstep(0.02, 0.12, c.g - max(c.r * 0.9, c.b * 1.1));
          vec2 p = vGW.xz;
          float blades = gn(p * vec2(2.6, 0.9)) * 0.5 + gn(p * vec2(0.9, 2.6)) * 0.5;
          float clumps = gn(p * 0.35) * 0.6 + gn(p * 0.11) * 0.4;
          float d = length(cameraPosition - vGW);
          float near = 1.0 - smoothstep(150.0, 700.0, d);
          float k = (blades - 0.5) * 0.34 * near + (clumps - 0.5) * 0.22;
          diffuseColor.rgb = mix(c, c * (1.0 + k) + vec3(0.02, 0.025, -0.01) * k, green);
        }`);
    };
    mat.needsUpdate = true;
  }

  // ------------------------------------------------ ground: made in Blender from the traced map (ground.glb)
  // two meshes: "ground" (the 900 m playable map) and "scenery" (3.6 km of land and sea around it)
  {
    const g = await loader.loadAsync(`assets/models/ground.glb?v=${V}`);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = true; o.material.roughness = 1; o.material.metalness = 0;
      if (o.name.startsWith('ground') || o.name.startsWith('scenery')) addGrassDetail(o.material);
      const t = o.material.map;   // clamp, or the texture edge blends with the opposite edge and shows a seam
      if (t) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); t.needsUpdate = true; }
      // the scenery runs on under the playable ground; push it back in depth so the ground always wins at the join
      if (o.name === 'scenery') { o.material.polygonOffset = true; o.material.polygonOffsetFactor = 6; o.material.polygonOffsetUnits = 24; }
    });
    scene.add(g.scene);
  }
  const SC = G.scenery;              // 10 m grid of the scenery
  const SOX = SC.originX, SOZ = SC.originZ, SSIZE = SC.n * SC.cell;

  // ------------------------------------------------ live water: shallow turquoise to deep blue, moving surf
  const tl = new THREE.TextureLoader();
  const [waterTex, waterOut] = await Promise.all([tl.loadAsync(`assets/map/water.png?v=${V}`), tl.loadAsync(`assets/map/water_outer.png?v=${V}`)]);
  waterTex.colorSpace = THREE.NoColorSpace; waterOut.colorSpace = THREE.NoColorSpace;
  const waterUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uData: { value: null }, uData2: { value: null }, uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2(OX, OZ) }, uSize: { value: size },
    uOrigin2: { value: new THREE.Vector2(SOX, SOZ) }, uSize2: { value: SSIZE },
    uSun: { value: sunDir.clone() }, uDeep: { value: new THREE.Color('#13589a') }, uShallow: { value: new THREE.Color('#2fb0c2') },
    uChannel: { value: new THREE.Color('#3f9cc4') }, uSky: { value: new THREE.Color('#d6e8f2') },
  }]);
  waterUniforms.uData.value = waterTex; waterUniforms.uData2.value = waterOut;
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms, transparent: true, depthWrite: false, fog: true,
    vertexShader: `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uData; uniform sampler2D uData2; uniform float uTime; uniform vec2 uOrigin; uniform float uSize; uniform vec3 uSun;
      uniform vec2 uOrigin2; uniform float uSize2;
      uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uChannel; uniform vec3 uSky;
      varying vec3 vW;
      #include <fog_pars_fragment>
      void main() {
        vec2 uv = vec2((vW.x - uOrigin.x) / uSize, 1.0 - (vW.z - uOrigin.y) / uSize);
        vec2 uv2 = vec2((vW.x - uOrigin2.x) / uSize2, 1.0 - (vW.z - uOrigin2.y) / uSize2);
        bool inOuter = uv2.x > 0.0 && uv2.y > 0.0 && uv2.x < 1.0 && uv2.y < 1.0;
        // sample both maps every time (no branch, so no mipmap seam) and fade from outer to inner over 20 m
        vec3 dIn = texture2D(uData, clamp(uv, 0.0, 1.0)).rgb;
        vec3 dOut = texture2D(uData2, clamp(uv2, 0.001, 0.999)).rgb;
        float edgeM = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) * uSize;
        vec3 d = mix(dOut, dIn, smoothstep(0.0, 20.0, edgeM));
        float depth = d.r, inland = d.g, shore = d.b;
        if (!inOuter) { if (depth < 0.05) discard; depth = 1.0; shore = 0.0; inland = 0.0; }
        else if (depth < 0.005 && inland < 0.05 && shore > 0.995) discard;   // dry land
        float t = uTime;
        // small waves for the light to play on
        vec2 p = vW.xz;
        float wx = sin(p.x * 0.11 + t * 1.1) * 0.6 + sin(p.y * 0.17 - t * 0.9) * 0.4 + sin((p.x + p.y) * 0.31 + t * 1.7) * 0.25;
        float wz = cos(p.y * 0.13 + t * 1.3) * 0.6 + cos(p.x * 0.19 - t * 0.8) * 0.4 + cos((p.x - p.y) * 0.27 + t * 1.5) * 0.25;
        vec3 nrm = normalize(vec3(wx * 0.06, 1.0, wz * 0.06));
        vec3 V = normalize(cameraPosition - vW);
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.75, depth));
        col = mix(col, uChannel, inland);
        float alpha = mix(0.55, 0.96, smoothstep(0.0, 0.35, depth));
        alpha = mix(alpha, 0.78, inland);
        float fres = pow(1.0 - max(dot(nrm, V), 0.0), 4.0);
        col = mix(col, uSky, fres * 0.12);
        float spec = pow(max(dot(nrm, normalize(uSun + V)), 0.0), 180.0) * 1.4;
        // surf: a bright line at the waterline and lines of foam rolling in
        float sea = 1.0 - inland;
        float edgeFoam = smoothstep(0.965, 0.995, shore) * sea;
        float wob = sin(p.x * 0.05 + p.y * 0.03) * 1.3 + sin(p.y * 0.08) * 0.8;
        float roll = smoothstep(0.94, 1.0, sin(shore * 30.0 - t * 1.4 + wob)) * smoothstep(0.6, 0.85, shore) * (1.0 - smoothstep(0.95, 0.99, shore)) * sea;
        float foam = clamp(edgeFoam * 0.95 + roll * 0.9, 0.0, 1.0);
        col = mix(col, vec3(0.97, 0.98, 0.98), foam);
        alpha = max(alpha, foam * 0.95);
        gl_FragColor = vec4(col + spec * (1.0 - foam), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(CX, -0.3, CZ);
  water.renderOrder = 1;
  scene.add(water);

  // ------------------------------------------------ bushes, shrubs, small trees and reeds (bushes.glb, made in Blender)
  // Each kind is a group of coloured parts (leaves, trunk...); every part becomes one instanced mesh.
  // Wetland gets reeds and low scrub; dry land gets rounder bushes and trees.
  const bush = { items: [] };   // { mesh, index, cell, matrix }
  {
    const g = await loader.loadAsync(`assets/models/bushes.glb?v=${V}`);
    const kinds = {};   // kind name -> its meshes
    for (const k of g.scene.children) {
      const parts = [];
      k.traverse((o) => { if (o.isMesh) parts.push(o); });
      if (parts.length) kinds[k.name] = parts;
    }
    const MIX = {
      [T.MARSH]: [['reeds_tall', 3], ['reeds_short', 3], ['scrub_low', 3], ['bush_round', 1]],
      [T.GRASS]: [['bush_cluster', 4], ['bush_round', 4], ['scrub_low', 2], ['shrub_tall', 2], ['tree_small', 1.2], ['tree_wide', 0.8]],
      [T.BEACH]: [['scrub_low', 1]],
    };
    const counts = {}, plan = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = (t) => {
      const list = MIX[t]; if (!list) return null;
      const total = list.reduce((a, [, w]) => a + w, 0); let x = rnd() * total;
      for (const [k, w] of list) { x -= w; if (x <= 0) return kinds[k] ? k : null; }
      return null;
    };
    const place = (x, z, t, cellIdx) => {
      const want = t === T.MARSH ? 0.6 : t === T.GRASS ? 0.16 : t === T.BEACH ? 0.03 : 0;
      if (rnd() > want) return;
      const k = pick(t); if (!k) return;
      // the playable map and the far scenery get separate meshes: only the near ones cast shadows
      const key = k + (cellIdx >= 0 ? '|near' : '|far');
      plan.push({ k: key, kind: k, x, z, s: 0.75 + rnd() * 0.6, a: rnd() * 6.28, cell: cellIdx });
      counts[key] = (counts[key] || 0) + 1;
    };
    for (let i = 0; i < 60000 && plan.length < 3600; i++) {        // playable map, 5 m cells
      const cx = Math.floor(rnd() * n), cz = Math.floor(rnd() * n), id = cz * n + cx;
      if (G.isHome[id] || G.fixedRoad[id]) continue;
      place(OX + (cx + rnd()) * cell, OZ + (cz + rnd()) * cell, G.terrain[id], id);
    }
    for (let i = 0; i < 600000 && plan.length < 9000; i++) {      // scenery around it, 10 m cells
      const cx = Math.floor(rnd() * SC.n), cz = Math.floor(rnd() * SC.n);
      const x = SOX + (cx + rnd()) * SC.cell, z = SOZ + (cz + rnd()) * SC.cell;
      if (x >= OX && x < OX + size && z >= OZ && z < OZ + size) continue;
      // as dense as the playable map within 500 m of it (the camera can see that far), sparser beyond
      const out = Math.max(OX - x, x - (OX + size), OZ - z, z - (OZ + size));
      if (out > 500 && rnd() > 0.3) continue;
      place(x, z, SC.terrain.charCodeAt(cz * SC.n + cx) - 48, -1);
    }
    const meshes = {}, used = {};
    for (const k of Object.keys(counts)) {
      const near = k.endsWith('|near');
      meshes[k] = kinds[k.split('|')[0]].map((src) => {
        const m = new THREE.InstancedMesh(src.geometry, src.material, counts[k]);
        m.castShadow = near; m.receiveShadow = near; scene.add(m);
        return m;
      });
      used[k] = 0;
    }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const it of plan) {
      pv.set(it.x, 0, it.z); q.setFromAxisAngle(up, it.a); sv.setScalar(it.s);
      mtx.compose(pv, q, sv);
      const idx = used[it.k]++, copy = mtx.clone();
      for (const m of meshes[it.k]) { m.setMatrixAt(idx, copy); bush.items.push({ mesh: m, index: idx, cell: it.cell, matrix: copy }); }
    }
  }
  // ------------------------------------------------ grass tufts (grass_tufts.glb): dense little clumps over the playable map
  {
    const g = await loader.loadAsync(`assets/models/grass_tufts.glb?v=${V}`);
    const kinds = [];
    g.scene.traverse((o) => { if (o.isMesh) kinds.push(o); });
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const plan = kinds.map(() => []);
    // the band round the playable map, from the 10 m scenery grid
    let band = 0;
    for (let i = 0; i < 300000 && band < 9000; i++) {
      const x = OX - 400 + rnd() * (size + 800), z = OZ - 400 + rnd() * (size + 800);
      if (x >= OX && x < OX + size && z >= OZ && z < OZ + size) continue;
      const sx = Math.floor((x - SOX) / SC.cell), sz = Math.floor((z - SOZ) / SC.cell);
      const t = SC.terrain.charCodeAt(sz * SC.n + sx) - 48;
      if (t !== T.GRASS && t !== T.MARSH) continue;
      plan[Math.floor(rnd() * kinds.length)].push({ x, z, s: 0.8 + rnd() * 0.9, a: rnd() * 6.28, cell: -1 });
      band++;
    }
    for (let i = 0; i < 200000 && plan.reduce((a, l) => a + l.length, 0) < 22000 + band; i++) {
      const cx = Math.floor(rnd() * n), cz = Math.floor(rnd() * n), id = cz * n + cx, t = G.terrain[id];
      if (G.isHome[id] || G.fixedRoad[id] || (t !== T.GRASS && t !== T.MARSH)) continue;
      plan[Math.floor(rnd() * kinds.length)].push({ x: OX + (cx + rnd()) * cell, z: OZ + (cz + rnd()) * cell, s: 0.8 + rnd() * 0.9, a: rnd() * 6.28, cell: id });
    }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    kinds.forEach((src, k) => {
      if (!plan[k].length) return;
      const m = new THREE.InstancedMesh(src.geometry, src.material, plan[k].length);
      m.receiveShadow = true; scene.add(m);
      plan[k].forEach((it, idx) => {
        pv.set(it.x, 0, it.z); q.setFromAxisAngle(up, it.a); sv.setScalar(it.s);
        mtx.compose(pv, q, sv); m.setMatrixAt(idx, mtx);
        bush.items.push({ mesh: m, index: idx, cell: it.cell, matrix: mtx.clone() });
      });
    });
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function syncBushes() {
    const clear = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) if (G.roads[i] || (G.cleared[i] && G.buildable(i))) clear[i] = 1;
    for (const b of G.state.buildings) {
      const f = G.footprint(b.type, b.rot);
      for (let z = b.cz - 1; z <= b.cz + f.d; z++) for (let x = b.cx - 1; x <= b.cx + f.w; x++) if (x >= 0 && z >= 0 && x < n && z < n) clear[z * n + x] = 1;
    }
    const touched = new Set();
    for (const it of bush.items) { it.mesh.setMatrixAt(it.index, it.cell >= 0 && clear[it.cell] ? zero : it.matrix); touched.add(it.mesh); }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------ owned land: a white kerb round its edge
  const landGroup = new THREE.Group(); scene.add(landGroup);
  const kerbMat = new THREE.MeshLambertMaterial({ color: '#f4f1ea' });
  const pipeGroup = new THREE.Group(); scene.add(pipeGroup);
  const pipeMat = new THREE.MeshLambertMaterial({ color: '#a3a9af' });
  function buildPipes() {
    pipeGroup.clear();
    for (const d of G.state.buildings) {
      if (d.type !== 'depot') continue;
      const p = G.depotPad(d); if (!p) continue;
      const [dx, dz] = G.centre(d), [px, pz] = G.centre(p);
      const fd = G.footprint(d.type, d.rot), fp = G.footprint(p.type, p.rot);
      // from the depot's edge to the pad's edge, in an L along the ground on small supports
      const clampTo = (v, c, half) => Math.max(c - half, Math.min(c + half, v));
      const a = new THREE.Vector3(clampTo(px, dx, fd.w * cell / 2), 0.9, clampTo(pz, dz, fd.d * cell / 2));
      const b = new THREE.Vector3(clampTo(dx, px, fp.w * cell / 2 - 2), 0.9, clampTo(dz, pz, fp.d * cell / 2 - 2));
      const mid = new THREE.Vector3(b.x, 0.9, a.z);
      for (const [u, v] of [[a, mid], [mid, b]]) {
        const len = u.distanceTo(v); if (len < 0.5) continue;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, len, 10), pipeMat);
        m.position.copy(u).add(v).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().sub(u).normalize());
        m.castShadow = true; pipeGroup.add(m);
        for (let t = 2; t < len; t += 6) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 0.4), pipeMat);
          s.position.copy(u).lerp(v, t / len).setY(0.45); pipeGroup.add(s);
        }
      }
    }
  }
  function buildLand() {
    landGroup.clear();
    const own = G.owned, isOwn = (x, z) => x >= 0 && z >= 0 && x < n && z < n && own[z * n + x] === 1;
    const kerb = (x0, z0, x1, z1) => {
      const k = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.7, 0.28, Math.abs(z1 - z0) + 0.7), kerbMat);
      k.position.set((x0 + x1) / 2, 0.08, (z0 + z1) / 2); k.receiveShadow = true; landGroup.add(k);
    };
    // horizontal edges (between rows), merged into runs
    for (let z = 0; z <= n; z++) {
      let run = -1;
      for (let x = 0; x <= n; x++) {
        const edge = x < n && isOwn(x, z) !== isOwn(x, z - 1);
        if (edge && run < 0) run = x;
        if (!edge && run >= 0) { kerb(OX + run * cell, OZ + z * cell, OX + x * cell, OZ + z * cell); run = -1; }
      }
    }
    for (let x = 0; x <= n; x++) {
      let run = -1;
      for (let z = 0; z <= n; z++) {
        const edge = z < n && isOwn(x, z) !== isOwn(x - 1, z);
        if (edge && run < 0) run = z;
        if (!edge && run >= 0) { kerb(OX + x * cell, OZ + run * cell, OX + x * cell, OZ + z * cell); run = -1; }
      }
    }
  }

  // ------------------------------------------------ cleared land: a mown-lawn tint where the machines have been
  const lawnData = new Uint8Array(n * n * 4);
  const lawnTex = new THREE.DataTexture(lawnData, n, n);
  lawnTex.magFilter = THREE.LinearFilter; lawnTex.minFilter = THREE.LinearFilter; lawnTex.needsUpdate = true;
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
    new THREE.MeshLambertMaterial({ color: '#a6bf5f', transparent: true, alphaMap: lawnTex, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  lawn.rotation.x = -Math.PI / 2; lawn.position.set(CX, 0.04, CZ); lawn.receiveShadow = true;
  scene.add(lawn);
  function updateLawn() {
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const i = cz * n + cx, row = n - 1 - cz;   // texture row 0 is the south edge
      lawnData[(row * n + cx) * 4 + 1] = G.cleared[i] && !G.isHome[i] && G.buildable(i) ? 215 : 0;
    }
    lawnTex.needsUpdate = true;
  }

  // ------------------------------------------------ roads
  const roadMat = new THREE.MeshLambertMaterial({ color: '#62666b' });
  const roadMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(cell, 0.16, cell), roadMat, n * n);
  roadMesh.receiveShadow = true; roadMesh.count = 0;
  scene.add(roadMesh);
  function buildRoads() {
    const r = G.roads, m = new THREE.Matrix4(); let k = 0;
    for (let i = 0; i < r.length; i++) if (r[i] === 1) {   // 2 = the main road, already painted in the ground
      const cx = i % n, cz = (i / n) | 0;
      m.makeTranslation(OX + (cx + 0.5) * cell, 0.05, OZ + (cz + 0.5) * cell);
      roadMesh.setMatrixAt(k++, m);
    }
    roadMesh.count = k; roadMesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------ models
  const models = {};
  const files = { ...MODEL_FILES };
  for (const k of READY) files[k] = LATER[k];
  await Promise.all(Object.entries(files).map(async ([key, file]) => {
    const g = await loader.loadAsync(`assets/models/${file}.glb?v=${V}`);
    g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    models[key] = g.scene;
  }));

  // the model for a building or rocket level (falls back to level 1 until the new model is ready)
  const modelFor = (type, level) => models[type + level] || models[type + '1'];
  const placeRoot = (type, level = 1) => {
    const root = new THREE.Group();
    const model = modelFor(type, level).clone(true);
    const off = MODEL_OFFSET[type];
    model.position.set(off[0], 0, off[1]);
    root.add(model);
    root.userData.model = model;
    return root;
  };
  function setPose(root, b) {
    const [x, z] = G.centre(b);
    root.position.set(x, 0, z);
    root.rotation.y = b.rot * Math.PI / 2;
  }

  // buildings
  const bObjs = new Map();
  const pickables = [];
  const scaffoldMat = new THREE.MeshBasicMaterial({ color: '#f1be2a', wireframe: true, transparent: true, opacity: 0.55 });
  function syncBuildings() {
    const seen = new Set();
    for (const b of G.state.buildings) {
      seen.add(b.id);
      let o = bObjs.get(b.id);
      if (o && o.userData.level !== b.level) { scene.remove(o); pickables.splice(pickables.indexOf(o), 1); o = null; }
      if (!o) {
        o = placeRoot(b.type, b.level);
        o.userData.level = b.level;
        o.userData.id = b.id;
        o.traverse((m) => { if (m.isMesh) m.userData.bid = b.id; });
        const f = G.TYPES[b.type];
        const sc = new THREE.Mesh(new THREE.BoxGeometry(f.w * cell, 1, f.d * cell, f.w, 4, f.d), scaffoldMat);
        o.add(sc); o.userData.scaffold = sc;
        scene.add(o); bObjs.set(b.id, o); pickables.push(o);
      }
      setPose(o, b);
    }
    for (const [id, o] of bObjs) if (!seen.has(id)) { scene.remove(o); bObjs.delete(id); pickables.splice(pickables.indexOf(o), 1); }
  }
  function animateBuildings() {
    for (const b of G.state.buildings) {
      const o = bObjs.get(b.id); if (!o) continue;
      const full = G.TYPES[b.type].build * (b.up || 1);
      const k = b.build > 0 ? 1 - b.build / full : 1;
      // a new building rises out of the ground; an upgrade keeps the building and wraps it in scaffolding
      o.userData.model.scale.y = b.build > 0 && !b.up ? Math.max(0.04, k) : 1;
      const sc = o.userData.scaffold;
      sc.visible = b.build > 0;
      if (sc.visible) { const h = b.up ? 20 + 2 * Math.sin(k * 40) : 4 + 14 * Math.min(1, k * 1.3); sc.scale.y = h; sc.position.y = h / 2; }
    }
  }
  // world position of the rocket mount on a pad
  const tmpV = new THREE.Vector3();
  function padSocket(padId, out) {
    const o = bObjs.get(padId); if (!o) return null;
    const s = o.userData.socket || (o.userData.socket = o.getObjectByName('socket_rocket'));
    if (!s) return o.getWorldPosition(out).setY(4.4);
    return s.getWorldPosition(out);
  }
  function doorWorld(b, out) {
    const [dx, dz] = G.doorCell(b);
    return out.set(OX + (dx + 0.5) * cell, 0, OZ + (dz + 0.5) * cell);
  }

  // ------------------------------------------------ rockets
  const rObjs = new Map();
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameCore = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const smokeMat = new THREE.MeshLambertMaterial({ color: '#f2f0ec', transparent: true, opacity: 0.6, depthWrite: false });
  const truckMat = new THREE.MeshLambertMaterial({ color: '#f1be2a' });
  const truckDark = new THREE.MeshLambertMaterial({ color: '#3a3d42' });
  const STAND_IN = { 2: [1.35, 1.1, 1.35], 3: [1.5, 1.6, 1.5] };   // stand-in scale until rocket_2 / rocket_3 arrive
  function rocketModel(level) {
    const m = modelFor('rocket', level).clone(true);
    if (!models['rocket' + level] && STAND_IN[level]) m.scale.set(...STAND_IN[level]);
    return m;
  }
  function makeRocket(level) {
    const g = new THREE.Group();
    const upright = rocketModel(level);
    g.add(upright);
    const len = new THREE.Box3().setFromObject(upright).getSize(new THREE.Vector3()).y;
    const flame = new THREE.Group();
    const f1 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 14, 14, 1, true), flameMat); f1.rotation.x = Math.PI; f1.position.y = -7;
    const f2 = new THREE.Mesh(new THREE.ConeGeometry(1.2, 8, 12, 1, true), flameCore); f2.rotation.x = Math.PI; f2.position.y = -4;
    flame.add(f1, f2); flame.scale.setScalar(level === 1 ? 1 : 1.6); upright.add(flame);
    // transporter for moving a rocket lying down
    const lying = new THREE.Group();
    const body = rocketModel(level);
    body.rotation.x = Math.PI / 2; body.position.set(0, 3.8, -len / 2);
    const bedLen = Math.max(30, len * 0.8);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1, bedLen), truckMat); bed.position.set(0, 1.2, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), truckMat); cab.position.set(0, 2.2, bedLen / 2 + 2.5);
    lying.add(body, bed, cab);
    for (let z = -bedLen / 2 + 2; z <= bedLen / 2 + 3; z += 8) for (const x of [-1.9, 1.9]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.7, 10), truckDark);
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.8, z); lying.add(w);
    }
    lying.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(lying);
    const smoke = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), smokeMat);
      p.userData.a = (i / 10) * Math.PI * 2; smoke.add(p);
    }
    g.add(smoke);
    const named = (root, test) => { const out = []; root.traverse((o) => { if (test(o.name)) out.push(o); }); return out; };
    const isLeg = (nm) => nm.startsWith('leg_') && !nm.includes('hinge');
    const isUpper = (nm) => nm === 'rocket_upper' || nm === 'upper' || nm === 'ship';
    g.userData = { level, upright, lying, body, flame, smoke, legs: named(upright, isLeg), upper: named(upright, isUpper), lyingUpper: named(body, isUpper) };
    scene.add(g);
    return g;
  }
  const ease = (t) => t * t * (3 - 2 * t);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3();
  function syncRockets(time) {
    const S = G.state, tc = G.CONFIG.t;
    const seen = new Set();
    for (const r of S.rockets) {
      seen.add(r.id);
      let g = rObjs.get(r.id);
      if (g && g.userData.level !== S.rocketLevel) { scene.remove(g); g = null; }
      if (!g) { g = makeRocket(S.rocketLevel); rObjs.set(r.id, g); }
      const u = g.userData;
      let showUp = false, showLying = false, flame = 0, legs = 0, upper = true, smoke = 0;
      if (r.st === 'toPad' || r.st === 'toHangar' || r.st === 'toStore') {
        const from = G.byId(r.from), to = G.byId(r.st === 'toPad' ? r.pad : r.dest);
        if (from && to) {
          // follow the road route door to door (straight line only if there is no route)
          const key = `${r.from}>${to.id}@${G.layoutVersion}`;
          if (!u.trip || u.trip.key !== key) {
            const cells = G.route(r.from, to.id);
            const pts = cells && cells.length > 1 ? cells.map((i) => cellWorld(i, new THREE.Vector3())) : [doorWorld(from, new THREE.Vector3()), doorWorld(to, new THREE.Vector3())];
            const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
            u.trip = { key, pts, cum, len: cum[cum.length - 1] || 1 };
          }
          const tr = u.trip, d = ease(1 - r.tm / tc.move) * tr.len;
          let i = 1; while (i < tr.pts.length - 1 && tr.cum[i] < d) i++;
          const a = tr.pts[i - 1], bb = tr.pts[i], seg = (tr.cum[i] - tr.cum[i - 1]) || 1;
          g.position.lerpVectors(a, bb, Math.min(1, Math.max(0, (d - tr.cum[i - 1]) / seg)));
          // look a little ahead so the truck turns smoothly
          const ahead = tr.pts[Math.min(tr.pts.length - 1, i + 2)];
          if (ahead.distanceToSquared(g.position) > 1) g.rotation.set(0, Math.atan2(ahead.x - g.position.x, ahead.z - g.position.z), 0);
          showLying = true;
          for (const o of u.lyingUpper) o.visible = r.st === 'toPad';   // after a flight only the booster comes back
        }
      } else if (['fueling', 'countdown', 'ascent', 'return', 'landed'].includes(r.st)) {
        if (padSocket(r.pad, P)) {
          g.position.copy(P); g.rotation.set(0, 0, 0);
          showUp = true;
          if (r.st === 'countdown') { smoke = 0.3 + 0.7 * (1 - r.tm / tc.count); }
          if (r.st === 'ascent') {
            const t = tc.ascent - r.tm;
            g.position.y += 1.6 * t * t + 2 * t;
            flame = 1; smoke = Math.max(0, 1 - t / 5);
          }
          if (r.st === 'return') {
            const k = r.tm / tc.ret; // 1 -> 0
            const h = 700 * Math.pow(k, 1.8);
            g.position.y += h + 0.4 * (1 - k);
            upper = false; legs = Math.min(1, Math.max(0, (0.3 - k) / 0.2));
            flame = k < 0.35 ? 0.7 : 0;
            smoke = k < 0.1 ? 0.5 : 0;
          }
          if (r.st === 'landed') { upper = false; legs = 1; g.position.y += 0.4; }
        }
      }
      g.visible = showUp || showLying;
      u.upright.visible = showUp; u.lying.visible = showLying;
      for (const o of u.upper) o.visible = upper;
      for (const l of u.legs) if (l) l.rotation.x = -2.0 * legs;
      u.flame.visible = flame > 0;
      if (flame) { const s = 0.85 + 0.15 * Math.sin(time * 40 + r.id); u.flame.scale.set(s, flame * (0.9 + 0.2 * Math.sin(time * 23)), s); }
      u.smoke.visible = smoke > 0 && showUp;
      if (u.smoke.visible) {
        const base = padSocket(r.pad, A) ? A.y : 4.4;
        u.smoke.position.set(0, base - g.position.y - 2, 0);
        u.smoke.children.forEach((p, i) => {
          const a = p.userData.a + time * 0.4, rad = 6 + 10 * smoke + (i % 3) * 3;
          p.position.set(Math.cos(a) * rad, 2 + (i % 4), Math.sin(a) * rad);
          p.scale.setScalar(3 + 5 * smoke);
        });
      }
    }
    for (const [id, g] of rObjs) if (!seen.has(id)) { scene.remove(g); rObjs.delete(id); }
  }

  // ------------------------------------------------ land-clearing machines (bulldozer, wheel loader, excavator)
  const yellow = new THREE.MeshLambertMaterial({ color: '#f1be2a' }), cream = new THREE.MeshLambertMaterial({ color: '#e8e1cf' });
  const dark = new THREE.MeshLambertMaterial({ color: '#4c5560' }), glassM = new THREE.MeshLambertMaterial({ color: '#7fb0c8' });
  const dustMat = new THREE.MeshLambertMaterial({ color: '#c8b48a', transparent: true, opacity: 0.45, depthWrite: false });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m; };
  // simple stand-ins in the reference colours, with the same part names the Blender models use
  function standIn(kind) {
    const g = new THREE.Group();
    const cabin = (z) => { g.add(box(2.2, 2, 2.2, cream, 0, 3.4, z), box(2.0, 1.2, 2.25, glassM, 0, 3.5, z), box(0.8, 0.3, 0.8, yellow, 0, 4.55, z)); };
    if (kind === 'dozer') {
      g.add(box(1.1, 1.3, 5.5, dark, -1.4, 0.65, 0), box(1.1, 1.3, 5.5, dark, 1.4, 0.65, 0), box(2.6, 1.4, 4.4, yellow, 0, 1.7, -0.2));
      cabin(-0.6);
      const blade = new THREE.Group(); blade.name = 'blade'; blade.add(box(4.2, 1.5, 0.4, yellow, 0, 0.75, 0)); blade.position.set(0, 0, 3.6); g.add(blade);
    } else if (kind === 'loader') {
      for (const x of [-1.5, 1.5]) for (const z of [-1.6, 1.6]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.8, 12), dark); w.rotation.z = Math.PI / 2; w.position.set(x, 0.9, z); w.castShadow = true; g.add(w); }
      g.add(box(2.2, 1.3, 5, yellow, 0, 1.6, -0.3)); cabin(-0.9);
      const arms = new THREE.Group(); arms.name = 'loader_arms'; arms.position.set(0, 2.2, 1.0);
      arms.add(box(0.35, 0.35, 3, yellow, -0.9, 0, 1.4), box(0.35, 0.35, 3, yellow, 0.9, 0, 1.4));
      const bucket = new THREE.Group(); bucket.name = 'bucket'; bucket.position.set(0, -0.6, 3); bucket.add(box(3, 1.1, 1.0, dark, 0, -0.3, 0.2));
      arms.add(bucket); g.add(arms);
    } else {
      g.add(box(1.0, 1.0, 5, dark, -1.4, 0.5, 0), box(1.0, 1.0, 5, dark, 1.4, 0.5, 0));
      const upper = new THREE.Group(); upper.name = 'upper'; upper.position.y = 1.0; g.add(upper);
      upper.add(box(3, 1.4, 3.6, cream, 0, 0.9, -0.4), box(2.0, 1.8, 2.0, cream, -0.5, 2.4, 0.4), box(1.8, 1.1, 2.05, glassM, -0.5, 2.5, 0.4));
      const boom = new THREE.Group(); boom.name = 'boom'; boom.position.set(0.8, 1.6, 1.0); boom.rotation.x = -0.7; upper.add(boom);
      boom.add(box(0.5, 0.5, 5, yellow, 0, 0, 2.5));
      const stick = new THREE.Group(); stick.name = 'stick'; stick.position.set(0, 0, 5); stick.rotation.x = 1.6; boom.add(stick);
      stick.add(box(0.4, 0.4, 3.5, yellow, 0, 0, 1.75));
      const bucket = new THREE.Group(); bucket.name = 'bucket'; bucket.position.set(0, 0, 3.5); stick.add(bucket); bucket.add(box(1.2, 0.9, 0.9, dark, 0, -0.3, 0.3));
    }
    return g;
  }
  const machine = (kind) => {
    if (!models[kind]) return standIn(kind);
    const m = models[kind].clone(true);
    m.traverse((o) => { delete o.userData.rest; });
    return m;
  };
  const crews = new Map();   // land job index -> group of machines
  function cellWorld(i, out) { return out.set(OX + ((i % n) + 0.5) * cell, 0, OZ + (((i / n) | 0) + 0.5) * cell); }
  function syncCrews(time) {
    const jobs = G.state.land;
    jobs.forEach((job, ji) => {
      let c = crews.get(ji);
      if (job.done || !job.cells.length) { if (c) { scene.remove(c); crews.delete(ji); } return; }
      if (!c) {
        c = new THREE.Group();
        const parts = {};
        for (const kind of ['dozer', 'loader', 'excavator']) { const m = machine(kind); parts[kind] = m; c.add(m); }
        const dust = new THREE.Group();
        for (let i = 0; i < 6; i++) { const d = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), dustMat); dust.add(d); }
        c.add(dust); parts.dust = dust;
        c.userData = parts; scene.add(c); crews.set(ji, c);
      }
      const u = c.userData, L = job.cells.length, f = Math.min(L - 1, (job.t / job.dur) * L);
      const at = (k, obj) => {   // stand a machine on the clearing line at position k, facing along it
        const k0 = Math.max(0, Math.min(L - 1, Math.floor(k))), k1 = Math.min(L - 1, k0 + 1);
        cellWorld(job.cells[k0], A); cellWorld(job.cells[k1], B);
        obj.position.lerpVectors(A, B, k - k0);
        if (A.distanceToSquared(B) > 1) obj.rotation.y = Math.atan2(B.x - A.x, B.z - A.z);
      };
      at(f, u.dozer);
      at(Math.max(0, f - 6), u.loader);
      cellWorld(job.cells[0], A); u.excavator.position.copy(A).add(new THREE.Vector3(-6, 0, -6));
      // move each part relative to the pose it was modelled in
      const part = (root, name) => { const o = root.getObjectByName(name); if (o && !o.userData.rest) o.userData.rest = { rx: o.rotation.x, ry: o.rotation.y, py: o.position.y }; return o; };
      const blade = part(u.dozer, 'blade'); if (blade) blade.position.y = blade.userData.rest.py + 0.15 * Math.abs(Math.sin(time * 3));
      const arms = part(u.loader, 'loader_arms'); if (arms) arms.rotation.x = arms.userData.rest.rx - 0.35 * (0.5 + 0.5 * Math.sin(time * 1.4));
      const lb = part(u.loader, 'bucket'); if (lb) lb.rotation.x = lb.userData.rest.rx + 0.3 * Math.sin(time * 1.4);
      const up = part(u.excavator, 'upper'); if (up) up.rotation.y = up.userData.rest.ry + Math.sin(time * 0.7) * 1.3;
      const boom = part(u.excavator, 'boom'); if (boom) boom.rotation.x = boom.userData.rest.rx + 0.2 * Math.sin(time * 1.1);
      const stick = part(u.excavator, 'stick'); if (stick) stick.rotation.x = stick.userData.rest.rx + 0.3 * Math.sin(time * 1.1 + 1);
      u.dust.position.copy(u.dozer.position);
      u.dust.children.forEach((d, i) => {
        const a = time * 1.5 + i; d.position.set(Math.cos(a) * (2 + i % 3), 0.8 + ((time * 0.8 + i * 0.3) % 2), Math.sin(a) * (2 + i % 3));
        d.scale.setScalar(0.8 + ((time + i) % 1.5));
      });
    });
    for (const [ji, c] of crews) if (!jobs[ji] || jobs[ji].done) { scene.remove(c); crews.delete(ji); }
  }

  // ------------------------------------------------ ghost for placing and moving
  const ghost = new THREE.Group(); scene.add(ghost);
  const ghostOk = new THREE.MeshBasicMaterial({ color: '#58d26b', transparent: true, opacity: 0.45, depthWrite: false });
  const ghostBad = new THREE.MeshBasicMaterial({ color: '#e5533d', transparent: true, opacity: 0.45, depthWrite: false });
  const padOk = new THREE.MeshBasicMaterial({ color: '#58d26b', transparent: true, opacity: 0.35, depthWrite: false });
  const padBad = new THREE.MeshBasicMaterial({ color: '#e5533d', transparent: true, opacity: 0.35, depthWrite: false });
  let ghostType = null, ghostObj = null, ghostFoot = null;
  const zoneMat = new THREE.MeshBasicMaterial({ color: '#58d26b', transparent: true, opacity: 0.16, depthWrite: false });
  const zones = new THREE.Group(); scene.add(zones);
  let zoneKey = '';
  function syncZones(g) {
    const key = g && g.type === 'depot' ? 'depot@' + G.layoutVersion : '';
    if (key === zoneKey) return;
    zoneKey = key; zones.clear();
    if (!key) return;
    const R = G.CONFIG.depotRange;
    for (const p of G.state.buildings) {
      if (p.type !== 'pad') continue;
      const [x, z] = G.centre(p), f = G.footprint(p.type, p.rot);
      const w = f.w * cell, d = f.d * cell;
      const shape = new THREE.Shape();   // the pad's outline grown by the range, with rounded corners
      shape.moveTo(-w / 2, -d / 2 - R); shape.lineTo(w / 2, -d / 2 - R);
      shape.absarc(w / 2, -d / 2, R, -Math.PI / 2, 0); shape.lineTo(w / 2 + R, d / 2);
      shape.absarc(w / 2, d / 2, R, 0, Math.PI / 2); shape.lineTo(-w / 2, d / 2 + R);
      shape.absarc(-w / 2, d / 2, R, Math.PI / 2, Math.PI); shape.lineTo(-w / 2 - R, -d / 2);
      shape.absarc(-w / 2, -d / 2, R, Math.PI, Math.PI * 1.5);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 12), zoneMat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.3, z); zones.add(m);
    }
  }
  function syncGhost() {
    const g = UI.ghost(); // {type, cx, cz, rot, ok} or null
    syncZones(g);
    if (!g) { ghost.visible = false; return; }
    if (ghostType !== g.type) {
      ghost.clear();
      ghostObj = placeRoot(g.type);
      ghostFoot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), padOk); ghostFoot.rotation.x = -Math.PI / 2;
      ghost.add(ghostObj, ghostFoot);
      ghostType = g.type;
    }
    ghost.visible = true;
    const mat = g.ok ? ghostOk : ghostBad;
    ghostObj.traverse((m) => { if (m.isMesh) m.material = mat; });
    const f = G.footprint(g.type, g.rot);
    const [x, z] = G.centre({ type: g.type, cx: g.cx, cz: g.cz, rot: g.rot });
    ghostObj.position.set(x, 0.1, z); ghostObj.rotation.y = g.rot * Math.PI / 2;
    ghostFoot.material = g.ok ? padOk : padBad;
    ghostFoot.scale.set(f.w * cell, f.d * cell, 1); ghostFoot.position.set(x, 0.35, z);
  }

  // selection ring
  const selMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false });
  const selRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64), selMat);
  selRing.rotation.x = -Math.PI / 2; scene.add(selRing);
  function syncSelection(time) {
    const b = UI.selected ? G.byId(UI.selected) : null;
    selRing.visible = !!b && !UI.mode;
    if (!selRing.visible) return;
    const f = G.footprint(b.type, b.rot), [x, z] = G.centre(b);
    const r = Math.hypot(f.w, f.d) * cell * 0.55;
    selRing.position.set(x, 0.4, z); selRing.scale.setScalar(r * (1 + 0.02 * Math.sin(time * 4)));
  }

  // ------------------------------------------------ input
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let down = null;
  function pointer(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.ray.intersectPlane(groundPlane, new THREE.Vector3());
    return hit;
  }
  let trace = null;   // {cx0, cz0, cx1, cz1} while tracing land
  canvas.addEventListener('pointermove', (e) => {
    const hit = pointer(e); if (!hit) return;
    const [cx, cz] = G.worldToCell(hit.x, hit.z);
    UI.hover(cx, cz, hit.x, hit.z);
    if (trace) { trace.cx1 = cx; trace.cz1 = cz; landLabel(e, UI.landDrag(trace)); }
  });
  // in land mode a left-drag traces a box instead of moving the map (capture runs before the map controls)
  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !UI.mode || UI.mode.kind !== 'land' || e.target !== canvas) return;
    const hit = pointer(e); if (!hit) return;
    const [cx, cz] = G.worldToCell(hit.x, hit.z);
    trace = { cx0: cx, cz0: cz, cx1: cx, cz1: cz };
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    landLabel(e, UI.landDrag(trace));
  }, true);
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (trace && e.button === 0) {
      const t = trace; trace = null; controls.enabled = true; down = null;
      landLabel(null, null);
      UI.landDone(t);
      return;
    }
    if (e.button !== 0 || !down) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
    if (moved > 6) return;
    const hit = pointer(e); if (!hit) return;
    let bid = 0;
    if (!UI.mode) {
      const hits = ray.intersectObjects(pickables, true);
      for (const h of hits) { let o = h.object; while (o && !o.userData.bid) o = o.parent; if (o) { bid = o.userData.bid; break; } }
    }
    const [cx, cz] = G.worldToCell(hit.x, hit.z);
    UI.click(cx, cz, bid, hit.x, hit.z);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // camera fly
  let fly = null;
  function flyTo(x, z, dist) {
    const off = camera.position.clone().sub(controls.target);
    const d = dist || off.length();
    fly = { t: 0, fromT: controls.target.clone(), toT: new THREE.Vector3(x, 0, z), fromD: off.length(), toD: d, dir: off.normalize() };
  }
  function updateFly(dt) {
    if (!fly) return;
    fly.t = Math.min(1, fly.t + dt / 1.1);
    const k = ease(fly.t);
    controls.target.lerpVectors(fly.fromT, fly.toT, k);
    const d = fly.fromD + (fly.toD - fly.fromD) * k;
    const dir = fly.toDir ? fly.dir.clone().lerp(fly.toDir, k).normalize() : fly.dir;
    camera.position.copy(controls.target).addScaledVector(dir, d);
    if (fly.t >= 1) fly = null;
  }
  // keep the camera over the map
  function clampTarget() {
    controls.target.x = Math.max(OX + 150, Math.min(OX + size - 150, controls.target.x));
    controls.target.z = Math.max(OZ + 150, Math.min(OZ + size - 150, controls.target.z));
    controls.target.y = 0;
  }

  // ------------------------------------------------ land tracing preview: a box on the ground and a price label
  const labels = document.createElement('div'); labels.className = 'labels'; container.appendChild(labels);
  const tag = document.createElement('div'); tag.className = 'land-tag'; tag.style.display = 'none'; labels.appendChild(tag);
  const traceOk = new THREE.MeshBasicMaterial({ color: '#f1be2a', transparent: true, opacity: 0.35, depthWrite: false });
  const traceBad = new THREE.MeshBasicMaterial({ color: '#e5533d', transparent: true, opacity: 0.35, depthWrite: false });
  const traceBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), traceOk); traceBox.visible = false; scene.add(traceBox);
  const traceEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: '#ffffff' }));
  traceBox.add(traceEdge);
  function landLabel(e, q) {
    if (!q) { tag.style.display = 'none'; traceBox.visible = false; return; }
    const r = q.rect;
    traceBox.visible = true; traceBox.material = q.ok ? traceOk : traceBad;
    traceBox.scale.set((r.cx1 - r.cx0) * cell, 3, (r.cz1 - r.cz0) * cell);
    traceBox.position.set(OX + (r.cx0 + r.cx1) / 2 * cell, 1.4, OZ + (r.cz0 + r.cz1) / 2 * cell);
    const rc = canvas.getBoundingClientRect();
    tag.style.display = 'block';
    tag.style.transform = `translate(${e.clientX - rc.left + 16}px, ${e.clientY - rc.top + 16}px)`;
    tag.classList.toggle('bad', !q.ok);
    tag.innerHTML = `<b>${q.w} × ${q.d} m</b><span>${G.fmt(q.buildCells * 25)} m² buildable</span>` +
      (q.buildCells ? `<b class="pr">$${G.fmt(q.price)}</b>` : '') + (q.ok ? '' : `<em>${q.why}</em>`);
  }
  function syncLabels() { if (!UI.mode || UI.mode.kind !== 'land') { if (!trace) landLabel(null, null); } }

  // ------------------------------------------------ resize and loop
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();

  let lastClear = -1;
  let lastLayout = -1, lastT = performance.now(), fpsAcc = 0, fpsN = 0;
  function home() {
    fly = { t: 0, fromT: controls.target.clone(), toT: HOME.target.clone(), fromD: camera.position.distanceTo(controls.target), toD: HOME.dist,
      dir: camera.position.clone().sub(controls.target).normalize(), toDir: HOME.dir.clone() };
  }
  const api = { fps: 0, flyTo, overview: home, home, camera, controls, scene, renderer };
  function loop(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    fpsAcc += dt; fpsN++; if (fpsAcc > 1) { api.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    if (lastLayout !== G.layoutVersion) { lastLayout = G.layoutVersion; buildLand(); buildRoads(); syncBuildings(); syncBushes(); buildPipes(); }
    if (lastClear !== G.clearVersion) { lastClear = G.clearVersion; updateLawn(); syncBushes(); }
    const time = now / 1000;
    waterUniforms.uTime.value = time;
    animateBuildings(); syncRockets(time); syncCrews(time); syncGhost(); syncSelection(time);
    updateFly(dt); if (!fly) controls.update(); clampTarget();
    syncLabels();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  window.View3D = api;
  return api;
}
