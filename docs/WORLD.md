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

- **Physical device performance unverified:** Automated checks ran in headless Chromium with SwiftShader software WebGL. Real GPU frame pacing on Xbox Series X Edge, Android Chrome, iPad mini Safari, and Insignia Fire TV Firefox remains pending physical device testing.
- **Macro farmland texture resolution:** The 4 km × 4 km painted terrain map (`1024×1024` High / `512×512` Medium & Low) provides crisp mid/high-altitude readability while staying under 10 MB GPU memory; adding a tiled close-range grass detail normal/micro-map is an easy future enhancement during Phase 1 flight polish.
- **Static river surface:** River water uses a procedural ripple texture and specular sheen; animated flow UV scrolling and dynamic shadow cascades can be layered once aircraft integration lands.
