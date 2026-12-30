# D01 — In-world damage & pilot injury presentation (proposal)

**Status:** proposal for owner review · **not implemented** · mockups only

This package shows how damage taken could be displayed **on the aircraft and pilot themselves** instead of through the bottom-left HUD damage plate (`#damagePlate`: silhouette, pilot bar, status text). It keeps the Brass Aviator HUD and the existing damage rules; it changes only how damage is communicated.

The current implemented system in [Aircraft Damage](AIRCRAFT_DAMAGE.md) and `src/flight/entry.ts` remains authoritative until this proposal is approved and implemented separately.

![Damage redesign overview](screenshots/brass-hud/damage-redesign/00-overview.png)

## Proposal at a glance

- **Remove the HUD damage plate** — silhouette, pilot health bar and status label — while keeping the airspeed/altimeter dials, throttle, compass, encounter wing, gun badge, touch buttons and other HUD elements unchanged.
- **Read damage on the airframe** — punctures, torn linen, exposed ribs, broken struts, loose bracing wires, trailing fabric strips, oil and fuel sheen, smoke, cowl-side fire and missing panels appear where the old indicator's sections were hit.
- **Track all eight original sections** — left wing, right wing, engine, guns, fuel, fuselage structure, tail and pilot — with each section's own `intact / damaged / critical` (and wing `lost`) state. Clean sections stay clean, so a damaged port wing can sit beside a clean starboard wing.
- **Read pilot health from posture** — upright, wounded/guarding, critically slumped, or incapacitated/collapsed. Pilot condition stays independent of airframe condition.
- **Reuse the enemy aircraft's damage vocabulary** — light/heavy/fire smoke, oil smoke, white fuel vapour, soft flame licks from the cowling, and tumbling canvas/wood debris, tuned more quietly for the player so the chase sightline remains usable.
- **Fire is restrained and never on the upper wing** — flames are short cowl-side licks only (`04-on-fire.png`). The `Down` structural-failure example has no fire (`06-down.png`); thick smoke, the missing wing, small debris and the limp pilot carry that state.

Full-resolution pilot study:

![Pilot injury ladder](screenshots/brass-hud/damage-redesign/07-pilot-injury.png)

## What the old indicator shows

The existing indicator is a composite of three layers, not a single enum:

1. **Overall status text (6 values, in priority order):** `Down` › `On fire` › `Engine out` › `Critical` › `Damaged` › `Intact`.
2. **Seven silhouette sections:** left wing, right wing, engine, guns, fuel, fuselage structure, tail.
3. **One separate pilot bar:** continuous width with three colour classes.

### Section states and thresholds

| Layer | Possible UI states | Rule |
| --- | --- | --- |
| Left wing / right wing | Intact, Damaged, Critical, **Lost** | ≥ 0.72 intact; 0.35–<0.72 damaged; <0.35 critical; Lost only when detached at 0 (forces overall Down). |
| Engine | Intact, Damaged, Critical | No Lost style. At 0 the engine has failed and the overall status reads `Engine out` unless On fire/Down applies. |
| Guns | Intact, Damaged, Critical | No Lost style. At 0 guns are disabled; misfire chance begins below 0.55. A critical gun section alone does not make the status text say Critical. |
| Fuel | Intact, Damaged, Critical | No Lost style. Leaks at ≤ 0.68; can ignite on hits at ≤ 0.45. Fuel 0 with fire contributes to Down. |
| Structure | Intact, Damaged, Critical | No Lost style. Heavy smoke starts below 0.35; structure 0 forces Down (structural failure, or burning when on fire). |
| Tail | Intact, Damaged, Critical | No Lost style. At 0 it stays critical and does not by itself force Down. |
| Pilot bar | Intact, Damaged, Critical, empty/0 | ≥ 0.72 green; 0.35–<0.72 amber; <0.35 red; width follows the rounded percentage. At 0 the pilot is lost and the aircraft is Down. |

Overall status is computed from conditions rather than from section colours alone:

- **Down** — destroyed (pilot 0, wing detached, structure 0, burning out of fuel, or ground impact).
- **On fire** — fuel fire active (not destroyed).
- **Engine out** — engine has failed (not destroyed/on fire).
- **Critical** — heavy smoke and none of the above; heavy smoke comes from engine > 0 and < 0.38, or structure > 0 and < 0.35.
- **Damaged** — any tracked damage/hit, none of the above.
- **Intact** — no damage recorded.

Smoke level: heavy if on fire, engine < 0.38 or structure < 0.35; light if leaking fuel, engine < 0.72 or structure < 0.68; otherwise none.

