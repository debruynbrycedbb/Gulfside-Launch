// Gulfside Spaceport - 2D fallback map, used when 3D cannot start (no WebGL, or a model fails to load).
// Top-down canvas drawing of the same state; the whole game still plays here.
const G = window.Game;
const { MAP, T } = G;
const COL = { [T.SEA]: '#2f7fb3', [T.BEACH]: '#e6d3a3', [T.GRASS]: '#8db352', [T.MARSH]: '#6f9a45', [T.WATER]: '#4a8fb0' };
const BCOL = { pad: '#a79e90', factory: '#4f74a6', hangar: '#3e5f8e', depot: '#ecEAe4' };
const BLABEL = { pad: 'PAD', factory: 'FACTORY', hangar: 'HANGAR', depot: 'FUEL' };

export function init(container, UI) {
  const canvas = document.createElement('canvas');
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const n = MAP.n;
  // terrain image: one pixel per cell
  const base = document.createElement('canvas'); base.width = n; base.height = n;
  const bctx = base.getContext('2d'), img = bctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    let c = COL[G.terrain[i]];
    if (G.isHome[i] && G.terrain[i] === T.GRASS) c = '#a3c766';
    const v = parseInt(c.slice(1), 16);
    img.data.set([(v >> 16) & 255, (v >> 8) & 255, v & 255, 255], i * 4);
  }
  bctx.putImageData(img, 0, 0);

  let scale = 5, ox = 0, oy = 0, drag = null; // screen px per cell, offset in px
  function resize() {
    canvas.width = container.clientWidth * devicePixelRatio; canvas.height = container.clientHeight * devicePixelRatio;
    canvas.style.width = container.clientWidth + 'px'; canvas.style.height = container.clientHeight + 'px';
  }
  function centreOn(cx, cz, s) { scale = s || scale; ox = canvas.width / 2 - cx * scale * devicePixelRatio; oy = canvas.height / 2 - cz * scale * devicePixelRatio; }
  window.addEventListener('resize', resize); resize(); centreOn((G.HOME.cx0 + G.HOME.cx1) / 2, (G.HOME.cz0 + G.HOME.cz1) / 2, 4);
  const toCell = (e) => {
    const r = canvas.getBoundingClientRect(), k = scale * devicePixelRatio;
    const px = (e.clientX - r.left) * devicePixelRatio, py = (e.clientY - r.top) * devicePixelRatio;
    return [Math.floor((px - ox) / k), Math.floor((py - oy) / k)];
  };
  let trace = null, quote = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (UI.mode && UI.mode.kind === 'land') { const [cx, cz] = toCell(e); trace = { cx0: cx, cz0: cz, cx1: cx, cz1: cz }; quote = UI.landDrag(trace); return; }
    drag = { x: e.clientX, y: e.clientY, ox, oy, moved: 0 };
  });
  canvas.addEventListener('pointermove', (e) => {
    const [cx, cz] = toCell(e); UI.hover(cx, cz);
    if (trace) { trace.cx1 = cx; trace.cz1 = cz; quote = UI.landDrag(trace); return; }
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy)); if (drag.moved > 5) { ox = drag.ox + dx * devicePixelRatio; oy = drag.oy + dy * devicePixelRatio; } }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (trace) { const t = trace; trace = null; quote = null; UI.landDone(t); return; }
    const d = drag; drag = null; if (!d || d.moved > 5) return;
    const [cx, cz] = toCell(e);
    let bid = 0;
    for (const b of G.state.buildings) { const f = G.footprint(b.type, b.rot); if (cx >= b.cx && cx < b.cx + f.w && cz >= b.cz && cz < b.cz + f.d) bid = b.id; }
    UI.click(cx, cz, UI.mode ? 0 : bid);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = (e.clientX - r.left) * devicePixelRatio, py = (e.clientY - r.top) * devicePixelRatio;
    const ns = Math.max(2, Math.min(24, scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    ox = px - (px - ox) * ns / scale; oy = py - (py - oy) * ns / scale; scale = ns;
  }, { passive: false });

  function rectCells(x0, z0, w, d) { const k = scale * devicePixelRatio; return [ox + x0 * k, oy + z0 * k, w * k, d * k]; }
  function draw() {
    const k = scale * devicePixelRatio, S = G.state;
    ctx.fillStyle = COL[T.SEA]; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, ox, oy, n * k, n * k);
    // roads
    ctx.fillStyle = '#6a6e73';
    const r = G.roads;
    for (let i = 0; i < r.length; i++) if (r[i]) ctx.fillRect(ox + (i % n) * k, oy + ((i / n) | 0) * k, k + 0.5, k + 0.5);
    // land still being cleared: yellow hatching that shrinks as the machines work
    ctx.fillStyle = 'rgba(241,190,42,.55)';
    for (const job of S.land) if (!job.done) for (const i of job.cells) if (!G.cleared[i]) ctx.fillRect(ox + (i % n) * k, oy + ((i / n) | 0) * k, k, k);
    // owned land: white edge round it
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath();
    const own = (x, z) => x >= 0 && z >= 0 && x < n && z < n && G.owned[z * n + x] === 1;
    for (let z = 0; z <= n; z++) for (let x = 0; x < n; x++) if (own(x, z) !== own(x, z - 1)) { ctx.moveTo(ox + x * k, oy + z * k); ctx.lineTo(ox + (x + 1) * k, oy + z * k); }
    for (let x = 0; x <= n; x++) for (let z = 0; z < n; z++) if (own(x, z) !== own(x - 1, z)) { ctx.moveTo(ox + x * k, oy + z * k); ctx.lineTo(ox + x * k, oy + (z + 1) * k); }
    ctx.stroke();
    // the box being traced, with its price
    if (quote) {
      const r = quote.rect;
      ctx.fillStyle = quote.ok ? 'rgba(241,190,42,.4)' : 'rgba(229,83,61,.4)';
      ctx.fillRect(...rectCells(r.cx0, r.cz0, r.cx1 - r.cx0, r.cz1 - r.cz0));
      ctx.fillStyle = '#123'; ctx.font = `bold ${12 * devicePixelRatio}px system-ui`; ctx.textAlign = 'center';
      ctx.fillText(`${quote.w} × ${quote.d} m · $${G.fmt(quote.price)}${quote.ok ? '' : ' · ' + quote.why}`, ox + (r.cx0 + r.cx1) / 2 * k, oy + r.cz0 * k - 8);
    }
    ctx.setLineDash([]);
    // buildings
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of S.buildings) {
      const f = G.footprint(b.type, b.rot), rc = rectCells(b.cx, b.cz, f.w, f.d);
      ctx.globalAlpha = b.build > 0 ? 0.5 : 1;
      ctx.fillStyle = BCOL[b.type]; ctx.fillRect(...rc);
      ctx.strokeStyle = b.id === UI.selected ? '#fff' : 'rgba(0,0,0,.35)'; ctx.lineWidth = b.id === UI.selected ? 3 : 1; ctx.strokeRect(...rc);
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.type === 'depot' ? '#333' : '#fff'; ctx.font = `bold ${Math.max(9, k * 1.1)}px system-ui`;
      ctx.fillText(b.build > 0 ? (b.up ? 'UPGRADING' : 'BUILDING') : BLABEL[b.type] + (b.level > 1 ? ' ' + b.level : ''), rc[0] + rc[2] / 2, rc[1] + rc[3] / 2);
    }
    // rockets
    for (const rk of S.rockets) {
      let b = null;
      if (['fueling', 'countdown', 'ascent', 'return', 'landed', 'toPad'].includes(rk.st)) b = G.byId(rk.pad);
      else if (['toHangar', 'needsRefurb', 'refurb', 'toStore'].includes(rk.st)) b = G.byId(rk.dest);
      else if (rk.st === 'stored') b = G.byId(rk.at);
      if (!b) continue;
      const f = G.footprint(b.type, b.rot);
      const x = ox + (b.cx + f.w / 2) * k, y = oy + (b.cz + f.d / 2) * k;
      ctx.fillStyle = rk.st === 'ascent' || rk.st === 'return' ? '#ffb347' : '#fff';
      ctx.beginPath(); ctx.arc(x, y, Math.max(4, k * 0.6), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // ghost
    const g = UI.ghost();
    if (g) {
      const f = G.footprint(g.type, g.rot);
      ctx.fillStyle = g.ok ? 'rgba(88,210,107,.55)' : 'rgba(229,83,61,.55)';
      ctx.fillRect(...rectCells(g.cx, g.cz, f.w, f.d));
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  const api = { fps: 0, overview() { centreOn(n / 2, n / 2, Math.min(canvas.width, canvas.height) / devicePixelRatio / n); } };
  window.View2D = api;
  return api;
}
