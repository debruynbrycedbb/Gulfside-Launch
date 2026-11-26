// Gulfside Spaceport - rules and state.
// Everything the game knows lives here. The views (view3d.js, view2d.js) and ui.js only read
// Game.state and change it through Game.act(action, arg). The game runs without any view.
'use strict';
(function () {
  // ============================ CONFIG (all balance numbers) ============================
  const CONFIG = {
    startCash: 300000,
    incomePerSat: 100,          // $ per second for every satellite in orbit, forever
    satPrice: 15000,            // $ per satellite, bought when loading a rocket
    fuelPrice: 200,             // $ per unit of fuel, bought at a depot
    rocketsPerPad: 2,           // fleet size limit = pads x this
    // the rocket every rocket in the fleet is, by fleet level (fan-made: names used by SpaceX)
    rockets: [null,
      { name: 'Falcon 9', payload: 10, price: 150000, fuel: 150, refurb: true },
      { name: 'Falcon Heavy', payload: 25, price: 400000, fuel: 350, refurb: true, upgrade: 1000000 },
      { name: 'Starship', payload: 60, price: 1200000, fuel: 800, refurb: false, upgrade: 5000000 },
    ],
    t: { move: 8, count: 5, ascent: 16, ret: 18, landed: 4 },
    fuelTime: 15,               // seconds to fuel a rocket with one level-1 depot; divided by the pad's depot strength
    fuelTimeMin: 4,
    refurbTime: 60,             // seconds with one level-1 hangar; divided by total hangar strength (sum of levels)
    refurbTimeMin: 10,
    depotRange: 60,             // a depot must be this close (metres, edge to edge) to a launch pad
    moveShare: 0.25,            // moving a building costs this share of its price, and takes its build time
    // Milestones (total ever earned) that unlock land and extra copies of each building.
    // unlocks[type][k] = earnings needed to own k+1 of them (you start with one of each).
    landUnlock: 1000000,
    unlocks: {
      pad: [0, 3e6, 15e6, 60e6], factory: [0, 5e6, 25e6, 100e6],
      hangar: [0, 1.5e6, 8e6, 40e6], depot: [0, 1e6, 5e6, 20e6],
    },
    // Land is bought by tracing a box and costs a share of your cash for every 1,000 m2 of
    // buildable ground in it (water, wetland and beach in the box come free).
    landCashShare: 0.03,        // 3% of cash per 1,000 m2...
    landMinPer1000: 20000,      // ...but never less than this
    clearPerCell: 0.05,         // seconds of land clearing per 5 x 5 m cell (10 to 90 s a job)
    saveKey: 'gulfside-spaceport-v4',   // save format v6 now; v4/v5 saves are moved over on load
  };

  // Buildings: fixed prices. levels[i] is level i+1. up = price to upgrade to that level.
  const TYPES = {
    pad: { name: 'Launch pad', w: 8, d: 10, cost: 250000, build: 30, door: 'back',
      blurb: 'Launches and lands one rocket at a time. Needs a fuel depot nearby. Each pad lets the fleet grow by 2 rockets.',
      levels: [{ note: 'Launches Falcon 9' }, { up: 600000, note: 'Launches Falcon Heavy' }, { up: 2500000, note: 'Launches Starship' }] },
    factory: { name: 'Rocket factory', w: 12, d: 8, cost: 120000, build: 25, door: 'front',
      blurb: 'Sells rockets and satellites. Its level decides which rocket your fleet can upgrade to.',
      levels: [{ note: 'Builds Falcon 9' }, { up: 400000, note: 'Can upgrade the fleet to Falcon Heavy' }, { up: 1500000, note: 'Can upgrade the fleet to Starship' }] },
    hangar: { name: 'Refurbishment hangar', w: 11, d: 11, cost: 150000, build: 25, door: 'front',
      blurb: 'Landed rockets roll in here. Every hangar level makes refurbishing faster for the whole fleet.',
      levels: [{ note: 'Adds 1 to refurbishing speed' }, { up: 300000, note: 'Adds 2 to refurbishing speed' }, { up: 1000000, note: 'Adds 3 to refurbishing speed' }] },
    depot: { name: 'Fuel depot', w: 6, d: 5, cost: 80000, build: 15, door: 'front',
      blurb: 'Holds the fuel you buy for the launch pad it is piped to (it must be within 60 m). More depot levels at a pad fuel rockets faster.',
      levels: [{ store: 400, note: 'Holds 400 fuel' }, { up: 200000, store: 800, note: 'Holds 800 fuel, fuels faster' },
        { up: 700000, store: 1200, note: 'Holds 1,200 fuel, fuels fastest' }] },
  };
  const ORDER = ['pad', 'factory', 'hangar', 'depot'];
  const MAX_LEVEL = 3;

  // ============================ MAP ============================
  // The map is traced from my coastline reference image (map.js, made by the Blender asset scripts).
  // 900 x 900 m in 5 m cells. Cell (cx, cz) covers x = ox + cx*5 .. +5, z = oz + cz*5 .. +5.
  const GM = window.GULF_MAP;
  const MAP = { n: GM.n, cell: GM.cell, ox: GM.originX, oz: GM.originZ };
  const N = MAP.n;
  const T = { SEA: 0, BEACH: 1, GRASS: 2, MARSH: 3, WATER: 4 };
  const HOME = GM.home;          // the 200 x 200 m starting square
  const terrain = new Uint8Array(N * N);
  for (let i = 0; i < terrain.length; i++) terrain[i] = GM.terrain.charCodeAt(i) - 48;
  // The main road follows the same smooth curve that is painted in the ground texture (Catmull-Rom through
  // the traced points), so roads to buildings join it exactly where it is drawn.
  function spline(pts, k = 12) {
    const P = [pts[0], ...pts, pts[pts.length - 1]], out = [];
    for (let i = 1; i < P.length - 2; i++) {
      const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      for (let s = 0; s < k; s++) {
        const t = s / k, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3)));
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  // Long straight pieces are first split into ~40 m steps: a Catmull-Rom curve through very uneven
  // spacing overshoots and loops back on itself (the main road used to be painted twice near Home).
  // Keep this identical to evenRoad() in blender-projects/.../scripts/build_ground.py.
  function evenRoad(pts) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
      const parts = L > 100 ? Math.ceil(L / 40) : 1;
      for (let k = 1; k <= parts; k++) out.push([ax + (bx - ax) * k / parts, az + (bz - az) * k / parts]);
    }
    return out;
  }
  const ROAD = spline(evenRoad(GM.roadM));
  const fixedRoad = new Uint8Array(N * N);
  for (let s = 0; s < ROAD.length - 1; s++) {
    const [ax, az] = ROAD[s], [bx, bz] = ROAD[s + 1], len = Math.hypot(bx - ax, bz - az);
    for (let k = 0; k <= len; k += 1) {
      const x = ax + (bx - ax) * k / len, z = az + (bz - az) * k / len;
      const cx = Math.floor((x - MAP.ox) / MAP.cell), cz = Math.floor((z - MAP.oz) / MAP.cell);
      if (cx >= 0 && cz >= 0 && cx < N && cz < N) fixedRoad[cz * N + cx] = 1;
    }
  }
  const buildable = (i) => terrain[i] === T.GRASS && !fixedRoad[i];
  const isHome = new Uint8Array(N * N);
  for (let cz = HOME.cz0; cz < HOME.cz1; cz++) for (let cx = HOME.cx0; cx < HOME.cx1; cx++) isHome[cz * N + cx] = 1;
  // owned: you own it (the sea is never owned). cleared: the machines have cleared it, so it can be built on.
  const owned = new Uint8Array(N * N);
  const cleared = new Uint8Array(N * N);
  function terrainAt(x, z) {
    const cx = Math.floor((x - MAP.ox) / MAP.cell), cz = Math.floor((z - MAP.oz) / MAP.cell);
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return T.SEA;
    return terrain[cz * N + cx];
  }
  const cellFor = (type, rot, x, z) => {
    const t = TYPES[type], w = rot % 2 ? t.d : t.w, d = rot % 2 ? t.w : t.d;
    return [Math.round((x - MAP.ox) / MAP.cell - w / 2), Math.round((z - MAP.oz) / MAP.cell - d / 2)];
  };

  // ============================ STATE ============================
  function newState() {
    const s = {
      v: 6, cash: CONFIG.startCash, earned: 0, t: 0, land: [], nextId: 1, rocketLevel: 1,
      buildings: [], rockets: [], orbit: 0, launches: 0, feed: [], lastSeen: Date.now(),
    };
    const add = (type, cx, cz, rot) => { const b = { id: s.nextId++, type, cx, cz, rot, build: 0, level: 1, up: 0 }; s.buildings.push(b); return b; };
    // the starting base stands where the buildings are in the reference image; the fuel depot sits next to the pad
    const F = GM.features;
    const at = (type, rot, x, z) => { const [cx, cz] = cellFor(type, rot, x, z); return add(type, cx, cz, rot); };
    const f = at('factory', 0, ...F.factory);
    at('hangar', 0, ...F.hangar);
    const pad = at('pad', 1, ...F.pad);   // flame trench pointing out to sea
    const dep = add('depot', pad.cx + 1, pad.cz - 6, 0);   // just north of the pad
    dep.fuel = TYPES.depot.levels[0].store;
    // the first rocket comes loaded, so the first launch is one click away
    s.rockets.push({ id: s.nextId++, num: 1, st: 'stored', tm: 0, at: f.id, pad: 0, dest: 0, flights: 0, payload: CONFIG.rockets[1].payload });
    return s;
  }

  let S = newState();
  let layoutVersion = 1;      // bumps when buildings or land change, so views can rebuild
  let clearVersion = 1;       // bumps when cells get cleared
  let roads = new Uint8Array(N * N);
  const SPEED = Math.max(1, Math.min(100, Number(new URLSearchParams(location.search).get('speed')) || 1));
  // ?save=name keeps a separate save slot (for testing without touching the real save)
  const SLOT = (new URLSearchParams(location.search).get('save') || '').replace(/[^a-z0-9-]/gi, '');
  if (SLOT) CONFIG.saveKey += '-' + SLOT;

  // ============================ HELPERS ============================
  const byId = (id) => S.buildings.find((b) => b.id === id);
  const rocketById = (id) => S.rockets.find((r) => r.id === id);
  const built = (type) => S.buildings.filter((b) => b.type === type && b.build <= 0);
  const count = (type) => S.buildings.filter((b) => b.type === type).length;
  const lvl = (b) => TYPES[b.type].levels[(b.level || 1) - 1];
  const rocketSpec = () => CONFIG.rockets[S.rocketLevel];
  function footprint(type, rot) { const t = TYPES[type]; return rot % 2 ? { w: t.d, d: t.w } : { w: t.w, d: t.d }; }
  const income = () => S.orbit * CONFIG.incomePerSat;
  function price(type) { return TYPES[type].cost; }
  function upgradeCost(b) { return b.level < MAX_LEVEL ? TYPES[b.type].levels[b.level].up : 0; }
  function moveCost(b) { return Math.round(price(b.type) * CONFIG.moveShare / 1000) * 1000; }
  // earnings needed before you can own one more of this building
  function unlockAt(type) {
    const list = CONFIG.unlocks[type], k = count(type);
    return k < list.length ? list[k] : list[list.length - 1] * Math.pow(4, k - list.length + 1);
  }
  // price of one 5 x 5 m cell of buildable land: a share of your cash
  function cellPrice() { return Math.max(CONFIG.landMinPer1000, S.cash * CONFIG.landCashShare) / 40; }
  function fleetCap() { return Math.max(1, built('pad').length * CONFIG.rocketsPerPad); }
  function log(msg) { S.feed.push({ t: S.t, msg }); if (S.feed.length > 40) S.feed.shift(); }
  const rocketName = (r) => `${rocketSpec().name} #${r.num}`;

  // distance in metres between two cell rectangles, edge to edge
  function rectGap(a, b) {
    const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dz = Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
    return Math.hypot(dx, dz) * MAP.cell;
  }
  function cellsOf(b) { const f = footprint(b.type, b.rot); return { x0: b.cx, z0: b.cz, x1: b.cx + f.w, z1: b.cz + f.d }; }
  // the launch pad a depot is piped to: the closest pad within range
  function depotPad(d, rect) {
    const r = rect || cellsOf(d);
    let best = null, bd = Infinity;
    for (const p of S.buildings) {
      if (p.type !== 'pad') continue;
      const g = rectGap(r, cellsOf(p));
      if (g <= CONFIG.depotRange && g < bd) { bd = g; best = p; }
    }
    return best;
  }
  const padDepots = (p) => built('depot').filter((d) => depotPad(d) === p);
  const padFuel = (p) => padDepots(p).reduce((a, d) => a + (d.fuel || 0), 0);
  const padFuelCap = (p) => padDepots(p).reduce((a, d) => a + lvl(d).store, 0);
  const padStrength = (p) => padDepots(p).reduce((a, d) => a + d.level, 0);
  function fuelTime(p) { const s = padStrength(p); return s ? Math.max(CONFIG.fuelTimeMin, CONFIG.fuelTime / s) : CONFIG.fuelTime; }
  const hangarStrength = () => built('hangar').reduce((a, h) => a + h.level, 0);
  function refurbTime() { const s = hangarStrength(); return s ? Math.max(CONFIG.refurbTimeMin, CONFIG.refurbTime / s) : CONFIG.refurbTime; }

  // land: the cells a bought box adds, in the order the machines clear them (row by row, back and forth)
  function boxCells(rect) {
    const out = [];
    for (let cz = rect.cz0; cz < rect.cz1; cz++) {
      const row = [];
      for (let cx = rect.cx0; cx < rect.cx1; cx++) { const i = cz * N + cx; if (!owned[i] && buildable(i)) row.push(i); }
      if ((cz - rect.cz0) % 2) row.reverse();
      out.push(...row);
    }
    return out;
  }
  function markOwned(r) {
    for (let cz = r.cz0; cz < r.cz1; cz++) for (let cx = r.cx0; cx < r.cx1; cx++) { const i = cz * N + cx; if (terrain[i] !== T.SEA) owned[i] = 1; }
  }
  function clearedCount(job) { return job.done ? job.cells.length : Math.min(job.cells.length, Math.floor(job.cells.length * job.t / job.dur)); }
  function rebuildOwned() {
    owned.fill(0); cleared.fill(0);
    markOwned(HOME);
    for (let i = 0; i < N * N; i++) if (isHome[i]) cleared[i] = 1;
    for (const job of S.land) {
      markOwned(job.rect);
      const k = clearedCount(job);
      for (let j = 0; j < k; j++) cleared[job.cells[j]] = 1;
    }
    clearVersion++;
  }
  function landQuote(r) {
    const cx0 = Math.max(0, Math.min(r.cx0, r.cx1)), cx1 = Math.min(N, Math.max(r.cx0, r.cx1) + 1);
    const cz0 = Math.max(0, Math.min(r.cz0, r.cz1)), cz1 = Math.min(N, Math.max(r.cz0, r.cz1) + 1);
    const rect = { cx0, cz0, cx1, cz1 };
    const q = { ok: false, rect, w: (cx1 - cx0) * MAP.cell, d: (cz1 - cz0) * MAP.cell, newCells: 0, buildCells: 0, price: 0, why: '' };
    if (S.earned < CONFIG.landUnlock) { q.why = `Land unlocks at $${fmt(CONFIG.landUnlock)} earned`; return q; }
    if (cx1 <= cx0 || cz1 <= cz0) { q.why = 'Drag a box on the map'; return q; }
    // touching = owned land inside the box or right beside one of its sides (corners do not count)
    let touches = false;
    for (let cz = cz0 - 1; cz <= cz1 && !touches; cz++) for (let cx = cx0 - 1; cx <= cx1; cx++) {
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
      if ((cz === cz0 - 1 || cz === cz1) && (cx === cx0 - 1 || cx === cx1)) continue;
      if (owned[cz * N + cx]) { touches = true; break; }
    }
    for (let cz = cz0; cz < cz1; cz++) for (let cx = cx0; cx < cx1; cx++) {
      const i = cz * N + cx;
      if (owned[i] || terrain[i] === T.SEA) continue;
      q.newCells++;
      if (buildable(i)) q.buildCells++;
    }
    q.price = Math.round(q.buildCells * cellPrice() / 100) * 100;
    q.clearSecs = Math.round(Math.min(90, Math.max(10, q.buildCells * CONFIG.clearPerCell)));
    if (!touches) q.why = 'Must touch land you own';
    else if (!q.newCells) q.why = 'You already own all of this';
    else if (!q.buildCells) q.why = 'No buildable ground in this box';
    else if (S.cash < q.price) { q.why = `Not enough cash (needs $${fmt(q.price)})`; q.poor = true; }
    else q.ok = true;
    return q;
  }

  function occupied(ignoreId) {
    const occ = new Int32Array(N * N);
    for (const b of S.buildings) {
      if (b.id === ignoreId) continue;
      const c = cellsOf(b);
      for (let z = c.z0; z < c.z1; z++) for (let x = c.x0; x < c.x1; x++) occ[z * N + x] = b.id;
    }
    return occ;
  }
  function canPlace(type, cx, cz, rot, ignoreId) {
    const f = footprint(type, rot);
    if (cx < 0 || cz < 0 || cx + f.w > N || cz + f.d > N) return { ok: false, why: 'Off the map' };
    const occ = occupied(ignoreId);
    for (let z = cz; z < cz + f.d; z++) for (let x = cx; x < cx + f.w; x++) {
      const i = z * N + x;
      if (terrain[i] === T.SEA || terrain[i] === T.WATER) return { ok: false, why: 'Water is off limits' };
      if (terrain[i] !== T.GRASS) return { ok: false, why: terrain[i] === T.BEACH ? 'The beach is protected' : 'Protected wetland' };
      if (fixedRoad[i]) return { ok: false, why: 'The main road runs here' };
      if (!owned[i]) return { ok: false, why: 'Buy this land first' };
      if (!cleared[i]) return { ok: false, why: 'This land is still being cleared' };
      if (occ[i]) return { ok: false, why: 'Something is already there' };
    }
    if (type === 'depot' && !depotPad(null, { x0: cx, z0: cz, x1: cx + f.w, z1: cz + f.d })) return { ok: false, why: `Must be within ${CONFIG.depotRange} m of a launch pad` };
    return { ok: true };
  }
  function doorCell(b) {
    const f = footprint(b.type, b.rot);
    let dir = b.rot;
    if (TYPES[b.type].door === 'back') dir = (dir + 2) % 4;
    if (dir === 0) return [b.cx + (f.w >> 1), b.cz + f.d];
    if (dir === 1) return [b.cx + f.w, b.cz + (f.d >> 1)];
    if (dir === 2) return [b.cx + (f.w >> 1), b.cz - 1];
    return [b.cx - 1, b.cz + (f.d >> 1)];
  }

  // ============================ ROADS ============================
  // Cheapest path between two cells over dry ground, where existing road is cheap to reuse.
  // Used to lay roads (every door joins the network; factories and hangars always get a road to each pad)
  // and for the trucks, which drive along the roads.
  function pathBetween(a, b, occ, roadMap, roadCost = 1, groundCost = 4) {
    const dist = new Float32Array(N * N).fill(Infinity), prev = new Int32Array(N * N).fill(-1);
    const heap = [[0, a]]; dist[a] = 0;
    const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    while (heap.length) {
      const [d, i] = pop();
      if (d > dist[i]) continue;
      if (i === b) break;
      const x = i % N, z = (i / N) | 0;
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ax, nz = z + az;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const j = nz * N + nx;
        if (j !== b && (occ[j] || terrain[j] === T.SEA || terrain[j] === T.WATER)) continue;
        const nd = d + (roadMap[j] ? roadCost : groundCost);
        if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); }
      }
    }
    if (!isFinite(dist[b])) return null;
    const out = []; for (let i = b; i !== -1; i = prev[i]) out.push(i);
    return out.reverse();
  }
  const doorIndex = (b) => { const [x, z] = doorCell(b); return x >= 0 && z >= 0 && x < N && z < N ? z * N + x : -1; };
  function rebuildRoads() {
    const r = new Uint8Array(N * N), occ = occupied(0);
    for (let i = 0; i < N * N; i++) if (fixedRoad[i]) r[i] = 2;   // 2 = the main road (already in the ground texture)
    const lay = (path) => { if (path) for (const i of path) if (!r[i]) r[i] = 1; };
    // nearest bit of road network for a door: walk out from the door until a road cell is reached
    const toNetwork = (start) => {
      const prev = new Int32Array(N * N).fill(-2); prev[start] = -1; const q = [start];
      for (let h = 0; h < q.length; h++) {
        const i = q[h]; if (r[i]) { const out = []; for (let k = i; k !== -1; k = prev[k]) out.push(k); return out; }
        const x = i % N, z = (i / N) | 0;
        for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + ax, nz = z + az; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
          const j = nz * N + nx;
          if (prev[j] !== -2 || occ[j] || terrain[j] === T.SEA || terrain[j] === T.WATER) continue;
          prev[j] = i; q.push(j);
        }
      }
      return [start];
    };
    const pads = S.buildings.filter((b) => b.type === 'pad');
    for (const b of [...S.buildings].sort((a, c) => a.id - c.id)) {
      const di = doorIndex(b); if (di < 0 || occ[di]) continue;
      if (b.type === 'depot') continue;   // depots are piped to their pad instead
      lay(toNetwork(di));
    }
    // factories and hangars always have a road to every launch pad
    for (const p of pads) {
      const pi = doorIndex(p); if (pi < 0) continue;
      for (const b of S.buildings) if (b.type === 'factory' || b.type === 'hangar') {
        const bi = doorIndex(b); if (bi < 0) continue;
        lay(pathBetween(bi, pi, occ, r));
      }
    }
    roads = r;
    routeCache.clear();
  }
  // the route a truck takes between two buildings (cell indices, door to door), along the roads
  const routeCache = new Map();
  function route(fromId, toId) {
    const key = fromId + '>' + toId;
    if (routeCache.has(key)) return routeCache.get(key);
    const a = byId(fromId), b = byId(toId);
    let p = null;
    if (a && b) { const ai = doorIndex(a), bi = doorIndex(b); if (ai >= 0 && bi >= 0) p = pathBetween(ai, bi, occupied(0), roads, 1, 30); }
    routeCache.set(key, p);
    return p;
  }
  function layoutChanged() { layoutVersion++; rebuildRoads(); }

  // ============================ ROCKETS ============================
  // stored (at a factory or hangar; payload > 0 means loaded) -> [Launch at a pad] toPad -> fueling -> countdown
  // -> ascent -> return -> landed -> toHangar -> needsRefurb -> [Refurbish] refurb -> stored.
  // Starship needs no refurbishing: after landing it goes straight back into storage (toStore -> stored).
  const ON_PAD = ['toPad', 'fueling', 'countdown', 'ascent', 'return', 'landed'];
  const IN_HANGAR = ['toHangar', 'needsRefurb', 'refurb'];
  const padBusy = (id) => S.rockets.some((r) => r.pad === id && ON_PAD.includes(r.st)) || (byId(id) || {}).build > 0;
  const hangarUse = (id) => S.rockets.filter((r) => r.dest === id && IN_HANGAR.includes(r.st)).length;
  function nearest(from, list) {
    const a = byId(from); if (!a) return list[0];
    let best = null, bd = Infinity;
    for (const b of list) { const d = Math.hypot(a.cx - b.cx, a.cz - b.cz); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  // why this rocket can't launch from this pad right now ('' = it can)
  function launchBlock(r, p) {
    if (!r || r.st !== 'stored') return 'Not ready';
    if (!r.payload) return 'Load satellites at the factory first';
    if (!p || p.build > 0) return 'The pad is not ready';
    if (padBusy(p.id)) return 'The pad is busy';
    if (p.level < S.rocketLevel) return `Needs a level ${S.rocketLevel} launch pad`;
    if (!padDepots(p).length) return 'No fuel depot piped to this pad';
    if (padFuel(p) < rocketSpec().fuel) return `Needs ${rocketSpec().fuel} fuel (the depots here hold ${Math.floor(padFuel(p))})`;
    return '';
  }
  function takeFuel(p, amount) {
    for (const d of padDepots(p).sort((a, b) => (b.fuel || 0) - (a.fuel || 0))) {
      const t = Math.min(d.fuel || 0, amount); d.fuel -= t; amount -= t; if (amount <= 0) break;
    }
  }

  function step(dt) {
    S.t += dt;
    const inc = income() * dt;
    S.cash += inc; S.earned += inc;
    for (const b of S.buildings) {
      if (b.build > 0) {
        b.build -= dt;
        if (b.build <= 0) {
          b.build = 0;
          if (b.up) { b.level = b.up; b.up = 0; log(`${TYPES[b.type].name} upgraded to level ${b.level}.`); }
          else if (b.moving) { b.moving = false; log(`${TYPES[b.type].name} rebuilt in its new place.`); }
          else log(`${TYPES[b.type].name} finished.`);
          layoutVersion++;
        }
      }
    }
    // land clearing
    for (const job of S.land) {
      if (job.done) continue;
      const before = clearedCount(job);
      job.t += dt;
      if (job.t >= job.dur) { job.done = true; log(`Land cleared: ${fmt(job.cells.length * 25)} m2 ready to build on.`); }
      const after = clearedCount(job);
      for (let j = before; j < after; j++) cleared[job.cells[j]] = 1;
      if (after !== before) clearVersion++;
    }
    const t = CONFIG.t;
    for (const r of S.rockets) {
      r.tm -= dt;
      switch (r.st) {
        case 'toPad': if (r.tm <= 0) { const p = byId(r.pad); r.st = 'fueling'; r.tm = p ? fuelTime(p) : CONFIG.fuelTime; r.fuelFor = r.tm; } break;
        case 'fueling': if (r.tm <= 0) { r.st = 'countdown'; r.tm = t.count; } break;
        case 'countdown': if (r.tm <= 0) { r.st = 'ascent'; r.tm = t.ascent; S.launches++; log(`${rocketName(r)} lifted off with ${r.payload} satellites.`); } break;
        case 'ascent':
          if (r.tm <= 0) {
            S.orbit += r.payload; r.payload = 0; r.st = 'return'; r.tm = t.ret;
            log(`Satellites deployed. ${S.orbit} in orbit now earn $${fmt(income())}/s.`);
          }
          break;
        case 'return': if (r.tm <= 0) { r.st = 'landed'; r.tm = t.landed; r.flights++; log(`${rocketName(r)} landed back on the pad.`); } break;
        case 'landed': {
          if (r.tm > 0) break;
          const homes = !rocketSpec().refurb ? built('factory').concat(built('hangar')) : built('hangar');
          if (!homes.length) { r.tm = 0; break; }   // waits on the pad until there is a hangar
          const h = nearest(r.pad, homes);
          r.dest = h.id; r.from = r.pad; r.tm = t.move;
          r.st = rocketSpec().refurb ? 'toHangar' : 'toStore';
          break;
        }
        case 'toHangar': if (r.tm <= 0) { r.st = 'needsRefurb'; r.tm = 0; log(`${rocketName(r)} is in the hangar: click Refurbish.`); } break;
        case 'toStore': if (r.tm <= 0) { r.st = 'stored'; r.tm = 0; r.at = r.dest; r.pad = 0; r.dest = 0; } break;
        case 'refurb': if (r.tm <= 0) { r.st = 'stored'; r.tm = 0; r.at = r.dest; r.pad = 0; r.dest = 0; log(`${rocketName(r)} is refurbished and ready to load.`); } break;
      }
      if (r.tm < 0) r.tm = 0;
    }
  }

  // ============================ ACTIONS ============================
  const need = (cost) => ({ ok: false, msg: `Not enough cash (needs $${fmt(cost)})` });
  const busyWith = (b) => {
    if (b.build > 0) return 'Wait until the work here is finished';
    if (b.type === 'pad' && padBusy(b.id)) return 'A rocket is on this pad';
    if (b.type === 'hangar' && hangarUse(b.id)) return 'A rocket is in this hangar';
    if (S.rockets.some((r) => (r.at === b.id && r.st === 'stored') || (r.dest === b.id && r.st === 'toStore'))) return 'A rocket is stored here';
    return '';
  };
  const ACT = {
    place({ type, cx, cz, rot }) {
      if (!TYPES[type]) return { ok: false, msg: 'Unknown building' };
      if (S.earned < unlockAt(type)) return { ok: false, msg: `Another ${TYPES[type].name.toLowerCase()} unlocks at $${fmt(unlockAt(type))} earned` };
      const c = canPlace(type, cx, cz, rot | 0, 0); if (!c.ok) return { ok: false, msg: c.why };
      const cost = price(type);
      if (S.cash < cost) return need(cost);
      S.cash -= cost;
      S.buildings.push({ id: S.nextId++, type, cx, cz, rot: rot | 0, build: TYPES[type].build, level: 1, up: 0, fuel: 0 });
      log(`Building a new ${TYPES[type].name.toLowerCase()} ($${fmt(cost)}).`);
      layoutChanged();
      return { ok: true };
    },
    // moving costs money and the building is rebuilt in its new place
    move({ id, cx, cz, rot }) {
      const b = byId(id); if (!b) return { ok: false, msg: 'Nothing to move' };
      const why = busyWith(b); if (why) return { ok: false, msg: why };
      const c = canPlace(b.type, cx, cz, rot | 0, id); if (!c.ok) return { ok: false, msg: c.why };
      const cost = moveCost(b); if (S.cash < cost) return need(cost);
      S.cash -= cost;
      b.cx = cx; b.cz = cz; b.rot = rot | 0; b.moving = true; b.build = TYPES[b.type].build;
      log(`Moving the ${TYPES[b.type].name.toLowerCase()} ($${fmt(cost)}).`);
      layoutChanged();
      return { ok: true };
    },
    upgrade({ id }) {
      const b = byId(id); if (!b) return { ok: false, msg: 'Nothing to upgrade' };
      if (b.level >= MAX_LEVEL) return { ok: false, msg: 'Already at the top level' };
      // an upgrade happens in place: only a rocket on the pad or one being refurbished gets in the way
      if (b.build > 0) return { ok: false, msg: 'Wait until the work here is finished' };
      if (b.type === 'pad' && padBusy(b.id)) return { ok: false, msg: 'Wait until the pad is empty' };
      if (b.type === 'hangar' && hangarUse(b.id)) return { ok: false, msg: 'Wait until no rocket is being refurbished here' };
      const cost = upgradeCost(b);
      if (S.cash < cost) return need(cost);
      S.cash -= cost; b.up = b.level + 1; b.build = TYPES[b.type].build * b.up;
      log(`Upgrading the ${TYPES[b.type].name.toLowerCase()} to level ${b.up} ($${fmt(cost)}).`);
      layoutVersion++;
      return { ok: true };
    },
    buyRocket({ id }) {
      const f = (id && byId(id)) || built('factory')[0];
      if (!f || f.type !== 'factory' || f.build > 0) return { ok: false, msg: 'You need a working rocket factory' };
      if (S.rockets.length >= fleetCap()) return { ok: false, msg: `Fleet is full (${fleetCap()}). Each launch pad adds room for ${CONFIG.rocketsPerPad}.` };
      const cost = rocketSpec().price; if (S.cash < cost) return need(cost);
      S.cash -= cost;
      const num = S.rockets.reduce((m, r) => Math.max(m, r.num), 0) + 1;
      S.rockets.push({ id: S.nextId++, num, st: 'stored', tm: 0, at: f.id, pad: 0, dest: 0, flights: 0, payload: 0 });
      log(`Bought ${rocketSpec().name} #${num} ($${fmt(cost)}). Load it with satellites.`);
      return { ok: true };
    },
    loadSats({ id }) {
      const r = rocketById(id); if (!r || r.st !== 'stored') return { ok: false, msg: 'This rocket is not in storage' };
      if (r.payload) return { ok: false, msg: 'Already loaded' };
      const n = rocketSpec().payload, cost = n * CONFIG.satPrice;
      if (S.cash < cost) return need(cost);
      S.cash -= cost; r.payload = n;
      log(`Loaded ${n} satellites onto ${rocketName(r)} ($${fmt(cost)}).`);
      return { ok: true };
    },
    launch({ id, pad }) {
      const r = rocketById(id), p = byId(pad);
      const why = launchBlock(r, p); if (why) return { ok: false, msg: why };
      takeFuel(p, rocketSpec().fuel);
      r.pad = p.id; r.st = 'toPad'; r.tm = CONFIG.t.move; r.from = r.at;
      log(`${rocketName(r)} is rolling to the pad.`);
      return { ok: true };
    },
    refurbish({ id }) {
      const r = rocketById(id); if (!r || r.st !== 'needsRefurb') return { ok: false, msg: 'This rocket does not need refurbishing' };
      r.st = 'refurb'; r.tm = refurbTime();
      return { ok: true };
    },
    buyFuel({ id }) {
      const d = byId(id); if (!d || d.type !== 'depot' || d.build > 0) return { ok: false, msg: 'This depot is not ready' };
      const room = Math.floor(lvl(d).store - (d.fuel || 0));
      if (room <= 0) return { ok: false, msg: 'The depot is full' };
      const n = Math.min(room, Math.floor(S.cash / CONFIG.fuelPrice));
      if (n <= 0) return need(room * CONFIG.fuelPrice);
      S.cash -= n * CONFIG.fuelPrice; d.fuel = (d.fuel || 0) + n;
      log(`Bought ${n} fuel for $${fmt(n * CONFIG.fuelPrice)}.`);
      return { ok: true, n };
    },
    upgradeFleet() {
      const next = S.rocketLevel + 1, spec = CONFIG.rockets[next];
      if (!spec) return { ok: false, msg: 'Your fleet is already Starship' };
      if (!built('factory').some((f) => f.level >= next)) return { ok: false, msg: `Needs a level ${next} rocket factory` };
      if (S.cash < spec.upgrade) return need(spec.upgrade);
      S.cash -= spec.upgrade; S.rocketLevel = next;
      log(`The whole fleet is now ${spec.name}: ${spec.payload} satellites a launch${spec.refurb ? '' : ', no refurbishing needed'}.`);
      return { ok: true };
    },
    buyLand(r) {
      const q = landQuote(r);
      if (!q.ok) return { ok: false, msg: q.why };
      const cells = boxCells(q.rect);
      S.cash -= q.price;
      S.land.push({ rect: q.rect, cells, t: 0, dur: q.clearSecs, done: false });
      markOwned(q.rect); clearVersion++;
      log(`Bought ${q.w} x ${q.d} m of land for $${fmt(q.price)}. The machines are clearing it (${q.clearSecs} s).`);
      layoutChanged();
      return { ok: true, quote: q };
    },
    reset() { noSave = true; try { localStorage.removeItem(CONFIG.saveKey); } catch (e) {} location.reload(); return { ok: true }; },
  };

  function fmt(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(0) + 'K';
    if (a >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    return Math.round(v).toString();
  }

  // ============================ SAVE / LOAD ============================
  let noSave = false, away = 0;
  function save() { if (noSave) return; S.lastSeen = Date.now(); try { localStorage.setItem(CONFIG.saveKey, JSON.stringify(S)); } catch (e) {} }
  function load() {
    try {
      const raw = localStorage.getItem(CONFIG.saveKey); if (!raw) return false;
      const d = JSON.parse(raw); if (!d || ![4, 5, 6].includes(d.v)) return false;
      if (d.v === 4) {
        // v4 -> v5: the factory, hangar and depot got bigger footprints so they fit the rockets.
        // Each building keeps its centre and grows around it.
        const OLD = { pad: [8, 10], factory: [6, 5], hangar: [8, 8], depot: [5, 4] };
        for (const b of d.buildings) {
          const [ow, od] = b.rot % 2 ? [OLD[b.type][1], OLD[b.type][0]] : OLD[b.type];
          const f = footprint(b.type, b.rot);
          b.cx = Math.round(b.cx + ow / 2 - f.w / 2); b.cz = Math.round(b.cz + od / 2 - f.d / 2);
        }
        d.v = 5;
      }
      let moveDepots = false, oldFuel = 0;
      if (d.v === 5) {
        // v5 -> v6: fuel is bought and kept in each depot, and depots must stand next to a pad.
        oldFuel = d.fuel || 0; delete d.fuel;
        for (const r of d.rockets) if (r.st === 'landed' && r.tm <= 0) r.tm = 0;
        moveDepots = true; d.v = 6;
      }
      S = Object.assign(newState(), d);
      if (moveDepots) {
        rebuildOwned();
        for (const b of S.buildings.filter((x) => x.type === 'depot')) {
          b.fuel = 0;
          if (depotPad(b)) continue;
          // move it free of charge to the nearest free spot beside a pad
          const pad = S.buildings.find((x) => x.type === 'pad'); if (!pad) continue;
          let best = null, bd = Infinity;
          for (let z = pad.cz - 14; z <= pad.cz + 14; z++) for (let x = pad.cx - 14; x <= pad.cx + 14; x++) {
            if (!canPlace('depot', x, z, b.rot, b.id).ok) continue;
            const g = Math.hypot(x - pad.cx, z - pad.cz); if (g < bd) { bd = g; best = [x, z]; }
          }
          if (best) { b.cx = best[0]; b.cz = best[1]; }
        }
        // the fuel the old shared store held goes into the depots
        for (const b of S.buildings.filter((x) => x.type === 'depot')) {
          const t = Math.min(oldFuel, lvl(b).store); b.fuel = t; oldFuel -= t;
        }
      }
      away = Math.max(0, Date.now() - (d.lastSeen || Date.now()));
      return true;
    } catch (e) { console.warn('Save could not be loaded', e); return false; }
  }
  load();
  rebuildOwned();
  rebuildRoads();

  // ============================ LOOP ============================
  // The game only runs while the tab is open: no offline earnings (see the welcome-back line).
  let last = performance.now();
  let paused = false;
  function tick(now) {
    if (paused) { last = now; return; }
    let dt = Math.min(0.5, (now - last) / 1000) * SPEED; last = now;
    while (dt > 0) { const h = Math.min(0.25, dt); step(h); dt -= h; }
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  requestAnimationFrame(frame);
  setInterval(() => { const now = performance.now(); if (now - last > 400) tick(now); }, 500);
  setInterval(save, 5000);
  // progress is kept in this browser (localStorage); save whenever the tab is closed, hidden or left
  window.addEventListener('beforeunload', save);
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  window.Game = {
    CONFIG, TYPES, ORDER, MAP, T, HOME, SPEED, MAX_LEVEL, scenery: GM.scenery, roadCurve: ROAD,
    get state() { return S; }, get layoutVersion() { return layoutVersion; }, get clearVersion() { return clearVersion; }, get roads() { return roads; },
    get awayMs() { return away; },
    terrain, owned, cleared, isHome, fixedRoad, buildable, terrainAt, landQuote, cellPrice, features: GM.features, roadPath: GM.roadM,
    act(action, arg) { const f = ACT[action]; return f ? f(arg || {}) : { ok: false, msg: 'Unknown action' }; },
    canPlace, footprint, price, upgradeCost, moveCost, unlockAt, fleetCap, doorCell, fmt, byId, rocketById, lvl, rocketSpec,
    padBusy, hangarUse, launchBlock, clearedCount, depotPad, padDepots, padFuel, padFuelCap, fuelTime, refurbTime, hangarStrength, route, busyWith,
    cellToWorld(cx, cz) { return [MAP.ox + cx * MAP.cell, MAP.oz + cz * MAP.cell]; },
    worldToCell(x, z) { return [Math.floor((x - MAP.ox) / MAP.cell), Math.floor((z - MAP.oz) / MAP.cell)]; },
    // centre of a building in world metres
    centre(b) { const f = footprint(b.type, b.rot); return [MAP.ox + (b.cx + f.w / 2) * MAP.cell, MAP.oz + (b.cz + f.d / 2) * MAP.cell]; },
    debug: { step, save, pause(v) { paused = v !== false; }, get noSave() { return noSave; }, cash(v) { S.cash += v; }, earn(v) { S.earned += v; }, advance(sec) { let d = sec; while (d > 0) { const h = Math.min(0.25, d); step(h); d -= h; } } },
  };
  window.__gulf = window.Game;
})();
