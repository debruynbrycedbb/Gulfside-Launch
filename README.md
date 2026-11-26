# Gulfside Spaceport

A relaxed desktop browser game: grow a small launch site on a made-up Gulf Coast shore into a busy spaceport. Place buildings, buy land, buy and load rockets, launch them by hand, and refurbish the boosters that land back on the pad. Every satellite in orbit pays forever.

Fan-made. Not affiliated with SpaceX. Falcon 9 is a name used by SpaceX.

## Play online
https://debruynbrycedbb.github.io/Gulfside-Launch/ (desktop browser, mouse).

## Play locally
No build step. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Desktop browser with a mouse recommended.

## Publish on GitHub Pages
Push to `main`, then in the repo: Settings → Pages → Source "Deploy from a branch", branch `main`, folder `/ (root)`. Bump the `?v=` number on every changed file link in `index.html` before each push.

## How it plays
Click a building to use it; each building shows only its own information and buttons. With nothing selected, the side panel lists the fleet with a button to go to each rocket's building.
- **The loop (by hand):** at the **rocket factory** buy a rocket and load it with satellites ($15K each) → at a **launch pad** press **Launch** (the pad needs enough fuel in the depots piped to it) → the rocket rolls along the road to the pad, fuels, counts down and launches → the satellites earn $100/s each, forever → the booster lands back on the pad and a truck drives it to a hangar → in the **hangar** click **Refurbish** → load it again. Starship needs no refurbishing: it goes straight back into storage.
- **Rockets** (the whole fleet upgrades at once, at the factory): Falcon 9 (10 satellites, $150K, 150 fuel), Falcon Heavy (25, $400K, 350 fuel, upgrade $1M, needs a level 2 factory and pad), Starship (60, $1.2M, 800 fuel, upgrade $5M, needs level 3 factory and pad). The fleet can hold 2 rockets per launch pad.
- **Fuel** is bought at a fuel depot ($200 a unit, "Fill up"). A depot must stand within 60 m of a launch pad and is piped to the nearest one. Fueling takes 15 s divided by the levels of all depots piped to that pad (at least 4 s).
- **Buildings** have fixed prices (pad $250K, factory $120K, hangar $150K, depot $80K) and three levels; click one to upgrade it. You start with one of each; more unlock at milestones of total money earned: another pad at $3M/$15M/$60M, factory $5M/$25M/$100M, hangar $1.5M/$8M/$40M, depot $1M/$5M/$20M.
  - Launch pad: launches rockets up to its level. Upgrades $600K and $2.5M.
  - Rocket factory: decides which rocket the fleet can upgrade to. Upgrades $400K and $1.5M.
  - Refurbishment hangar: refurbishing takes 60 s divided by the levels of all your hangars (at least 10 s). Upgrades $300K and $1M.
  - Fuel depot: holds 400/800/1,200 fuel. Upgrades $200K and $700K.
- **Moving** a building costs a quarter of its price, and it is rebuilt in its new place (its build time). A building can't be moved while a rocket is on it, in it or stored in it.
- **Land** unlocks at $1M earned. You start with the 200 × 200 m Home square. Click "Buy land" and drag a box on the map: it must touch land you own, and you pay only for the dry, buildable ground inside it (water, wetland and beach come free but can't be built on). Land costs 3% of your cash per 1,000 m² of buildable ground (at least $20K). A bulldozer, wheel loader and excavator then clear it (10 to 90 s); you can build once they have passed.
- **Map:** a 900 × 900 m playable area traced from the designer's coastline reference image, inside 3.6 km of matching scenery. The opening view copies the image's camera; "Whole map" flies back to it. Zoom and panning are limited so the edge of the scenery never shows.
- **Roads** lay themselves: every door joins the road network, every factory and hangar has a road to every launch pad, and the trucks drive along them. They join the main road exactly where it is drawn.
- **Saving:** automatic, every 5 seconds and when you close the tab (`localStorage` key `gulfside-spaceport-v4`, save format v6; older v4/v5 saves are moved over on load). The game pauses while closed: no offline earnings. Menu (⋯) → Reset save starts again.

## Controls
- Left-drag: move the map. Scroll: zoom (towards the cursor). The camera angle is fixed.
- Click a building to see what it is doing. "Whole map" zooms back out.
- Placing or moving: the ghost is green where it fits. `R` rotates, `Esc` cancels.

## Files
- `map.js`: the traced map (terrain per 5 m cell, the Home square, main road, where the starting buildings stand, and a 10 m grid of the scenery for bushes). Generated, do not edit by hand.
- `index.html`: page, import map (Three.js 0.160.0 from jsDelivr) and cache-busting versions.
- `game.js`: all rules, balance numbers (the `CONFIG` block at the top), map, saving. Exposes `window.Game` with `act(action, arg)`.
- `ui.js`: panels, build menu, placing, moving and buying land. Starts the 3D view and falls back to the 2D map if 3D fails.
- `view3d.js`: the Three.js world (ground, water, land edge, land tracing, roads, buildings, rockets, camera).
- `view2d.js`: top-down 2D fallback map. Force it with `?view=2d`.
- `style.css`: the interface.
- `assets/models/*.glb`: the building, rocket and machine models and `ground.glb` (terrain with its baked texture), all made in Blender from code (sources live outside this repo). New models are listed in `READY` at the top of `view3d.js` once they are in this folder; until then the level-1 model or a simple stand-in is used.
- `assets/map/water.png`, `water_outer.png`: depth, channel and surf data for the water shader (playable map and scenery).

## Testing and debug
- `?speed=10` runs the simulation 10 times faster (up to 100).
- `?view=2d` forces the 2D map.
- `?save=test` plays in a separate save slot, so testing never touches the real save.
- In the console: `Game.state`, `Game.debug.cash(1e6)`, `Game.debug.advance(600)` (skip 10 minutes), `Game.debug.pause(true)`, `View3D.flyTo(x, z, distance)`, `View3D.overview()`.

## Balancing tips
All numbers are in `CONFIG` and `TYPES` at the top of `game.js`: rocket and satellite prices, payloads and fuel per rocket level, fuel price, fuel and refurbishing times, depot range, move cost, the milestone unlocks (`landUnlock`, `unlocks`), building prices and what each level does, and the land share of cash (`landCashShare`, `landMinPer1000`). The cash flow is still to be tuned.

## Credits
- Game design: Bryce de Bruyn.
- Code and 3D models: made with Claude. All five models (rocket, factory, launch pad, fuel depot, hangar) are original.
- 3D engine: [three.js](https://threejs.org) (MIT licence).
