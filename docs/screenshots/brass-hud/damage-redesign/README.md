# Damage redesign mockups — read damage on the aircraft, not on a HUD widget

These studies replace the bottom-left **damage silhouette + pilot health bar + status label** with readable damage on the aircraft itself and body language on the pilot. They are mockups only; no game code was changed.

Base frame: [`../Standard.png`](../Standard.png), 1280×720. The bottom-left indicator was removed; the airspeed dial, altimeter, throttle, compass, encounter wing, buttons, pause/settings and the rest of the HUD are kept bit-identical.

## Files

| File | What it shows |
| --- | --- |
| `00-overview.png` | One-page storyboard: all six old indicator states, the old-HUD label each maps to, and the new in-world cues. 1920×1280. |
| `01-intact.png` | **Intact** — clean airframe, pilot upright. The HUD damage widget is gone. |
| `02-damaged.png` | **Damaged** — damage confined to the flagged sections: port wing, tail, fuselage, engine and fuel. Starboard wing stays clean. Pilot guards a wound. |
| `03-critical.png` | **Critical** — port wing and fuselage are critical (shredded panels, broken ribs, broken strut); starboard wing and tail are damaged. Heavy dark smoke and oil; no flame. |
| `04-on-fire.png` | **On fire** — modest burning-fuel flames lick from both cowl sides with black smoke. **No fire on the upper wing, and no tall flame arcs over the cockpit.** Pilot recoils. |
| `05-engine-out.png` | **Engine out** — cowl beaten in, panels peeled, heavy oil and thick brown-grey smoke with pale unburnt-fuel vapour; no flame. Port wing, fuselage and tail damaged; starboard wing clean. Pilot strains forward at the stick (uninjured posture). |
| `06-down.png` | **Down** — structural failure: the outer port upper-wing panel is missing, leaving exposed spars at the broken root, small debris and dark smoke. No floating detached wing piece and **no fire.** Pilot collapsed/limp. |
| `07-pilot-injury.png` | Four-panel pilot body-language ladder: **Uninjured → Wounded → Critically wounded → Incapacitated**. 1920×1080. |
| `08-tail-only-damaged.png` | Extra section-specific example: **only the tail is damaged** (tail ~0.50, every other section 1.0). Overall old status would still read `Damaged`; no smoke, oil, fire or pilot injury. |

## Current indicator logic that was replicated

Taken from `src/flight/entry.ts` and `src/flight/damage.ts`:

- **Part states:** `intact` > 0.72, `damaged` 0.35–0.72, `critical` < 0.35, `lost` only when a wing is detached.
- **Overall status priority:** `Down` > `On fire` > `Engine out` > `Critical` (heavy smoke) > `Damaged` (any hit/damage) > `Intact`.
- **Smoke level:** heavy when on fire, engine < 0.38 or structure < 0.35; light when leaking fuel, engine < 0.72 or structure < 0.68.
- **Engine failed:** engine condition reaches 0.
- **Pilot states:** same thresholds as other parts — intact > 0.72, damaged 0.35–0.72, critical < 0.35, and **Down** at 0 (`uncontrolled-descent` / pilot lost).

### Section-localised damage, not just a global damage level

The old silhouette showed a separate state for each section: **left wing, right wing, engine, guns, fuel, fuselage structure, tail, pilot**. The new format keeps that: damage decals and effects are applied per section, according to that section's own state.

- In `02-damaged.png`, the starboard wing is above threshold and therefore **clean**, while the port wing, tail, fuselage, cowl and fuel system carry damage.
- In `03-critical.png`, the port wing and fuselage are **critical** (shredded, broken strut/ribs), while the starboard wing and tail are only **damaged** (moderate tears, no broken strut).
- In `05-engine-out.png`, the engine is wrecked at 0%, the port wing/tail/fuselage are damaged, and the starboard wing is again clean.
- In `06-down.png`, `leftWing` is **lost**: the outer port upper-wing panel is physically missing, with ragged spars and torn fabric at the break. The remaining right wing/tail/fuselage show critical/moderate damage. Small debris flecks trail the aircraft; no detached wing art is drawn (the missing panel reads through its absence, not a floating fragment).
- `08-tail-only-damaged.png` is the minimal single-section case: tail ~0.50 (damaged), every other section 1.0. Only tailplane and fin/rudder carry tears, holes and two short fabric strips; the wings, cowl, fuselage and pilot are untouched and there is no smoke. The old indicator's overall status for this snapshot is still `Damaged`, but only the tail section would be highlighted.
- Guns and fuel are small/hidden parts: fuel is read through sheen/vapour/fire; gun damage is folded into cowl/gun-mount damage (see caveat below).

