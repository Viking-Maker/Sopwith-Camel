# Countryside and Airfield (A04)

**Sector:** Vert Galant Forward Field — Picardy & Flanders Airfield Sector (`4 km × 4 km`)  
**Interactive route:** `/world/`  
**Module:** `src/world/` (pure terrain math + Three.js world factory) and `src/world-preview/` (standalone aerial inspection screen)

## Artistic & Historical Reference Notes

The Western Front sector evokes early-20th-century WWI aviation paintings of northern France (Picardy / Somme / Flanders) with warm atmospheric perspective, clear VFR landmarks, and strong figure-ground contrast for dark-olive biplanes:

- **Vert Galant RFC Forward Airfield (600 m × 90 m grass strip):** Historical Royal Flying Corps forward fields near Amiens and Arras (such as Vert Galant and Bertangles) used graded meadow strips rather than paved runways, lined along one edge by temporary timber-and-canvas **Bessonneau hangars**, mechanics' bell tents, a wooden squadron operations hut, fuel drums, supply crates, white chalk airfield circle, landing T, and a cloth windsock on a tall timber mast.
- **Somme-inspired meandering river & stone arch bridge:** A sinuous valley river at `-4.2 m` elevation crossed perpendicularly by a 5-pier French stone bridge carrying the packed chalk-dirt road east toward farmstead ridges.
- **Beauval Church Village & Saint-Leger Hamlet:** Clustered cream-limestone French cottages with terracotta gable roofs anchored by a tall slate church steeple rising ~30 m above ground for long-range visual orientation.
- **Patchwork farmland & copses:** Angled cereal, pasture, clover, and plowed-earth fields bordered by hedgerows, riverbank poplars, and woodland copses (`Bois de la Cote`), kept strictly clear of the airfield apron and 360 m north/south takeoff and final-approach corridors.
- **Asset provenance:** 100% original procedural Three.js geometry and HTML Canvas 2D textures generated locally in `src/world/`. No third-party models, licensed textures, or runtime AI services are required.

*Note on verified dimensions vs. stylized approximations:* World coordinates follow the shared project convention (`1 unit = 1 meter`, `+Y` up, `-Z` forward/north takeoff heading, `+X` east). The 600 m × 90 m grass landing strip and ~22 m × 20 m Bessonneau hangar footprints reflect historically typical WWI RFC forward squadron dimensions; terrain hill amplitudes (up to ~35–45 m across 4 km), tree/cottage clustering, and cloud heights (`370–590 m`) are tuned for enjoyable low-altitude arcade-sim visibility and readability on TV and phone displays.

## Shared Deterministic Terrain & Airfield API

`src/world/terrain.ts` has **zero Three.js or DOM dependencies** so flight physics, takeoff/landing collision, AI navigation, and Phase 4 airfield service logic can consume exact ground heights and zones directly:

- `WESTERN_FRONT_AIRFIELD` / `WESTERN_FRONT_WORLD_SPEC` — Data-driven airfield bounds (`runwayBounds`, `serviceZoneBounds`, `takeoffSpawn: [0, 0, 210]`, `windsockPosition`, `hangars`) and 6 named landmarks.
- `sampleTerrainHeight(x, z, spec?)` — Deterministic ground elevation in meters (`0.0 m` strictly flat across the entire runway and service apron; carved below `-4.2 m` along the meandering river; rolling Picardy hills around the perimeter).
- `sampleTerrainNormal(x, z, spec?)` — Finite-difference surface unit normal `[nx, ny, nz]`.
- `sampleSurfaceType(x, z, spec?)` — Returns `'runway' | 'apron' | 'road' | 'river' | 'village' | 'forest' | 'farmland'`.
- `isPointOnRunway(x, z, airfield?)` / `isPointInServiceZone(x, z, airfield?)` — Horizontal operational zone checks ready for landing detection and repair/resupply rules.

## 3D World Factory (`src/world/countryside-world.ts`)

`createCountrysideWorld(options?)` returns a `CountrysideWorldInstance` exposing:
- Named groups: `terrain`, `airfield`, `countryside`, `water`, `clouds`, `zoneGuides`.
- Runtime controls: `setEnvironment({ windSpeedMps, windDirectionRad, timeOfDay })`, `update(deltaSeconds)` (live vertex-deformed windsock flutter + drifting cumulus deck), `setZoneGuidesVisible(visible)`, `setWireframe(enabled)`, `getStats()`, and idempotent GPU `dispose()`.

