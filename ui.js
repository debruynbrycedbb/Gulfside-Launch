// Gulfside Spaceport - panels, build menu and input modes. Talks to the rules only through Game.act().
const G = window.Game;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (v) => '$' + G.fmt(v);
const secs = (v) => `${Math.ceil(v)} s`;

const UI = {
  mode: null,            // null | {kind:'place', type, rot} | {kind:'move', id, rot} | {kind:'land'}
  selected: 0,
  hoverCell: null,
  view: null,
  viewKind: '',

  ghost() {
    const m = this.mode, h = this.hoverCell;
    if (!m || !h || m.kind === 'land') return null;
    const type = m.kind === 'place' ? m.type : (G.byId(m.id) || {}).type;
    if (!type) return null;
    const f = G.footprint(type, m.rot);
    const cx = h[0] - (f.w >> 1), cz = h[1] - (f.d >> 1);
    const c = G.canPlace(type, cx, cz, m.rot, m.kind === 'move' ? m.id : 0);
    const cost = m.kind === 'place' ? G.price(type) : G.moveCost(G.byId(m.id));
    const poor = G.state.cash < cost;
    return { type, cx, cz, rot: m.rot, ok: c.ok && !poor, why: c.ok ? (poor ? 'Not enough cash' : '') : c.why };
  },
  hover(cx, cz) {
    this.hoverCell = [cx, cz];
    const g = this.ghost();
    hint.textContent = g && !g.ok ? g.why : '';
  },
  click(cx, cz, bid) {
    const m = this.mode;
    if (m && m.kind === 'place') {
      this.hover(cx, cz);
      const g = this.ghost();
      const r = G.act('place', { type: m.type, cx: g.cx, cz: g.cz, rot: m.rot });
      if (!r.ok) toast(r.msg, 'bad'); else { toast(`${G.TYPES[m.type].name} under construction`); this.setMode(null); }
      render(); return;
    }
    if (m && m.kind === 'move') {
      this.hover(cx, cz);
      const g = this.ghost();
      const r = G.act('move', { id: m.id, cx: g.cx, cz: g.cz, rot: m.rot });
      if (!r.ok) toast(r.msg, 'bad'); else { this.setMode(null); }
      render(); return;
    }
    if (m && m.kind === 'land') return '';   // land is traced with a drag (see landDrag / landDone)
    if (bid) { this.selected = bid; render(); return; }
    this.selected = 0; render();
    return '';
  },
  // tracing land: the views report the box as it is dragged and when it is let go
  landDrag(rect) { return G.landQuote(rect); },
  landDone(rect) {
    if (rect.cx0 === rect.cx1 && rect.cz0 === rect.cz1) { toast('Hold the mouse button and drag to draw a box'); return; }
    const q = G.landQuote(rect);
    if (!q.ok) { toast(q.why, 'bad'); return; }
    modal(`<h2>Buy this land?</h2><p>${q.w} × ${q.d} m with <b>${G.fmt(q.buildCells * 25)} m²</b> of buildable ground
      (water, wetland and beach in the box come free but cannot be built on). Machines then clear it in about ${q.clearSecs} s.</p><p class="big">${money(q.price)}</p>`,
      [['Cancel', null], ['Buy land', () => {
        const r = G.act('buyLand', rect);   // the traced box, exactly as quoted
        if (!r.ok) toast(r.msg, 'bad'); else { toast('The land is yours. The machines are clearing it now.'); UI.setMode(null); }
        render();
      }, 'primary']]);
  },
  setMode(m) {
    this.mode = m;
    document.body.dataset.mode = m ? m.kind : '';
    hint.textContent = '';
    render();
  },
};
window.UI = UI;

// ---------------------------------------------------------------- DOM
document.body.insertAdjacentHTML('beforeend', `
<div id="view"></div>
<header id="top">
  <div class="brand"><b>Gulfside Spaceport</b><span>Fan-made. Not affiliated with SpaceX.</span></div>
  <div id="stats"></div>
  <div class="top-btns">
    <button id="btn-overview" title="Show the whole map">Whole map</button>
    <button id="btn-menu" title="Menu">⋯</button>
  </div>
</header>
<aside id="build">
  <h2>Build</h2>
  <div id="build-list"></div>
  <button id="btn-land" class="land"></button>
  <p class="help">Drag to move the map · scroll to zoom<br>While placing: <kbd>R</kbd> rotates, <kbd>Esc</kbd> cancels</p>
</aside>
<aside id="side">
  <section id="info"></section>
</aside>
<div id="hint"></div>
<div id="toasts"></div>
<div id="menu" hidden>
  <button id="btn-credits">Credits</button>
  <button id="btn-reset" class="danger">Reset save…</button>
</div>
<div id="modal" hidden><div class="card"><div id="modal-body"></div><div class="row" id="modal-btns"></div></div></div>
`);
const hint = $('#hint');

