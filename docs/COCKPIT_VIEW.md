# A11 · Immersive Cockpit View and Historical Gunsight

Task **A11** adds an authentic first-person Sopwith Camel F.1 cockpit experience with a period-appropriate physical RFC ring-and-bead gunsight aligned to real twin-Vickers projectile trajectories, live working analog cockpit instruments, and seamless camera toggling across Free Flight, Target Practice, First Contact, and Quick Dogfight.

## Camera behavior and persistence

- **Initial default:** External **Chase** camera remains the default until the player switches.
- **Pilot eye placement:** Anchored to the existing `plane.attachments.cameras.cockpit` attachment point at `(0, 0.68, 0.18)` m in aircraft local space, using a tighter near clip plane (`0.08 m` in cockpit vs `0.15 m` in chase) to prevent cockpit coaming or windscreen clipping.
- **Pilot geometry handling:** `plane.components.pilot` (leather coat, helmet, goggles, collar, and scarf) is hidden exclusively while cockpit view is active and restored immediately on returning to chase view or rebuilding quality presets.
- **Subtle immersion without motion sickness:** High-frequency rotary engine vibration scales gently with throttle, gun firing, and engine sputter (`~0.001–0.002 m` local displacement), paired with tightly clamped inertial sway (`±0.014 m` lateral, `±0.012 m` vertical) that settles dead-center during level aiming.
- **Natural flight motion and look controls:**
  - Camera follows aircraft banking and pitching naturally.
  - **Right stick / WASD** provides smooth free look (`±115°` yaw, `-35°` to `+55°` pitch) to inspect instruments or scan past the upper wing.
  - **Rear view (`R` / right-stick click)** turns smoothly over the starboard shoulder (`155°` yaw with subtle lateral/vertical clearance lean) for an unobstructed view past the tailplane and rudder.
  - **LT enemy tracking (`Hold LT` / `Shift` / `T` / touch `FOCUS`)** smoothly tracks the Fokker Dr.I within natural pilot neck limits with subtle FOV zoom while airborne, while preserving `LT` as wheel brakes on the ground.
- **Local preference persistence:** Stored in `localStorage` under `sopwith-camel.camera.v1` with resilient fallback to `'chase'` if storage is unavailable, blocked, or corrupt. Explicit `?camera=cockpit` or `?camera=chase` query parameters remain supported for direct testing.

## Controls

| Action | Xbox controller | Keyboard | Touch / UI |
| --- | --- | --- | --- |
| Toggle cockpit / chase view | **Y** (button 3) | **V** | Discreet **Cockpit** / **Chase** button in `#touch` or **Camera** selector in Pause menu |
| Free look | Right stick | WASD | — |
| Hold rear view | Right stick click | R | — |
| Focus enemy (airborne) / Brake (ground) | Hold LT | Hold Shift / T | Hold **FOCUS** / **Brake** |
| Fire twin Vickers guns | Hold RT | Hold F | Hold **FIRE** |

## Cockpit detail and working analog instruments

All cockpit refinements build directly on the existing procedural Sopwith Camel F.1 geometry (`src/aircraft/sopwith-camel.ts`, `src/aircraft/textures.ts`) with **zero added draw calls** (`48` High LOD / `42` Low LOD, staying within existing `≤ 50` / `≤ 44` budgets):

- **Wooden mahogany instrument panel:** Positioned cleanly beneath the stitched leather coaming with four brass mounting screws, stepped brass bezels, and a live `CanvasTexture` (`512×256` High / `256×128` Low) updated only when cockpit view is active and gauge values change.
- **Five working analog RFC gauges:**
  1. **Airspeed Indicator (`MPH`):** `0–140 MPH` driven by live airspeed.
  2. **Altimeter (`ALT`):** Dual-hand `1,000 ft` and `10,000 ft` needles driven by live clearance.
  3. **Tachometer (`RPM`):** Ivory dial (`0–1,600 RPM`) driven by live propeller angular speed and engine condition.
  4. **Oil Pressure (`OIL`):** Tracks throttle and engine health, dropping into the red zone on engine damage/failure.
  5. **Magnetic Compass:** Rotating `N / E / S / W` compass rose beneath a fixed brass lubber triangle.