## Measured Performance & Quality Presets

Measured in Chromium (SwiftShader WebGL 2) on `/world/` at `1280×720` via `window.__WORLD_PREVIEW__.getMetrics()`:

| Preset | Terrain Grid | Triangles | Instanced Objects (Trees / Cottages / Clouds) | World Est. Draw Calls | Actual Renderer Draw Calls | Est. GPU Memory |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **High** | `128 × 128` | `127,392` | `1,986` | `19` | `16` | `9.64 MB` |
| **Medium** | `96 × 96` | `71,976` | `1,120` | `19` | `16` | `5.35 MB` |
| **Low** | `64 × 64` | `27,496` | `524` | `17` | `14` | `4.01 MB` |

Static airfield structures are merged by material into 6–7 draw calls, trees/cottages/clouds use `THREE.InstancedMesh` (only 5 instanced draw calls total across up to 1,986 objects), and shadows update on demand via `THREE.PCFShadowMap` to avoid unnecessary per-frame shadow-map churn on mobile browsers and lower-powered televisions.

## Interactive `/world/` Preview Controls

- **Mouse / Touch:** Drag to orbit · Scroll wheel or two-finger pinch to zoom · Double-click to reset camera.
- **Keyboard:** `WASD` pan · Arrow keys orbit · `+`/`-` zoom · `1`–`7` camera viewpoints · `T` cycle sky (`Morning` / `Midday` / `Dusk`) · `G` toggle runway & service zone guides · `F` wireframe · `H` toggle HUD · `R` reset camera.
- **Xbox Controller:** Left Stick orbit · Right Stick pan · `LT`/`RT` zoom · `LB`/`RB` cycle viewpoints · `D-Pad` + `A` navigate/activate buttons · `X` cycle sky · `Y` toggle zone guides · `B` reset camera · `Start` hide/show HUD.

## Visual Inspection Captures

| Airfield Overview (High) | Hangar Apron & Windsock |
| --- | --- |
| ![Airfield Overview](screenshots/a04/01-airfield-overview.png) | ![Hangar Apron](screenshots/a04/03-hangar-apron.png) |

| High-Altitude VFR Vista | Somme Stone Arch Bridge |
| --- | --- |
| ![High Altitude](screenshots/a04/04-high-altitude.png) | ![River & Bridge](screenshots/a04/05-river-bridge.png) |

| Beauval Church Village | Dusk Lighting & Zone Guides |
| --- | --- |
| ![Village Church](screenshots/a04/06-village-church.png) | ![Dusk & Zone Guides](screenshots/a04/07-dusk-zone-guides.png) |

| Low Quality Preset | Compact Landscape Phone (`640×360`) |
| --- | --- |
| ![Low Quality](screenshots/a04/08-low-quality.png) | ![Phone Landscape](screenshots/a04/09-phone-landscape.png) |

## Known Limitations & Follow-Up