function toast(msg, kind, ms = 3200) {
  const d = document.createElement('div');
  d.className = 'toast' + (kind ? ' ' + kind : '');
  d.textContent = msg;
  $('#toasts').appendChild(d);
  setTimeout(() => d.classList.add('out'), ms);
  setTimeout(() => d.remove(), ms + 600);
}
function modal(html, buttons) {
  $('#modal-body').innerHTML = html;
  const row = $('#modal-btns'); row.innerHTML = '';
  // buttons: [label, action, class]
  for (const [label, fn, cls] of buttons) {
    const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
    b.onclick = () => { $('#modal').hidden = true; if (fn) fn(); };
    row.appendChild(b);
  }
  $('#modal').hidden = false;
}

// ---------------------------------------------------------------- status text
const rname = (r) => `${G.rocketSpec().name} #${r.num}`;
function rocketStatus(r) {
  switch (r.st) {
    case 'stored': return r.payload ? `Loaded with ${r.payload} satellites` : 'Empty · needs satellites';
    case 'toPad': return 'Rolling to the pad';
    case 'fueling': return `Fueling · ${secs(r.tm)}`;
    case 'countdown': return `Countdown · T-${Math.ceil(r.tm)}`;
    case 'ascent': return 'Climbing to orbit';
    case 'return': return 'Flying back to the pad';
    case 'landed': return r.tm > 0 ? 'Landed' : 'Landed · needs a hangar';
    case 'toHangar': return 'Rolling to the hangar';
    case 'needsRefurb': return 'In the hangar · needs refurbishing';
    case 'refurb': return `Refurbishing · ${secs(r.tm)}`;
    case 'toStore': return 'Rolling back to storage';
  }
  return r.st;
}
// the building a rocket is at (or heading to), so the fleet list can take you there
function rocketPlace(r) {
  if (r.st === 'stored') return r.at;
  if (['toPad', 'fueling', 'countdown', 'ascent', 'return', 'landed'].includes(r.st)) return r.pad;
  return r.dest;
}
const bar = (v, max) => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, 100 * v / (max || 1)))}%"></i></div>`;
const btn = (act, label, attrs = '', cls = '') => `<button data-act="${act}" ${attrs} class="${cls}">${label}</button>`;
// rockets kept in a factory or hangar: load them here
function storedRows(b) {
  const S = G.state, rs = S.rockets.filter((r) => r.st === 'stored' && r.at === b.id);
  if (!rs.length) return '';
  const cost = G.rocketSpec().payload * G.CONFIG.satPrice;
  return `<h3>Rockets kept here</h3>` + rs.map((r) => `<div class="rk"><div class="rk-row"><b>${esc(rname(r))}</b><span>${esc(rocketStatus(r))}</span></div>` +
    (r.payload ? '<em>Ready: select a launch pad to launch it.</em>'
      : btn('loadSats', `Load ${G.rocketSpec().payload} satellites · ${money(cost)}`, `data-id="${r.id}"`, S.cash < cost ? 'poor' : '')) + '</div>').join('');
}
const levelNote = (b, level) => G.TYPES[b.type].levels[level - 1].note;
function buildingInfo(b) {
  const S = G.state, t = G.TYPES[b.type];
  let h = `<h2>${esc(t.name)} <span class="lvl">Level ${b.level}</span></h2><p class="blurb">${esc(t.blurb)}</p>`;
  if (b.build > 0) {
    const what = b.up ? `Upgrading to level ${b.up}` : b.moving ? 'Being rebuilt in its new place' : 'Under construction';
    return h + `<p class="status">${what} · ${secs(b.build)}</p>`;
  }
  if (b.type === 'pad') {
    const on = S.rockets.find((x) => x.pad === b.id && ['toPad', 'fueling', 'countdown', 'ascent', 'return', 'landed'].includes(x.st));
    h += `<p class="status">${on ? `${esc(rname(on))}: ${esc(rocketStatus(on))}` : 'Empty'}</p>`;
    const deps = G.padDepots(b);
    h += `<h3>Fuel</h3>` + (deps.length
      ? `<p class="status">${Math.floor(G.padFuel(b))} / ${G.padFuelCap(b)} from ${deps.length} depot${deps.length > 1 ? 's' : ''} · fueling takes ${secs(G.fuelTime(b))}</p>${bar(G.padFuel(b), G.padFuelCap(b))}`
      : `<p class="status warn">No fuel depot piped to this pad. Build one within ${G.CONFIG.depotRange} m.</p>`);
    const ready = S.rockets.filter((r) => r.st === 'stored' && r.payload);
    h += `<h3>Launch</h3>` + (ready.length ? ready.map((r) => {
      const why = G.launchBlock(r, b);
      return `<div class="rk"><div class="rk-row"><b>${esc(rname(r))}</b><span>${r.payload} satellites</span></div>` +
        btn('launch', 'Launch', `data-id="${r.id}" data-pad="${b.id}"`, why ? 'poor' : 'go') + (why ? `<em>${esc(why)}</em>` : '') + '</div>';
    }).join('') : `<p class="blurb">No loaded rocket. Load one at the rocket factory.</p>`);
  } else if (b.type === 'factory') {
    const spec = G.rocketSpec(), full = S.rockets.length >= G.fleetCap();
    h += `<p class="status">Fleet: ${spec.name} · ${S.rockets.length}/${G.fleetCap()} rockets</p>`;
    h += btn('buyRocket', `Buy a ${esc(spec.name)} · ${money(spec.price)}`, `data-id="${b.id}"`, S.cash < spec.price || full ? 'poor' : '');
    if (full) h += `<em>Fleet is full. Each launch pad adds room for ${G.CONFIG.rocketsPerPad}.</em>`;
    const next = G.CONFIG.rockets[S.rocketLevel + 1];
    if (next) {
      const ok = b.level >= S.rocketLevel + 1;
      h += btn('upgradeFleet', `Upgrade fleet to ${esc(next.name)} · ${money(next.upgrade)}`, '', !ok || S.cash < next.upgrade ? 'poor' : '');
      h += `<em>${ok ? `${next.payload} satellites a launch${next.refurb ? '' : ', no refurbishing'}. Needs a level ${S.rocketLevel + 1} pad to launch.` : `Needs this factory at level ${S.rocketLevel + 1}.`}</em>`;
    }
    h += storedRows(b);
  } else if (b.type === 'hangar') {
    h += `<p class="status">Refurbishing takes ${secs(G.refurbTime())} (all hangars together: strength ${G.hangarStrength()})</p>`;
    const rs = S.rockets.filter((x) => x.dest === b.id && ['toHangar', 'needsRefurb', 'refurb'].includes(x.st));
    if (rs.length) h += `<h3>In this hangar</h3>` + rs.map((r) => `<div class="rk"><div class="rk-row"><b>${esc(rname(r))}</b><span>${esc(rocketStatus(r))}</span></div>` +
      (r.st === 'needsRefurb' ? btn('refurbish', 'Refurbish', `data-id="${r.id}"`, 'go') : '') + '</div>').join('');
    h += storedRows(b);
  } else if (b.type === 'depot') {
    const pad = G.depotPad(b), store = G.lvl(b).store, fuel = Math.floor(b.fuel || 0), room = store - fuel;
    h += `<p class="status">${fuel} / ${store} fuel</p>${bar(fuel, store)}`;
    h += pad ? `<p class="blurb">Piped to the launch pad. A ${G.rocketSpec().name} uses ${G.rocketSpec().fuel}.</p>`
      : `<p class="status warn">Not piped to a pad: move it within ${G.CONFIG.depotRange} m of one.</p>`;
    h += btn('buyFuel', room > 0 ? `Fill up · ${room} fuel · ${money(room * G.CONFIG.fuelPrice)}` : 'Full', `data-id="${b.id}"`, room <= 0 || S.cash < G.CONFIG.fuelPrice ? 'poor' : 'go');
  }
  h += `<h3>Building</h3>`;
  if (b.level < G.MAX_LEVEL) {
    const cost = G.upgradeCost(b);
    h += btn('upgrade', `Upgrade to level ${b.level + 1} · ${money(cost)}`, `data-id="${b.id}"`, `up${S.cash < cost ? ' poor' : ''}`) + `<em>${esc(levelNote(b, b.level + 1))}</em>`;
  } else h += `<p class="status">Top level</p>`;
  return h + btn('move', `Move · ${money(G.moveCost(b))}`, `data-id="${b.id}"`, 'ghost-btn') + `<em>Moving rebuilds it in its new place (${secs(G.TYPES[b.type].build)}).</em>`;
}
function overview() {
  const S = G.state;
  let h = `<h2>Your spaceport</h2><p class="blurb">Click a building to use it: load and buy rockets at the factory, launch from a pad, refurbish in the hangar, buy fuel at the depot.</p>`;
  h += `<h3>Fleet · ${esc(G.rocketSpec().name)}</h3>` + (S.rockets.length ? S.rockets.map((r) => {
    const at = rocketPlace(r), b = at && G.byId(at);
    return `<div class="rk"><div class="rk-row"><b>${esc(rname(r))}</b><span>${esc(rocketStatus(r))}</span></div>` +
      (b ? btn('select', `Go to the ${esc(G.TYPES[b.type].name.toLowerCase())}`, `data-id="${b.id}"`, 'ghost-btn') : '') + '</div>';
  }).join('') : '<p class="blurb">No rockets. Buy one at the rocket factory.</p>');
  return h;
}

