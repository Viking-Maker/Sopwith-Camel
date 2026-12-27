# A07 — First Shots, Machine Guns and Target Practice

Task A07 integrates the authoritative C08 [arcade gunnery](GUNNERY.md) simulation (`src/combat/index.ts`) into playable Free Flight (`/flight/`) and adds an optional five-balloon Target Practice range near Vert Galant.

## Architecture and C08 Integration

- **`src/flight/gunnery.ts` (`GunnerySession`)**: Pure TypeScript bridge with zero rendering or DOM dependencies. Reads both Sopwith Camel gun muzzle offsets (`left: (-0.125, 0.515, -1.51)`, `right: (+0.125, 0.515, -1.51)`) from `plane.attachments.gunMuzzles`, steps `Combat` strictly inside `Flight.advance()`'s 60 Hz fixed-step loop right after each `Flight.tick`, passes `flight.previous` as the launch pose with inherited aircraft velocity (`flightTelemetry(pose).velocity` airborne, displacement divided by `STEP_SECONDS` grounded), uses the existing `surface(x, z)` terrain sampler, and consumes `combat.shots` / `combat.impacts` on every tick.
- **`src/flight/gun-effects.ts` (`GunEffects`)**: Pooled, strictly bounded visual renderer using **4 constant instanced draw calls total** (warm muzzle flashes, daytime-readable golden-orange tracer streaks tracking authoritative `Projectile` positions, soft camera-facing radial puff billboards for smoke/dust/sparks, and tumbling painted canvas/wood debris). Pre-allocates all scratch math vectors/matrices to avoid per-frame GC churn.
- **`src/flight/practice-range-view.ts` (`PracticeRangeView`)**: Renders the optional five tethered WWI practice observation balloons with double-sided painted cream/charcoal/crimson fabric bullseyes, shared geometries and procedural canvas textures, gentle buoyant bobbing, and warm emissive hit recoil.
- **`src/audio/gun-sfx.ts` (`createGunAudio`)**: Lightweight procedural Web Audio twin-Vickers sound effects (bandpass crack + mechanical breech thump, target hit tick, balloon pop burst, and metallic overheat steam hiss) using a single pre-baked noise buffer. Respects browser audio unlock gestures, the existing pause-menu volume slider, and pause/blur/pagehide suspension with gunshot amplitude raised 50% and flight music scaled to 40% of the slider value after Xbox testing, without altering existing orchestral `.mp3` music tracks.

## Controls

| Action | Xbox Controller | Keyboard | Touch (Phone / Tablet) |
| --- | --- | --- | --- |
| Fire twin Vickers guns | Hold **RT** (button 7, digital or analog > 0.25) | Hold **F** | Hold circular **FIRE** button (right thumb) |
| Simultaneous steering & firing | Left stick + Hold **RT** | Arrows + Hold **F** | Drag left/center screen + Hold **FIRE** (multi-touch) |
| Restart Target Practice after completion | **X** (button 2) or Pause → Restart | **Enter** or Pause → Restart | Tap **Restart Practice** or Pause → Restart |

Existing controls (throttle `LB`/`RB` or `Q`/`E`, brake `LT` or `Shift`, boost `A` or `Space`, leveling `LS`/`L`, rear view `RS`/`R`, chase distance `D-pad Up`/`C`, landing aid `D-pad Down`/`G`, pause `Menu`/`View`/`B`/`Esc`/`P`) remain unchanged. Focus loss, tab hiding, pause, crash, and controller disconnect immediately clear held firing keys and touch states so guns cannot get stuck firing.

## Gunsight, HUD and Target Practice

- **Projected WWI Gunsight**: Circular ring-and-bead sight projected through the active chase camera to forward gun convergence (~280 m ahead), remaining visible against midday clouds and green countryside, dimming while overheated. Hits and kills no longer draw X markers. Hidden in rear view and crash states.
- **Gun Temperature & Overheating**: Compact temperature bar and status (`Ready`, `Hot`, `Overheat`, `Cooling`) integrated in the bottom-right instrument plate alongside the existing `Throttle` and `Leveling` readouts, paired with the `GUNS OVERHEATED` status banner during lockout until heat cools below C08's 0.4 recovery threshold.
- **Optional Target Practice**: Accessible from **Main Menu → Free Flight → Target Practice** (`/flight/?start=air&practice=1`) or toggled in the Flight Pause dialog (`Target practice`). Ordinary Free Flight (`/flight/`, `/flight/?start=air`, `/flight/?start=ground`) remains target-free by default.
- **Five Vert Galant Balloons** (`40 HP`, `7.5 m` C08 spherical hit radius, all positioned well clear of the Vert Galant grass runway and approach paths):
  1. `practice-1` — North Field Balloon `(0, 296, -210)` — straight ahead of airborne spawn for an immediate opening shot.
  2. `practice-2` — Saint-Leger Ridge Balloon `(320, 268, -500)`
  3. `practice-3` — Somme Crossing Balloon `(600, 215, -320)`
  4. `practice-4` — East Meadow Balloon `(420, 245, 130)`
  5. `practice-5` — West Woods Balloon `(-350, 280, -280)`

## Visual Verification and Performance Notes

- **Bounded Draw Calls**: Measured in Chromium headless WebGL (`Medium` preset):
  - Idle / ordinary Free Flight: ~62–65 total draw calls, `GunEffects` fixed at **4 instanced draw calls**.
  - Target Practice active firing & sustained burst through overheat: ~62–77 total draw calls (varies slightly with frustum culling of the 5 balloons); `GunEffects` remains strictly **4 draw calls** with hard caps (`6` flashes, `76` tracer/spark streaks, `128` billboard puffs, `64` tumbling debris pieces, and C08's `64`-projectile cap).
- **Curated Screenshots** (`docs/screenshots/a07/`):
  - `01-forward-gunsight.png` — Forward WWI gunsight aligned on North Field Balloon.
  - `02-active-firing-tracers.png` — Active twin muzzle flashes and golden-orange tracer streaks.
  - `03-tracers-downrange.png` — Downrange tracer stream and smoke wisps in ordinary Free Flight.
  - `04-target-impact.png` — Impact sparks, balloon hit glow, and legacy hit ticks (since removed).
  - `05-target-destruction.png` — Balloon destruction smoke/debris burst, legacy kill ticks (since removed), and `1 / 5` counter.
  - `06-overheated-guns.png` — Full red gun thermal bar, dimmed sight, and `GUNS OVERHEATED` warning.
  - `07-practice-complete.png` — `5 / 5` completion banner with controller/touch `Restart Practice`.
  - `08-phone-landscape-controls.png` — `844×390` touch layout with right-thumb `FIRE` button clear of existing controls.
  - `09-television-layout.png` — `1920×1080` TV layout with safe margins.

## Known Limitations

- Automated verification ran in headless Chromium (`SwiftShader`); physical-device frame pacing, audio latency, and real thumb ergonomics on Xbox Series X Edge, Android Chrome, iPad mini Safari, and Fire TV Firefox still require a physical device test pass.
- Gun audio currently uses lightweight procedural Web Audio synthesis intended as an easily swappable placeholder behind `src/audio/gun-sfx.ts` when recorded WWI machine gun samples are added.