A section can be coloured critical (for example tail or guns below 0.35) while the overall status text still reads **Damaged** if the engine and structure are healthy. The mockups preserve that distinction.

## Proposed in-world mapping

Each file is 1280×720 and uses `docs/screenshots/brass-hud/Standard.png` as its base. All non-damage HUD pixels are kept identical to the base; the old indicator area is cleaned out.

| File | Old status | Example snapshot (illustrative) | In-world cue | Pilot |
| --- | --- | --- | --- | --- |
| [`01-intact.png`](screenshots/brass-hud/damage-redesign/01-intact.png) | Intact | all sections 1.0 | Clean airframe; indicator removed. | Upright, centered, hands on controls. |
| [`02-damaged.png`](screenshots/brass-hud/damage-redesign/02-damaged.png) | Damaged | left wing 0.55; tail 0.58; structure 0.67; engine 0.66; fuel 0.62 leaking; right wing 0.86 intact; guns 0.90; pilot 0.52 | Port wing, tail, fuselage and cowl only: local punctures, exposed-rib tears, wet oil/fuel sheen, light exhaust wisp. Clean starboard wing. | Wounded: tilt left, shoulder hunched, arm guarding ribs. |
| [`03-critical.png`](screenshots/brass-hud/damage-redesign/03-critical.png) | Critical | left wing 0.22; right wing 0.50; structure 0.30; engine 0.34; tail 0.44; fuel 0.60; guns 0.60; pilot 0.28; no fire | Port wing and fuselage shredded with exposed/broken ribs, broken port strut, loose wires, heavy strips; starboard wing and tail only moderately damaged; heavy dark engine smoke and oil. No flame. | Critical: slumped on left rim, left arm dangling. |
| [`04-on-fire.png`](screenshots/brass-hud/damage-redesign/04-on-fire.png) | On fire | fuel 0.42 + on fire; engine 0.52; structure 0.58; wings 0.60/0.58; tail 0.68; guns 0.85; pilot 0.58 | Local tears follow flagged sections. Short, modest flames lick from both cowl sides with black smoke and fuel/oil sheen. No upper-wing fire, no tall arcs. | Wounded with recoil: turns right, shoulder raised, light soot. |
| [`05-engine-out.png`](screenshots/brass-hud/damage-redesign/05-engine-out.png) | Engine out | engine 0.0; fuel 0.55 leaking; structure 0.58; left wing 0.58; tail 0.68; right wing 0.86 intact; guns 0.85; pilot 0.90; no fire | Beaten-in cowling, peeled panels, heavy oil, thick brown-grey smoke and pale fuel vapour. Port wing/fuselage/tail damaged; clean starboard wing. No flame. | Uninjured but straining forward at the stick. |
| [`06-down.png`](screenshots/brass-hud/damage-redesign/06-down.png) | Down | structural failure: left wing 0 (lost); structure 0; engine 0.30; right wing 0.45; tail 0.55; fuel 0.55 leaking; pilot 0.0; no fire | Outer port upper-wing panel missing; exposed ragged spars at the root; small debris flecks and dark engine smoke. No detached floating wing piece, no fire. | Incapacitated: collapsed forward-left, arm outside cockpit. |
| [`08-tail-only-damaged.png`](screenshots/brass-hud/damage-redesign/08-tail-only-damaged.png) | Damaged (section-specific example) | tail ~0.50; every other section 1.0 | Only tailplane and fin/rudder carry tears, punctures and two short strips. No smoke, oil, fire or wing damage. | Uninjured upright. |

**Section-localisation rule:** only sections whose own condition is below the intact threshold receive damage. This is why `02` and `05` have a pristine starboard wing while the port wing is hit, why `03` treats port wing/fuselage as critical while starboard wing/tail are only damaged, and why `08` damages only the tail.

### Pilot injury ladder

| Tier | Old pilot bar | Proposed body language |
| --- | --- | --- |
| Uninjured | Intact ≥ 72% | Upright, centered helmet, level shoulders, both hands at controls, scarf streaming cleanly. |
| Wounded | Damaged 0.35–<0.72 | Head tilts/drops left; left shoulder hunches; left arm guards ribs while right hand keeps the stick; kinked scarf; matte stain. |
| Critically wounded | Critical < 0.35 | Torso slumps onto the left cockpit rim; head hangs low; left arm dangles outside; right hand barely holds stick; bunched, limp scarf. |
| Incapacitated | 0% / Down | Collapsed forward-left over the coaming, face hidden; torso still; one arm hangs outside the cockpit; scarf droops. |