// ---------------------------------------------------------------- render
// only touch the page when something changed, so a button is never replaced under the mouse
function setHTML(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
let lastBuildKey = '';
function render() {
  const S = G.state;
  const income = S.orbit * G.CONFIG.incomePerSat;
  setHTML($('#stats'), [
    ['Cash', money(S.cash)], ['Income', money(income) + '/s'], ['Earned', money(S.earned)], ['In orbit', S.orbit],
    ['Rockets', `${S.rockets.length}/${G.fleetCap()}`], ['Launches', S.launches],
  ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join(''));

  const key = G.ORDER.map((t) => G.price(t) + ':' + (S.cash >= G.price(t)) + ':' + (S.earned >= G.unlockAt(t)) + ':' + G.unlockAt(t)).join() + (UI.mode ? UI.mode.kind + (UI.mode.type || '') : '');
  if (key !== lastBuildKey) {
    lastBuildKey = key;
    $('#build-list').innerHTML = G.ORDER.map((t) => {
      const p = G.price(t), on = UI.mode && UI.mode.kind === 'place' && UI.mode.type === t, need = G.unlockAt(t), locked = S.earned < need;
      return `<button data-act="place" data-type="${t}" class="bitem${on ? ' on' : ''}${S.cash < p || locked ? ' poor' : ''}${locked ? ' locked' : ''}" title="${esc(G.TYPES[t].blurb)}">
        <span class="ico ico-${t}"></span><span class="nm">${esc(G.TYPES[t].name)}${locked ? `<small>Unlocks at ${money(need)} earned</small>` : ''}</span><span class="pr">${locked ? '🔒' : money(p)}</span></button>`;
    }).join('');
  }
  const land = $('#btn-land');
  const landOn = !!(UI.mode && UI.mode.kind === 'land'), landLocked = S.earned < G.CONFIG.landUnlock;
  const per = G.cellPrice() * 40;   // 40 cells = 1,000 m2
  setHTML(land, landLocked ? `Buy land 🔒<small>Unlocks at ${money(G.CONFIG.landUnlock)} earned</small>`
    : landOn ? 'Drag a box on the map…<small>It must touch your land · Esc to stop</small>'
      : `Buy land<small>${money(per)} per 1,000 m² of buildable ground</small>`);
  land.classList.toggle('on', landOn);
  land.classList.toggle('poor', landLocked || S.cash < per);

  const b = UI.selected ? G.byId(UI.selected) : null;
  if (!b) UI.selected = 0;
  setHTML($('#info'), b ? buildingInfo(b) : overview());
}

// ---------------------------------------------------------------- events
const ACTS = { loadSats: 1, launch: 1, refurbish: 1, upgrade: 1, buyRocket: 1, upgradeFleet: 1, buyFuel: 1 };
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const a = el.dataset.act;
  if (a === 'place') {
    const t = el.dataset.type;
    if (G.state.earned < G.unlockAt(t)) { toast(`Another ${G.TYPES[t].name.toLowerCase()} unlocks at ${money(G.unlockAt(t))} earned`, 'bad'); return; }
    if (UI.mode && UI.mode.kind === 'place' && UI.mode.type === t) UI.setMode(null);
    else { UI.selected = 0; UI.setMode({ kind: 'place', type: t, rot: 0 }); if (G.state.cash < G.price(t)) toast(`You need ${money(G.price(t))} for this`, 'bad'); }
  } else if (a === 'move') {
    const b = G.byId(Number(el.dataset.id));
    const why = b && G.busyWith(b);
    if (why) toast(why, 'bad');
    else if (b) { UI.setMode({ kind: 'move', id: b.id, rot: b.rot }); toast(`Pick the new place · moving costs ${money(G.moveCost(b))}`); }
  } else if (a === 'select') {
    UI.selected = Number(el.dataset.id);
  } else if (ACTS[a]) {
    const r = G.act(a, { id: Number(el.dataset.id), pad: Number(el.dataset.pad) });
    if (!r.ok) toast(r.msg, 'bad');
  }
  render();
});
$('#btn-land').onclick = () => {
  if (G.state.earned < G.CONFIG.landUnlock) { toast(`Land unlocks at ${money(G.CONFIG.landUnlock)} earned`, 'bad'); return; }
  UI.selected = 0; UI.setMode(UI.mode && UI.mode.kind === 'land' ? null : { kind: 'land' });
};
$('#btn-overview').onclick = () => { if (UI.view && UI.view.overview) UI.view.overview(); };
$('#btn-menu').onclick = () => { $('#menu').hidden = !$('#menu').hidden; };
$('#btn-reset').onclick = () => {
  $('#menu').hidden = true;
  modal('<h2>Reset your save?</h2><p>This erases your spaceport and starts again from the first launch pad. It cannot be undone.</p>',
    [['Keep playing', null], ['Erase and restart', () => G.act('reset'), 'danger']]);
};
$('#btn-credits').onclick = () => {
  $('#menu').hidden = true;
  modal(`<h2>Credits</h2><p>Game design: Bryce de Bruyn. Code and 3D models: made with Claude (all models are original).</p>
    <p>3D engine: <a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (MIT).</p>
    <p>Fan-made game. Not affiliated with SpaceX. Falcon 9, Falcon Heavy and Starship are names used by SpaceX.</p>`, [['Close', null]]);
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('#modal').hidden) $('#modal').hidden = true; else if (UI.mode) UI.setMode(null); else { UI.selected = 0; render(); } }
  if ((e.key === 'r' || e.key === 'R') && UI.mode && UI.mode.kind !== 'land') { UI.mode.rot = (UI.mode.rot + 1) % 4; if (UI.hoverCell) UI.hover(...UI.hoverCell); }
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#menu, #btn-menu')) $('#menu').hidden = true; });