- **Cockpit surroundings:** Twin Vickers Mk.I breeches, brass feed blocks, cocking handles, central Aldis tubular sight with ocular/objective collars, framed windscreen (`0.22` glass opacity for crisp forward sightlines), animated mahogany propeller and blur disc, spruce cabane struts, cross-bracing wires, and upper wing center cutout.

## Historical physical gunsight alignment

- **Geometry:** A period-appropriate RFC **ring-and-bead** physical sight is mounted directly atop the existing central Aldis optical tube (`attachments.gunsight.rear` at `(0, 0.6789, -0.50)` m and `attachments.gunsight.front` at `(0, 0.6781, -1.00)` m), merged into the existing gunmetal and brass meshes (**0 extra draw calls**).
- **Ballistic alignment:** The sightline from the pilot's eye `(0, 0.680, 0.18)` m through the rear aperture ring and front brass bead intersects the exact midpoint of real C08 `Combat` twin-Vickers rounds (launched at `(±0.125, 0.515, -1.51)` m, `740 m/s` + aircraft velocity, `5 m/s²` drop):
  - At `100 m`: `< 0.12 m` vertical offset (verified in `src/flight/cockpit.test.ts`).
  - At `200 m`: `< 0.08 m` vertical offset (`~0.005 m` nominal convergence).
  - At `280 m`: `< 0.14 m` vertical offset.
- **HUD reticle coordination:** The floating 2D circular `#reticle` is suppressed automatically in cockpit view while the physical 3D sight is active, and preserved unchanged in chase view. The predictive lead pip and directional hit arrows stay active. Sol01 applies the same distance-based enemy identification in chase and cockpit views.

## Verification screenshots (Chromium emulation)

Captured via `e2e/cockpit-view.spec.ts` against the production Vite build:

| Scenario | Screenshot |
| --- | --- |
| Level cockpit flight over Vert Galant | ![Cockpit flight](screenshots/a11/01-cockpit-flight.png) |
| Working analog instruments on mahogany panel | ![Cockpit instruments](screenshots/a11/02-cockpit-instruments.png) |
| Target Practice firing & physical sight alignment | ![Cockpit firing](screenshots/a11/03-cockpit-firing.png) |
| Natural aircraft banking turn | ![Cockpit banking](screenshots/a11/04-cockpit-banking.png) |
| Runway final approach / landing view | ![Cockpit landing](screenshots/a11/05-cockpit-landing.png) |
| First Contact LT enemy tracking & engine damage | ![Cockpit enemy tracking](screenshots/a11/06-cockpit-enemy-tracking.png) |
| Over-the-shoulder rear view (`R`) | ![Cockpit rear view](screenshots/a11/07-cockpit-rear-view.png) |
| Landscape phone layout with touch camera button | ![Landscape phone](screenshots/a11/08-cockpit-landscape-phone.png) |

## Performance, compatibility, and known limitations

- **Draw calls & memory:** Adds `0` draw calls to the Sopwith Camel model (`48` High / `42` Low) and `0` per-frame heap allocations in `Chase.updateCockpit()`. Live analog instrument redraws are skipped entirely in chase view and quantized in cockpit view.
- **Target hardware scope:** Prioritizes Xbox Series X Edge, Android Chrome, and iPad mini 4 Safari 15 per [TESTING.md](TESTING.md#physical-device-matrix) (Fire TV discontinued under T01).
- **Known limitations:**
  - Automated Playwright and Vitest checks run in headless Chromium with simulated gamepad input; physical Xbox Series X Edge, Android Chrome, and iPad mini 4 Safari 15 verification remain required before promotion.
  - Xbox **Y** currently toggles cockpit/chase view; as noted in [CONTROLS.md](CONTROLS.md), target cycling and wingman order bindings will be reconciled before A14.
  - The lead pip stays available in cockpit view. HUD display presets are scheduled for A12 / Astra13.