- **Physical device performance unverified:** Automated checks ran in headless Chromium with SwiftShader software WebGL. Real GPU frame pacing on the [required devices](TESTING.md#physical-device-matrix) (Xbox Series X Edge, Android phone Chrome, iPad mini 4 Safari 15) remains pending physical device testing.
- **Macro farmland texture resolution:** On the recommended `8 km × 8 km` sector, the painted macro terrain map scales to `2048×2048` (High, `3.9 m/px`), `1024×1024` (Medium, `7.8 m/px`), and `512×512` (Low, `15.6 m/px`); expanding to `20 km × 20 km` without tiled/streamed terrain textures stretches texel density to `9.8–39 m/px`.
- **Static river surface:** River water uses a procedural ripple texture and specular sheen; animated flow UV scrolling and dynamic shadow cascades can be layered in later polish.

---

## Expanded Western Front Battlefield (AG17)

**Recommended production sector:** `8 km × 8 km` (`WESTERN_FRONT_SECTOR_SPECS['8km']`, default)  
**Fallback / repeatable baseline:** `4 km × 4 km` (`WESTERN_FRONT_SECTOR_SPECS['4km']`, `?sector=4km`)  
**Isolated map-size experiment:** `20 km × 20 km` (`WESTERN_FRONT_SECTOR_SPECS['20km']`, `?sector=20km`)

### Deterministic Expanded World Data (`src/world/terrain.ts`)

- **Vert Galant preserved verbatim:** `WESTERN_FRONT_AIRFIELD` geometry (`600 m × 90 m` grass strip, `serviceZoneBounds`, `takeoffSpawn: [0, 0, 210]`, `windsockPosition`, 3 Bessonneau hangars), 360 m north/south approach/departure clearance corridors, and `0.0 m` flat plateau terrain sampling are identical across all three sector presets.
- **Operational-zone landmarks (synced with AG15/AG16 maps):** Preserves all 6 original landmarks (`Vert Galant RFC Airfield`, `Somme Stone Bridge`, `Saint-Leger Hamlet`, `Beauval Church Village`, `La Ferme Rouge`, `Bois de la Cote`) and adds `Vert Galant Depot` (`[-420, 9, -520]`), `Somme Front Line` (`[-460, 14, -1040]`), and `Allied Field Battery` (`[-1080, 18, -820]`), plus deterministic country roads, supply routes, Picardy supply railway, and opposing Allied/Central Powers front-line trench belts aligned with the 1 km capture line (`z = -1000`).
- **Outer-sector landmarks (`extendedLandmarks`):** Adds `Bapaume Forward Strip` (Central Powers forward airfield at `[520, 14, -2550]`, coordinated with Astra19's forward-strip narrative), `Albert Railhead`, `Pozières Crossroads`, `Thiepval Ridge Trenches`, `Bray Stone Crossing` (second stone bridge over the Somme at `z = -1820`), `Bois d'Albert`, `Péronne Supply Yard`, and `Doullens Mill`.
- **Seamless terrain at low altitude:** Expanded sectors (`> 4 km`) use a single watertight heightfield grid with a smooth monotonic cubic center-weighted warp (`warpAlpha = 0.52` on 8 km, `0.72` on 20 km) and linear world-space UVs. This eliminates LOD seams and T-junctions while keeping vertex spacing near Vert Galant, the Somme river, and the front-line trenches finer (`~24 m` at 8 km High) than the 4 km uniform grid (`31.25 m`).
- **Mission balance & campaign saves unchanged:** `src/physics/sector.ts`, `src/campaign/sector.ts`, `src/campaign/storage.ts`, and `orders` coordinates remain untouched.

### Repeatable Route Benchmarks (`4 km` vs `8 km` vs `20 km`)

Measured on `/world/` at `1280×720` in headless Chromium (SwiftShader WebGL 2) across a 6-viewpoint, 18-frame repeatable route after 4 warmup frames:

| Sector | Quality | Load (ms) | Median / p95 Frame (ms) | World / Scene Draw Calls | Triangles | Instanced Objects | Est. GPU Memory | JS Heap Used |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **4 km (Before baseline)** | High | 2,814 | 0.4 / 1.3 | 19 / 20 | 127,392 | 1,986 | 9.64 MB | 13.97 MB |
| **4 km (Before baseline)** | Medium | 2,391 | 0.8 / 4.8 | 19 / 20 | 71,976 | 1,120 | 5.35 MB | 13.49 MB |
| **4 km (Before baseline)** | Low | 6,226 | 0.5 / 1.0 | 17 / 18 | 27,496 | 524 | 4.01 MB | 15.15 MB |
| **4 km (After fallback)** | High | 2,188 | 0.5 / 1.5 | 19 / 20 | 127,392 | 1,986 | 9.64 MB | 11.50 MB |
| **4 km (After fallback)** | Medium | 6,908 | 0.5 / 0.6 | 19 / 20 | 71,976 | 1,120 | 5.35 MB | 15.73 MB |
| **4 km (After fallback)** | Low | 6,250 | 0.5 / 1.2 | 17 / 18 | 27,496 | 524 | 4.01 MB | 11.33 MB |
| **8 km (Recommended)** | High | 3,040 | 0.5 / 1.6 | 23 / 24 | 196,336 | 3,058 | 26.42 MB | 11.88 MB |
| **8 km (Recommended)** | Medium | 3,521 | 0.6 / 1.2 | 23 / 24 | 114,136 | 1,768 | 9.98 MB | 16.40 MB |
| **8 km (Recommended)** | Low | 7,301 | 0.5 / 0.9 | 21 / 22 | 47,296 | 848 | 4.53 MB | 15.55 MB |
| **20 km (Experiment)** | High | 3,033 | 0.5 / 0.9 | 23 / 24 | 278,696 | 4,288 | 26.91 MB | 19.40 MB |
| **20 km (Experiment)** | Medium | 10,337 | 0.5 / 1.2 | 23 / 24 | 161,220 | 2,508 | 10.27 MB | 13.82 MB |
| **20 km (Experiment)** | Low | 8,321 | 0.7 / 1.1 | 21 / 22 | 65,940 | 1,208 | 4.67 MB | 16.07 MB |

*Note: Headless SwiftShader CPU timings validate draw-call, geometry, memory, and load-scaling regressions; real GPU frame pacing on physical Xbox Series X Edge, Android phone Chrome, and iPad mini 4 Safari 15 must still be verified on hardware.*

### Sector Size Recommendation

- **Adopt `8 km × 8 km` for production:** Quadruples the battlefield area while adding only **+4 draw calls** (`23` world / `24` scene total), keeping Medium GPU memory at `9.98 MB` and Low at `4.53 MB`, preserving `3.9 m/px` High macro texture detail, and providing `2.4 km` of rich rolling countryside beyond the active 1.6 km flight perimeter.
- **Keep `4 km × 4 km` available:** Preserved as a selectable fallback preset (`?sector=4km` or the `Sector` toggle on `/world/`) with identical baseline budgets (`9.64 / 5.35 / 4.01 MB`).
- **Defer `20 km × 20 km` adoption:** Kept isolated as an opt-in experiment (`?sector=20km`). Without tiled terrain texture streaming, a single macro map stretched over 20 km degrades to `9.8 m/px` (High) / `39 m/px` (Low) and doubles triangle/instance counts (`278,696` tris, `4,288` instances) with longer cold rebuilds (`10.3 s` Medium under SwiftShader).

### Before and After Route Comparisons

| Before (`4 km` High Altitude) | After (`8 km` High Altitude — Trenches, Depot, Rail & North Bridge) |
| --- | --- |
| ![Before High Altitude](screenshots/ag17/before-02-high-altitude.png) | ![After High Altitude](screenshots/ag17/after-02-high-altitude.png) |

| Before (`4 km` Airfield Overview) | After (`8 km` Airfield Overview — Preserved Vert Galant) |
| --- | --- |
| ![Before Airfield](screenshots/ag17/before-01-airfield-overview.png) | ![After Airfield](screenshots/ag17/after-01-airfield-overview.png) |

| New: Somme Front Trenches & No-Man's-Land | New: Vert Galant Supply Depot & Picardy Railway |
| --- | --- |
| ![Front Trenches](screenshots/ag17/after-05-front-trenches.png) | ![Supply Depot](screenshots/ag17/after-06-supply-depot.png) |

---

## Flyable Airspace & Outer-Sector Navigation (AG17.5)

Flight boundaries are derived dynamically from the active terrain bounds (`deriveSectorEnvelope(sizeMeters)` in `src/physics/sector.ts`) using Chebyshev axis distance (`max(|x|, |z|)`) so all four corners remain accessible.

### Terrain Size vs. Usable Flight Limits

| Sector Preset | Terrain Extent | Half-Extent | Turning Margin | Smooth Turn Start | Release Threshold | Ground Edge Limit | Campaign AI Boundary Radius | Local Duel Area (`FIRST_CONTACT_AREA`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **4 km (Fallback, `?sector=4km`)** | `4,000 m × 4,000 m` | `±2,000 m` | `400 m` | `1,600 m` | `1,400 m` | `1,990 m` | `1,900 m` | `1,900 m` |
| **8 km (Production default)** | `8,000 m × 8,000 m` | `±4,000 m` | `400 m` | `3,600 m` | `3,400 m` | `3,990 m` | `3,900 m` | `1,900 m` |
| **20 km (Experimental, `?sector=20km`)** | `20,000 m × 20,000 m` | `±10,000 m` | `400 m` | `9,600 m` | `9,400 m` | `9,990 m` | `9,900 m` | `1,900 m` |

- **Validated 400 m turning margin:** Automated physics regressions (`src/physics/sector.test.ts`) exercise all four edges, all four corners, low-altitude turns, inward flight, and worst-case boosted outward dives (`> 68 m/s`, 20° dive). Peak straight-edge excursion stays inside `3,713 m` (`> 286 m` inside the `4,000 m` rim) and peak NE-corner boosted dive excursion reaches `3,794 m` (`> 206 m` inside the rim) without teleporting, abrupt reversals, or any new warning banner. Keeping `400 m` preserves full corner accessibility and AG17.5 thresholds.
- **Seamless horizon skirt:** A lightweight `countryside_horizon_skirt` ring (+1 draw call, tucked 40 m under the rim and extending `3,200 m` outward) prevents finite terrain edges from appearing in oblique wide-FOV chase or cockpit turns near `±3,600 m`.
- **Unchanged mission rules:** Airfield Defence (`1 km` perimeter), Combat Patrol (`300 m` radius at `z = -850`), Interception (`180 s` timer), capture line (`z = -1,000`), supply effects, fuel consumption, and campaign save schema remain unchanged.
- **Outer-sector map projections (AG15/AG16):** `briefing-map.ts` and `tactical-map.ts` keep the `3 km × 2.5 km` operational chart (`500 m` grid, `1 km` scale bar) near Vert Galant for readable mission objectives, and automatically switch to an isotropic `8 km` sector chart (`1 km` grid, `2 km` scale bar, `±3.6 km` flyable limit, Bapaume Forward Strip, Albert Railhead, and outer landmarks) in Free Flight or whenever the player or a spotted contact enters the outer sector. Pilots can toggle between `Sector 8 km` and `Airfield 3 km` with mouse, touch, keyboard, or controller D-pad.

### Reproducible Free Flight Round Trip & Browser Emulation Frame Timing

Verified via `e2e/ag17-5-airspace.spec.ts` on `/flight/` (`1280×720`, headless Chromium SwiftShader WebGL 2):

1. Depart Vert Galant `(0, 300, 210)` north past the old 1,600 m limit `(0, 300, -1700)` (`returning === false`).
2. Fly over **Bapaume Forward Strip** `(520, 240, -2550)`, pause, and inspect the 8 km Sector Map (player un-clamped, home bearing `191° · 2,668 m`).
3. Fly southwest over **Albert Railhead** `(-2150, 240, 1650)`, pause, and inspect the 8 km Sector Map (player un-clamped, home bearing `052° · 2,769 m`).
4. Exercise the northern boundary `(0, 260, -3610)` in both **Chase** and **Cockpit** views (`returning === true`, seamless atmospheric horizon) and return to Vert Galant.
5. Verify `?sector=4km` fallback engages `SectorTurn` at `1,600 m` and releases inside `1,400 m`.

| Free Flight Sector (Chromium SwiftShader `1280×720`) | Median Frame (ms) | p95 Frame (ms) |
| --- | ---: | ---: |
| **4 km Fallback (`?sector=4km`)** | `300.0` | `333.3` |
| **8 km Production (default)** | `350.0` | `433.3` |

*Note: Above timings are headless Chromium SwiftShader CPU WebGL emulation checks and do not establish physical GPU performance on Xbox Series X Edge, Android Chrome, or iPad mini 4 Safari 15.*

| Bapaume Forward Strip (Chase) | Bapaume Sector Map (8 km) |
| --- | --- |
| ![Bapaume Chase](screenshots/ag17-5/01-bapaume-chase.png) | ![Bapaume Sector Map](screenshots/ag17-5/02-bapaume-sector-map.png) |

| Albert Railhead (Chase) | Albert Sector Map (8 km) |
| --- | --- |
| ![Albert Chase](screenshots/ag17-5/03-albert-chase.png) | ![Albert Sector Map](screenshots/ag17-5/04-albert-sector-map.png) |

| Northern Boundary Turn (Chase) | Northern Boundary Turn (Cockpit) |
| --- | --- |
| ![Boundary Chase](screenshots/ag17-5/05-boundary-chase.png) | ![Boundary Cockpit](screenshots/ag17-5/06-boundary-cockpit.png) |