// ---------------------------------------------------------------- start
function webglOk() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
async function startView() {
  const el = $('#view');
  const force2d = new URLSearchParams(location.search).get('view') === '2d';
  try {
    if (force2d || !webglOk()) throw new Error(force2d ? '2D view asked for' : 'WebGL not available');
    const m = await import('gulf/view3d');
    UI.view = await m.init(el, UI); UI.viewKind = '3d';
  } catch (err) {
    if (!force2d) console.warn('3D view failed, using the 2D map instead:', err);
    el.innerHTML = '';
    const m = await import('gulf/view2d');
    UI.view = m.init(el, UI); UI.viewKind = '2d';
  }
  document.body.classList.add('ready');
}
render();
setInterval(render, 250);
startView();
if (G.awayMs > 60000) {
  const h = G.awayMs / 3600000, txt = h >= 1 ? `${h.toFixed(1)} hours` : `${Math.round(G.awayMs / 60000)} minutes`;
  setTimeout(() => toast(`Welcome back! You were away ${txt}. The spaceport paused while you were gone.`, '', 8000), 600);
}
if (window.innerWidth < 900) {
  modal('<h2>Made for desktop</h2><p>Gulfside Spaceport is built for a computer with a mouse. It may be hard to play on a small screen.</p>', [['Continue anyway', null]]);
}