Pilot posture is independent of airframe condition. `04-on-fire.png` uses the Wounded tier with a recoil variant, and `05-engine-out.png` uses an uninjured strained-at-controls pose so engine failure is not confused with injury. The study board uses a clean aircraft so only posture changes.

## Enemy-damage language reused

From `src/flight/damage-effects.ts` and the A09 captures:

- Light exhaust smoke, heavy oil smoke, dark fire smoke and white fuel leak colours.
- Soft yellow/orange/red flame puffs licking aft from the cowl, relocated to the **cowl sides** for the player and scaled down.
- Tumbling canvas/wood debris and breakup smoke; used only as small debris flecks in `06-down.png`, without a floating detached wing panel.
- Player effects remain quieter than enemy effects to keep the chase sightline usable.

## Decisions requested from the owner

1. **Gun-section readability:** gun condition has no dedicated art in these mockups; it is folded into cowl/gun-mount damage and existing misfire feedback. Do we add a dedicated cue (for example a sprung breech or deflected barrel in the cockpit gap) or accept the folded treatment?
2. **Fire intensity:** is the small cowl-side flame in `04-on-fire.png` now at the right level, and is removing fire from `06-down.png` acceptable? A burning Down variant can exist separately from structural-failure Down.
3. **Other isolated section examples:** `08-tail-only-damaged.png` covers the minimal tail case. Do we need similar standalone boards for engine-only, gun-only, fuel-only, structure-only, left-wing-only and right-wing-only damage before implementation?
4. **Down variants:** in play, Down combines structural failure, uncontrolled descent, burning and ground impact. Should each get its own mockup before work starts?
5. **Warnings and HUD presets:** these mockups omit transient `#warnings` text. Should `FIRE`, `ENGINE FAILED · GLIDE`, `PILOT INJURED`, etc. remain when the damage plate is removed, and should removal apply to Standard, Arcade and Immersive presets?
6. **Gore level and accessibility:** pilot stains are small and matte. Should there be a setting to reduce/disable injury marks and body-language distress?
7. **Animation budget:** static mockups do not show pose blending, decal fade, flutter, stopped propeller or dynamic fire/smoke. Confirm these can be scheduled as separate implementation slices and device checks.

## Suggested implementation slices (not in this PR)

1. **State-to-art mapping and HUD removal:** hide `#damagePlate`; map each section's condition to a decal set; keep thresholds and status logic untouched.
2. **Player smoke/fire tuning:** reuse `DamageEffects`; add cowl-side flame anchors and smaller player flame counts; keep upper wings clear of fire.
3. **Pilot pose rig:** add head/torso/arm/scarf target poses, blend over ~0.3–0.5 s, reduce head-tracking with injury.
4. **Down variants:** structural failure (missing panel + debris + smoke), burning (cowl-side fire), uncontrolled descent (limp pilot, wings attached), ground impact/crash.
5. **Device and performance verification:** Xbox Series X/Edge, Android phone Chrome and iPad mini 4 Safari 15, plus low/medium/high quality presets.

## Package contents

- `docs/screenshots/brass-hud/damage-redesign/README.md` — detailed design notes, thresholds, example snapshots and implementation cautions.
- `docs/screenshots/brass-hud/damage-redesign/00-overview.png` — 1920×1280 storyboard.
- `docs/screenshots/brass-hud/damage-redesign/01-intact.png` … `06-down.png` — six 1280×720 in-game states.
- `docs/screenshots/brass-hud/damage-redesign/07-pilot-injury.png` — 1920×1080 four-tier posture board.
- `docs/screenshots/brass-hud/damage-redesign/08-tail-only-damaged.png` — 1280×720 minimal tail-only section example.

## Verification for this docs-only proposal

- No application source, tests, settings, HUD markup, CSS or dependencies changed.
- All six 1280×720 state frames and the 1280×720 tail-only frame were checked against `docs/screenshots/brass-hud/Standard.png`: airspeed/altimeter dials, throttle, compass/encounter bar, right-side buttons and other retained HUD regions are pixel-identical; only the intended damage-design regions differ, including the cleaned old-indicator area.
- Image dimensions: six state frames + `08-tail-only-damaged.png` at 1280×720; `00-overview.png` at 1920×1280; `07-pilot-injury.png` at 1920×1080.
- All relative links in this document and both READMEs resolve inside the repository tree.
- Not run: `npm ci`, typecheck, lint, unit tests, Playwright and build — no code or runtime assets changed. Physical Xbox, Android phone and iPad mini checks remain pending for any later implementation PR.
