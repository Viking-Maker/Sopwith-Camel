# A09 — Aircraft Damage, Smoke, Fire and Destruction

Task A09 introduces a shared, typed, renderer-independent component damage system for both the **Sopwith Camel F.1** (`camel-1`) and **Fokker Dr.I** (`dr1-1`), consuming the existing A08 `DamageEvent` interface without modifying `src/ai/`, `src/physics/flight.ts`, or `src/combat/`.

## Preserved Baseline (`origin/develop` · `94165ae`)

- Safari 15 / iPad mini 4 compatibility (`target: ['es2021', 'safari15']` in `vite.config.ts`)
- Increased machine gun volume (`0.42` crack / `0.33` thump in `src/audio/gun-sfx.ts`)
- Reduced in-flight music volume (`musicLevel = 0.4` in `src/flight/entry.ts`)
- Clean center-bead WWI gunsight with **zero yellow/red X hit markers**
- Existing First Contact encounter integration and unchanged AI behavior

## Shared Damage Model (`src/flight/damage.ts`)

- Tracks 8 separate condition values in `[0, 1]`: `structure`, `engine`, `leftWing`, `rightWing`, `tail`, `fuel`, `guns`, and `pilot` (independent of aircraft structure).
- Maps world impact positions into aircraft-local coordinates (`+X` right, `+Y` up, `-Z` forward) using `classifyLocalHit()` to assign hits to wings, engine/propeller, guns, tail/rudder, fuel tank, cockpit/pilot, or structure.
- Deterministic seeded LCG randomness for fuel fires, pilot injuries, and gun misfires.
- **Duplicate prevention**: tracks consumed `(shooterId, projectileId)` keys and guards destruction behind a one-shot flag so neither hits nor destruction events can ever fire twice.
- **No in-flight healing/repair**: `step(dt)` only advances hit flash decay and progressive fire damage. Repair/healing is strictly gated behind `serviceRepair(serviceEligible)` using the existing `Flight.serviceEligible` condition (parked & stopped inside a friendly service zone).

### Default Tuning (`DEFAULT_DAMAGE_TUNING`)

| Parameter | Value | Effect |
| --- | ---: | --- |
| `baseImpactDamage` / `structureShare` / `componentDamageScale` | `10` / `0.45` / `1.8` | Each 10-dmg hit removes ~4.5% structure and ~18% hit component |
| `wingRollFloor` / `tailTurnFloor` / `tailPitchFloor` | `0.35` / `0.38` / `0.48` | Minimum maneuvering authority at zero component health |
| `maxAsymmetricRollBias` | `0.16` | Mild roll bias toward the more damaged wing while controllable |
| `dragIncreaseMax` | `0.0014` | Extra parasitic drag from wing damage |
| `fuelLeakThreshold` / `fuelFireThreshold` / `fuelFireChancePerHit` | `0.68` / `0.45` / `0.28` | Leak/fire progression on fuel-tank hits |
| `fireDpsFuel` / `fireDpsStructure` / `fireDpsEngine` / `fireDpsPilot` | `0.035` / `0.042` / `0.025` / `0.015` | Progressive damage per second during active fire |
| `gunDamagePerHit` / `gunMisfireThreshold` | `0.26` / `0.55` | Misfire chance below 55% gun health; disabled at 0% |
| `pilotHitChance` / `pilotDamagePerHit` | `0.32` / `0.24` | Separate pilot injury progression |

### Destruction Outcomes

Aircraft never automatically explode:
- `engine-failure` — thrust drops to 0, propeller winds down, aircraft glides for a forced landing attempt
- `forced-landing` — surviving deadstick touchdown without repairing the aircraft
- `uncontrolled-descent` — pilot incapacitated (`pilot <= 0`)
- `structural-failure` — wing loss or zero structural integrity with detached parts
- `burning` — sustained fuel fire consuming fuel/structure
- `ground-impact` — terrain collision or hard crash landing

Destroyed aircraft immediately stop firing (`shouldAllowFire()` returns `false`).

## Visual Effects & Audio