### Level mapping and example snapshots

Snapshots below are illustrative conditions used for the mockups, not new tuning.

| Old status | Example snapshot | New aircraft cue | New pilot cue |
| --- | --- | --- | --- |
| **Intact** | all parts 1.0, pilot 1.0 | Nothing added; clean aircraft. | Upright, level shoulders, hands on controls, scarf streaming cleanly. |
| **Damaged** | left wing 0.55, tail 0.58, structure 0.67, engine 0.66, fuel 0.62 (leaking), right wing 0.86 (intact), guns 0.90, pilot 0.52 | Port wing, tail, fuselage and cowl only: local punctures and exposed-rib tears, a small cowl strike, wet oil and pale fuel sheen, light grey exhaust/fuel wisp. Starboard wing clean. No strut/wire failure, no heavy smoke. | Wounded tier: head tilts left, left shoulder hunches, left arm guards ribs, right hand stays on stick; small matte stain. |
| **Critical** | left wing 0.22 (critical), right wing 0.50 (damaged), structure 0.30 (critical), engine 0.34 (critical), tail 0.44 (damaged), fuel 0.60, guns 0.60, pilot 0.28, no fire | Port wing shredded with exposed/broken ribs; broken port front strut, several loose wires, heavy torn strips. Fuselage torn open; cowl holed and oil-soaked. Starboard wing and tail have moderate tears/holes only, one chipped starboard strut. Heavy dark smoke and oil, no flame. | Critical tier: slumped onto left cockpit rim, head low, left arm dangling over the side, right hand barely on stick, bunched scarf. |
| **On fire** | fuel 0.42 + onFire, engine 0.52, structure 0.58, wings 0.60/0.58, tail 0.68, guns 0.85, pilot 0.58 | Damage stays local to the flagged parts (both wings moderate, tail light, fuselage/cowl hit). Fire is now **a small set of short flames licking from both cowl sides** with black smoke and fuel/oil sheen; no tall arcs over the cockpit and nothing burning on the upper wing. | Wounded tier with recoil: head turns/leans right, left shoulder raised as if shielding; matte soot on right shoulder. |
| **Engine out** | engine 0.0 (failed), fuel 0.55 (leaking), structure 0.58, left wing 0.58, tail 0.68, right wing 0.86 (intact), guns 0.85, pilot 0.90, no fire | Cowl beaten in, bent/peeled metal and centred soot; heavy dirt/oil streaks; thick brown-grey oil smoke plus a pale fuel-vapour curl. No flame. Port wing, fuselage and tail damaged; starboard wing clean. In motion: propeller stops. | Uninjured but strained: head dipped forward between raised shoulders, both arms braced on the stick. |
| **Down** | structural failure: left wing 0 (lost), structure 0, engine 0.30, right wing 0.45, tail 0.55, fuel 0.55 (leaking), pilot 0.0, **no fire** | Outer port upper-wing panel missing, with exposed root spars and ragged linen where it broke; only small canvas/wood flecks trail the aircraft; dark smoke pours from the wrecked engine. **No floating roundel panel, no flames or glow.** | Incapacitated tier: collapsed forward-left over the coaming; one arm hangs outside the cockpit; scarf trails limp. |

## Enemy-damage language reused

From `src/flight/damage-effects.ts` and the A09 enemy captures:

- Light exhaust smoke `#d9d4c8`, heavy oil smoke `#5a534a`, dark fire smoke `#3c3a37`, white fuel leak `#e6eef2`.
- Soft yellow/orange/red flame puffs licking aft from the cowling and wing-root area. For the player these are **short cowl-side licks** only, turned down compared with the enemy's fuel fire and never placed on the upper wing.
- Tumbling canvas/wood/fabric parts and breakup smoke for destruction. `06-down.png` uses this breakup language without fuel fire.
- The player version is slightly more restrained than the enemy one so the chase sightline remains usable.

## Pilot body-language ladder

| Tier | Old pilot bar | Body language |
| --- | --- | --- |
| **Uninjured** | intact > 72% (mint) | Upright, centered helmet, level shoulders, both hands on controls. |
| **Wounded** | damaged 35–72% (amber) | Head tilts and drops toward the left shoulder; left shoulder hunches; left arm pulls in to guard the ribs; right hand stays on stick; scarf kinks; matte stain on coat/scarf. |
| **Critically wounded** | critical < 35% (crimson) | Torso slumps onto the left cockpit rim; head hangs low; left arm dangles outside the cockpit; right hand barely holds the stick; scarf bunched/trailing limp; larger stain. |
| **Incapacitated** | 0% / Down | Collapsed forward-left over the coaming, face hidden; torso low and still; one arm hangs over the right side with the other draped at the rim; scarf droops down the fuselage. |

The 04-on-fire frame uses the Wounded tier with a recoil variant (head turned to the right, left shoulder raised); 05-engine-out uses an uninjured "straining at the controls" pose so engine failure is not confused with pilot injury. The pilot study board isolates the four health tiers on a clean aircraft.

## Implementation notes for a later task

1. **HUD removal:** hide the existing `#damagePlate` (`#damageSilhouette`, `#pilotHealthBar`, `#damageStatus`). Keep the airspeed/altimeter cluster, compass, encounter wing, throttle, buttons and (if desired) transient `#warnings`.
2. **Per-section decal states:** keep the 8 independent conditions (`leftWing`, `rightWing`, `engine`, `guns`, `fuel`, `structure`, `tail`, `pilot`). For each visual section, pick one of four decal masks from its own state (`intact` / `damaged` / `critical` / `lost`) instead of spawning geometry per bullet. Only sections with `state !== intact` (or explicitly `lost`) receive damage. This keeps a clean starboard wing possible while the port wing is shredded.
3. **Effects:** reuse `DamageEffects` pools. For player fire, attach a small set of cowl-side flame emitters (short licks, reduced count/size, warm glow) and keep the existing heavy smoke. Do not emit upper-wing fire. For `Down` from structural failure, use smoke + debris + lost wing, no flame; reserve flames for `burning` outcomes.
4. **Pilot pose rig:** add bones/groups for head tilt/lower, torso lean/slump, left/right arm IK targets and scarf; blend four target poses over ~0.3–0.5 s when condition crosses 0.72 / 0.35 / 0. Multiply existing head-turn look-at by injury blend so a critically wounded pilot cannot track as sharply.
5. **Down variants:** `06-down.png` is a static structural-failure vignette. In production, structural failure shows the lost wing/debris, burning shows the cowl-side fire, uncontrolled descent shows the limp pilot with wings attached, and ground impact/crash uses the existing crash outcome.
6. **Guns:** the weakest chase-view read of the old silhouette. These mockups do not give guns a unique layer; if a dedicated cue is required, add a sprung breech cover or deflected Vickers barrel visible in the cockpit gap, plus existing misfire audio, rather than restoring a HUD icon.
7. **Gore level:** stains are matte dark crimson and deliberately small; keep them subtle or put them behind an accessibility setting.

## Caveats

- Static mockups: no stopping propeller, flutter speed or camera motion is shown.
- `06-down.png` keeps the base camera pose and aircraft attitude; the missing wing, ragged root, small debris, dark smoke and limp pilot carry the read. It no longer carries fire or a detached wing panel.
- These are **proposed** visuals for review. `docs/DAMAGE_PRESENTATION.md` and `docs/AIRCRAFT_DAMAGE.md` remain separate: this folder does not change the currently implemented damage HUD or 3D aircraft.
