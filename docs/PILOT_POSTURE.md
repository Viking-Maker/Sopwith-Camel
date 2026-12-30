# D05 - Pilot injury posture and animation

**Status:** implemented for review on `deepseek/d05` (synced with `develop` `4d1761b`, including D03 #95, D04 #98 and DS26 #108) - builds on the D01 design in PR #85. D06 stacks on D05 and retires the old `#damagePlate` panel from Standard/Immersive (optional Arcade only), with a Pause condition summary still reporting the pilot band even when injury effects are Reduced/Off or the pilot model is hidden in cockpit view ([Damage HUD](DAMAGE_HUD.md)).

D05 maps the existing pilot damage bands onto four body-language poses on the player Camel (and the Camel wingman), blended over 0.4 s. Injury marks are subtle and optional. Physics, combat balance, damage values, control modifiers, destruction outcomes and fate logic are unchanged.

![Pilot injury posture detail crops](screenshots/d05/13-pilot-detail-crops.png)

The four frames in the image above are 4x crops of the real 1280x720 chase captures [`01-upright.png`](screenshots/d05/01-upright.png), [`02-wounded.png`](screenshots/d05/02-wounded.png), [`03-critical.png`](screenshots/d05/03-critical.png) and [`04-incapacitated.png`](screenshots/d05/04-incapacitated.png). The full frames and the transition sequence are in [docs/screenshots/d05/](screenshots/d05/README.md).

## Pose mapping (existing damage bands)

| Pilot health | Tier | Body language |
| --- | --- | --- |
| `>= 0.72` | upright | Centered helmet, level shoulders, both hands near the controls, scarf streaming normally. |
| `0.35 - <0.72` | wounded | Head tilts and drops left; torso hunches left; left arm pulls in toward the ribs; right hand stays on the stick. |
| `> 0 - <0.35` | critical | Torso slumps onto the left cockpit rim; head hangs low; left arm dangles outside; right hand barely stays on the stick. |
| `0` (exactly zero) | incapacitated | Collapsed forward-left over the coaming, face hidden; both arms hang limp outside the cockpit; scarf trails with the torso. |

The controller reads **only** `snapshot.condition.pilot`. Airframe condition, `destroyed`, `outcome`, `wingDetached` and combat history never select the pose. Airframe loss alone therefore never collapses a healthy pilot, and incapacitation is reserved for zero pilot health. The existing `0.72` / `0.35` thresholds match the old HUD and D02/D03 visual damage bands.

When an aircraft is destroyed by `uncontrolled-descent` (pilot health 0), its model now remains visible so the limp pilot can be read, using one shared `aircraftModelVisible(damage, present)` rule for the player Camel, the wingman Camel and companion slots. The player Camel and wingman both show the incapacitated pose; other destruction outcomes (structural failure, burning, ground impact) keep the existing hidden-aircraft presentation. The aircraft model and fate logic are unchanged.

## Animation, alignment and cockpit behavior

- **Blend:** tier changes blend from the current blended pose to the new target over **0.4 s** with smoothstep easing (`PILOT_POSTURE_BLEND_SECONDS`). Mid-transition is 0.50 at 0.20 s; unchanged snapshots return early with no pivot writes. A changed `aircraftId` (aircraft replacement / pilot transfer) snaps directly to the new snapshot's pose so stale injury posture cannot survive a swap; restart, repair and quality rebuilds reset to upright.
- **Rig:** the Camel pilot pivots at the hip (`torso`), neck (`head`), left shoulder and right shoulder. Head, helmet, goggles, scarf, collar, gloves and shoulders stay attached to their pivots. The arms are built from shoulder -> elbow -> gloved hand in the rest pose, so upright hands stay aligned with the stick/controls.
- **Scarf:** the static neck wrap is merged into the scarf ribbon geometry (its local Z lies at the anchored start of the wave envelope). The scarf group is parented to the torso pivot, so it moves with the slumped body while retaining the existing airflow wave deformation.
- **First-person view:** `syncPilotVisibility()` still hides the whole `pilot` group exclusively in cockpit view; the rig updates internally and restores immediately on returning to chase. The cockpit camera anchors, sight anchors, FOV, sway, vibration and motion code are untouched. The physical ring-and-bead sight remains active in cockpit view.

## Subtle, optional injury marks

With the default **Injury effects: Full** setting, a small matte oxblood stain mesh appears on the left shoulder/scarf area only while pilot health is below intact. It is a single optional mesh (72 triangles) and is hidden while upright and while posture is disabled.

| Setting | Posture poses | Injury marks |
| --- | --- | --- |
| **Full** (default) | Four poses, 0.4 s blend | Subtle matte stains on the shoulder/scarf |
| **Reduced** | Four poses, 0.4 s blend (unchanged readability) | None |
| **Off** | Neutral upright pose at all health values | None |

The setting is available as **Injury effects** in main **Settings** and in the pause dialog, persists in `sopwith-camel.preferences.v1` (default `Full`, invalid values fall back to `Full`), and resets with **Reset Defaults**. It affects presentation only; controls, damage values and report/fate results stay unchanged.

## Architecture

- `src/aircraft/pilot-posture.ts` - pure `pilotPostureTier(health)`, exported thresholds, blend duration, deterministic pose table, `AircraftPilotPosture` controller (`update(snapshot, dt)`, `setEffects`, `reset`, `getState`, `dispose`) and `createAircraftPilotPosture(aircraft)`. The update path uses internal `Float32Array` buffers, no per-frame heap allocation and no geometry/material work.
- `src/aircraft/types.ts` - optional `AircraftPilotRig` (`torso`, `head`, `leftArm`, `rightArm`, `injuryMarks`) on `AircraftComponents.pilotRig`.
- `src/aircraft/sopwith-camel.ts` - pilot rebuilt as articulated torso/head/arms/scarf pivots with the same visual style. Head + leather helmet share one vertex-coloured mesh; left and right arms are one mesh each; the neck wrap merges into the scarf mesh. Geometry stays owned/disposed by the existing aircraft lifecycle.
- `src/flight/aircraft-visibility.ts` - shared `aircraftModelVisible(damage, present)` policy so player, wingman and companion models all keep zero-pilot-health `uncontrolled-descent` visible while hiding other destroyed outcomes or absent slots.
- `src/flight/view.ts` - creates a posture controller for the player Camel and the low-detail Camel wingman, updates both from the existing damage snapshots each draw, forwards the preference mode, and exposes read-only `pilotPostureStats()` / `planeVisible` / `wingmanVisible` telemetry. No gameplay rule reads posture.
- `src/flight/entry.ts`, `src/settings/preferences.ts`, `src/menu/flight-settings.ts`, `flight/index.html` - preference field, pause selector, main-menu row and `__FLIGHT__` read-only telemetry.
- Fokker Dr.I has no articulated pilot rig yet; `createAircraftPilotPosture(fokker)` remains a safe no-op fallback (state still maps to the tier, no rig pivots or marks).

## Performance budget and measurements

The Camel model remains inside the existing LOD draw-call ceilings (High `<= 50`, Low `<= 44`). The rig adds arm/hand geometry and splits the pilot into pivots; the merged scarf/helmet geometry offsets most of the extra meshes.

| Measure (Camel) | Prior documented baseline | D05 upright / marks hidden | D05 injured / marks visible | Budget |
| --- | ---: | ---: | ---: | ---: |
| High estimated draw calls | 48 | 49 | 50 | <= 50 |
| Low estimated draw calls | 42 | 43 | 44 | <= 44 |
| High triangles | 21,730 | 22,902 | 22,902 | - |
| Low triangles | 8,332 | 8,928 | 8,928 | - |
| High est. geometry bytes | ~1.01 MB | 1,228,832 | 1,228,832 | - |
| Low est. geometry bytes | ~0.38 MB | 480,644 | 480,644 | - |

Measured actual WebGL output in desktop Chromium/SwiftShader at 1280x720 (`e2e/pilot-posture-d05.spec.ts`, logs `[D05 four states draw calls]` and `[D05 low-detail cost]`):

- **Normal quality, four-state capture:** upright **124** scene calls; wounded, critical and incapacitated **125** each (**+1** only for the optional marks mesh). No new textures.
- **Low detail:** intact **112** calls / 112 geometries / 34 textures / 68,180 triangles; wounded Full **113** calls / 113 geometries / 34 textures / 68,252 triangles (**+1 call**, **+1 geometry on first use**, **+72 triangles**, no texture change); Reduced **112** calls / 113 geometries / 34 textures / 68,180 triangles (pose retained, marks hidden; the marks geometry stays uploaded after first use).
- **Controller update cost (Node, 20,000 frames, unchanged snapshot):** **0.00006 ms/frame** (~0.06 us) steady-state, **0.00009 ms/frame** during a 0.4 s transition; 0 extra pivot writes after settling.
- No per-frame geometry, material, texture or heap allocation work in the posture update; shared visual-damage resources and `DamageEffects` are unchanged.

## Verification

Run from the repository root with the Node version in `.nvmrc` after `npm ci` and `npm run build`:

- `npm run typecheck` - passed.
- `npm run lint` - passed.
- `npm run test` - **55 test files passed, 5 skipped; 430 tests passed, 6 skipped** (includes `src/aircraft/pilot-posture.test.ts` with 6 D05 regression tests, `src/flight/aircraft-visibility.test.ts` with the shared visibility policy, and new preferences coverage).
- `npm run build` - passed (Safari 15 production bundle).
- `npx playwright test e2e/pilot-posture-d05.spec.ts` - **4 passed**. Covers the four states at normal 1280x720 chase distance, `#damagePlate` retention in the Arcade opt-in capture setup, cockpit visibility + physical sight, the timed transition, Full/Reduced/Off, airframe-only and structural-loss independence, the visible wingman incapacitated pose versus hidden structural wingman loss, low-detail cost and the main Settings row.
- Relevant existing browser regressions - **18 passed** in Chromium/SwiftShader: `e2e/damage-effects-d04.spec.ts` (2 passed), `e2e/visual-damage.spec.ts`, `e2e/visual-damage-d03.spec.ts`, `e2e/aircraft-damage.spec.ts`, `e2e/cockpit-view.spec.ts` (6 passed), and `e2e/first-contact.spec.ts`, `e2e/continuity.spec.ts`, `e2e/quick-dogfight.spec.ts`, `e2e/flight.spec.ts` (10 passed).

### What the automated tests verify

- **Unit / integration (`pilot-posture.test.ts`):** threshold boundaries and zero-only incapacitation; airframe loss fields ignored by pose; distinct target poses; 0.4 s blend (midpoint 0.5 at 0.2 s, completed at 0.4 s); rig rotations; stable snapshots do no work; Full/Reduced/Off and optional marks; airframe-only engine/tail/wing damage and structural wing loss leave a healthy pilot upright; pilot-only damage progresses wounded -> critical -> incapacitated with `uncontrolled-descent`; `treatPilot()` blends back upright; `transferPilotTo()` carries the same injured pilot condition to the replacement airframe and snaps the new aircraft identity to that pose; a healthy recruit resets to upright and clears marks; cockpit camera anchors and pilot visibility are unchanged; High/Low draw budgets include the rig and marks; Fokker fallback is safe.
- **Browser (`pilot-posture-d05.spec.ts`):** the four 1280x720 normal-chase screenshots, critical cockpit visibility and active ring-and-bead sight, timed upright -> wounded sequence with measured blend values, Full/Reduced/Off via the pause selector, airframe-only damage and structural failure with a healthy pilot, 2v2 wingman zero-health incapacitation staying visible with the limp pose while structural wingman loss stays hidden, low-detail draw/triangle/geometry measurements, and the shared Settings row cycling/persisting.
- **Visual evidence:** all files are real in-game captures from the dedicated Playwright spec in [docs/screenshots/d05/](screenshots/d05/README.md). The timed sequence frames are `06-transition-00-start.png` (blend 0.01), `07-transition-01-mid.png` (0.20 s, blend 0.50) and `08-transition-02-wounded.png` (0.42 s, blend 1.00). `13-pilot-detail-crops.png` and `14-transition-detail-strip.png` are labeled 4x crops of those same captures, not separate gameplay states.

## Preview steps

1. `npm ci && npm run build && npm run preview -- --host 127.0.0.1 --port 4173`
2. Open `/flight/?start=air&encounter=1` and launch (Enter / A).
3. In the console, freeze and pose the encounter, then apply pilot damage with the existing test helper:
   - `__FLIGHT__.setFrozen(true)`
   - `__FLIGHT__.poseEncounter({ enemyOffset: { x: 8, y: 2, z: -62 }, enemyYaw: 2.2, enemyBank: 0.16 })`
   - Wounded: `__FLIGHT__.applyTestDamage('player', 'pilot', 2)` (~52% -> wounded)
   - Critical: 3 hits (~28% -> critical)
   - Incapacitated: 5 hits (0% -> `uncontrolled-descent`, limp pilot visible)
4. Let the simulation step (pause is not needed; or call `__FLIGHT__.stepTicks(26, false, false)` while frozen) and compare with `V` cockpit toggle.
5. Pause -> **Injury effects** -> Reduced/Off/Full, or open **Settings** from the home screen. Restart with `p` -> **Restart flight** to clear pose and marks.
6. Run `npx playwright test e2e/pilot-posture-d05.spec.ts` to regenerate the captures in `docs/screenshots/d05/`.

## Device status and limitations

- **Simulated checks only:** all unit and browser results above ran in desktop Chromium with software graphics (SwiftShader) at emulated viewport sizes. **Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification has not been run** and remains pending; no physical-device pass is claimed.
- **Fokker Dr.I pilot** remains the existing static figure. The posture controller is reusable and has a safe no-op fallback, but only the Camel has articulated pivots in this slice (the low-detail Dr.I already sits at its `<= 45` draw-call budget). The enemy pilot condition remains visible on the old HUD silhouette and combat reports.
- **Rig simplicity:** arms use one rigid shoulder pivot per side (no elbow IK or finger grip). Upright hands sit near the controls; injured poses are hand-tuned body-language poses. Scarf/bunching follows the torso and existing wave deformation rather than cloth simulation.
- **Marks:** a single subtle matte stain mesh with two small patches, toggled on/off by the preference; no progressive per-hit decal layering and no gore. Reduced keeps the posture (readability) and removes the marks; Off clears the posture.
- **Evidence capture note:** the four-state and transition frames level the aircraft via the existing `__FLIGHT__.poseFlight` test helper for a consistent camera comparison after settling the pose. The underlying snapshot still has `destroyed: true` / `uncontrolled-descent` at zero pilot health; in live gameplay the existing damage modifiers still roll the aircraft during uncontrolled descent.
- No merge or deployment performed; reviewers own merge/deploy/promotion.