- **`src/flight/damage-effects.ts` (`DamageEffects`)**: Pooled, quality-scaled renderer using **3 constant instanced draw calls** across the whole 2v2 scene (light/heavy engine smoke, white fuel vapour, short cowl-side fire flames, and tumbling detached canvas/wood/fabric parts). D04 drives all cues from the damage snapshot and adds D03-aligned `engineCowl` and `fuelTank` anchors; see [Damage Effects](DAMAGE_EFFECTS.md). Combined with `GunEffects` (`4` draw calls), total combat VFX remains strictly bounded at **7 draw calls**.
- **`src/aircraft/visual-damage.ts` (D02/D03 prototype)**: Reusable snapshot-driven in-world damage for independent left wing, right wing, tail, fuselage `structure`, `engine`, `fuel` and `guns` sections. Uses one shared plane geometry, three shared procedural textures and four shared materials in up to **4 instanced draw calls per damaged aircraft** (0 while intact; 173 instances max, transparent decals single-pass); bullet holes, torn fabric, exposed frame/rib/strip solids, damaged cowling/oil marks, leaking-only fuel stains and gun-mount fragments progress with the existing `0.72` / `0.35` thresholds, stay deterministic/localized and clear on repair, restart, quality rebuild or aircraft replacement. Fuel stains require the snapshot `leakingFuel` flag; holes alone never imply leak or fire. Since D06 the old `#damagePlate` panel is an optional Arcade-only display; Standard and Immersive use the in-world marks, warnings and Pause condition summary. See [Damage Visuals](DAMAGE_VISUALS.md), [Damage HUD](DAMAGE_HUD.md) and `docs/screenshots/d03/`.
- **`src/aircraft/pilot-posture.ts` (D05)**: Reusable snapshot-driven pilot pose controller. Maps only `condition.pilot` (`>=0.72` upright, `0.35-<0.72` wounded, `>0-<0.35` critical, exactly `0` incapacitated) to articulated torso/head/arm/scarf poses blended over 0.4 s on the Camel pilot and wingman. Optional subtle injury marks use the shared **Injury effects** preference (Full/Reduced/Off). Camel remains within `<=50` High / `<=44` Low draw-call budgets (`49`/`43` with marks hidden, `50`/`44` with marks visible); physics, control modifiers and fate logic are unchanged. See [Pilot Posture](PILOT_POSTURE.md) and `docs/screenshots/d05/`.
- **Propeller damage**: `propellerFactor` scales propeller angular speed and applies stutter pulsing when engine condition degrades or fails.
- **`src/audio/gun-sfx.ts`**: Added procedural wood/fabric damage tear, engine malfunction sputter, fire crackle, structural failure crack, and ground impact thud respecting master volume, mute, and pause/suspend lifecycle.

## Condition HUD (updated by D06)

- **Standard/Immersive (default):** no permanent silhouette, pilot bar or status label. Read damage on the airframe/pilot (D02–D05), smoke/fire/leak effects (D04), concise safety warnings (`#safetyWarnings`: fire, engine failure, pilot injury bands, leak, disabled guns) and the on-demand **Pause → Aircraft condition** summary (all eight sections, percentages/bands, overall status and separate Gun heat).
- **Optional Arcade panel:** `#damagePlate` remains available behind the **Damage panel** HUD option/preset, showing the colour-coded silhouette and pilot bar. Matching `Fire`/`Engine failed` warnings are suppressed while its status label already shows them.
- **Gun heat vs damage:** gun overheating remains on the existing gun badge, FIRE ring and reticle; `Guns disabled` and the Pause **Guns** row report damage separately from **Gun heat**.
- The First Contact panel shows enemy losses. Quick Dogfight announces losses in the observation banner. The old centered `#warnings` banner was removed in PR #104 and is not restored. See [Damage HUD](DAMAGE_HUD.md).

## Visual Verification (`docs/screenshots/a09/`)

- `01-light-engine-smoke.png` — Light smoke trailing from both Camel and Fokker Dr.I with amber engine silhouette.
- `02-heavy-smoke-damaged-hud.png` — Heavy dark smoke with wing, tail, and engine damage colors.
- `03-enemy-fuel-fire.png` — Enemy Fokker Dr.I burning with trailing flames and thick smoke.
- `04-engine-failure-pilot-injured.png` — Engine-failed glide state with injured pilot bar and `ENGINE FAILED · GLIDE` warning.
- `05-enemy-structural-failure.png` — Enemy structural failure with detached parts and `ENEMY DOWN` warning.
- `06-phone-damage-hud.png` — `844×390` landscape phone layout with readable silhouette HUD.

## Limitations & Future Codex Notes

- Physical device verification on the [required devices](TESTING.md#physical-device-matrix) remains pending (automated checks ran in headless Chromium / SwiftShader).
- Individual canvas bullet holes / scorch decals directly on aircraft textures are still approximated via particle puffs/splinters on impact; D02/D03 add snapshot-driven instanced hole/torn-fabric/rib/fuel/oil/gun-mount overlays. D04 adds revised player smoke/fire/fuel effects through `DamageEffects` ([Damage Effects](DAMAGE_EFFECTS.md)), D05 adds articulated Camel pilot/wingman posture with optional injury marks and Full/Reduced/Off **Injury effects**, and D06 retires the permanent damage panel from Standard/Immersive while keeping it optional in Arcade plus a Pause condition summary ([Damage HUD](DAMAGE_HUD.md)). The Fokker Dr.I pilot stays static.
- AI difficulty rebalancing was intentionally skipped per task constraints and remains queued for separate evaluation now that permanent damage is active.
- Campaign inventory, aircraft replacement, and interactive service-zone repair UI remain deferred; `repairAvailable` is cleanly exposed from existing `Flight.serviceEligible`.
