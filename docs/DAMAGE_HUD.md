# D06 — Retire the permanent damage panel

**Status:** implemented for review on `deepseek/d06` · synced with `develop` `4d1761b` · stacked with dependency D05 #99 because D05 is not yet merged into `develop` · builds on D01 (PR #85) and D02–D05 (#88, #95, #98, #99)

D06 completes the approved damage-presentation redesign. **Standard** (default) and **Immersive** no longer carry the permanent bottom-left silhouette, pilot bar or status label. The old panel remains available as an opt-in **Damage panel** in **Arcade** or any custom HUD choice. Damage is read from the airframe, D04 effects, D05 pilot posture and concise safety warnings, with a detailed condition summary on demand in **Pause**.

![Standard after D06](screenshots/d06/02-standard-damaged.png)

## HUD preset behaviour

| HUD option | Arcade | Standard (default) | Immersive |
| --- | --- | --- | --- |
| Permanent `#damagePlate` silhouette / pilot bar / label | On (optional) | Off | Off |
| Concise `#safetyWarnings` annunciators | On (deduplicated) | On | On (critical safety only) |
| Pause → Aircraft condition summary | On | On | On |
| Existing compass, reticle, lead, arrows, dials, throttle, tools, touch and service controls | Unchanged | Unchanged | Existing hidden-instrument rules unchanged |

The new `damagePanel` HUD field is persisted in `sopwith-camel.preferences.v1`, defaults to `false`, falls back safely for older saves and invalid values, resets with **Reset Defaults**, and is editable from both main Settings and Pause. Matching the preset sets the preset button active; toggling any row shows **Flight HUD · Custom**.

## Pause condition summary

`Pause → Aircraft condition` is a focusable, read-only summary of the live player snapshot (or the spare/wingman when spectating):

- Overall status using the original priority: `Down` › `On fire` › `Engine out` › `Critical` › `Damaged` › `Intact`.
- All eight original sections with their percentage and band: **Structure, Engine, Left wing, Right wing, Tail, Fuel, Guns, Pilot** (`>=0.72` intact, `0.35–<0.72` damaged, `<0.35` critical, detached wing lost; pilot labels Uninjured / Wounded / Critical / Incapacitated).
- **Gun heat** as a separate live row (`Ready`, `Warm`, `Hot`, `Overheat`, `Cooling`), so overheating is never confused with gun damage or disabled guns.
- Available with keyboard, controller D-pad navigation and touch; the summary is in the pause dialog's focus order and works in cockpit view where the pilot model and tail are hidden.
- Updating is DOM-only and runs on the HUD tick, pause sync and settings changes; it adds no WebGL resources, draw calls, geometries, textures or frame-time work.

## Concise safety warnings

`#safetyWarnings` replaces the removed `#warnings` text banner from PR #104 with a compact top-left stack of short annunciators. It is empty (hidden) while intact and never shifts the footer, compass, dials, throttle, reticle or touch cluster; the E2E test compares HUD rectangles before/after warnings appear.

| Warning | Rule | Severity |
| --- | --- | --- |
| `Fire` | `snapshot.onFire` | Critical |
| `Engine failed` | `snapshot.engineFailed && !snapshot.destroyed` | Critical |
| `Pilot incapacitated` | pilot condition `<= 0` | Critical |
| `Pilot critical` | pilot `> 0 && < 0.35` | Critical |
| `Pilot wounded` | pilot `>= 0.35 && < 0.72` | Warning |
| `Fuel leak` | `leakingFuel && !onFire && !destroyed` | Warning |
| `Guns disabled` | `!destroyed && guns <= 0` | Critical |

- **No duplicate messages:** fire suppresses the leak warning; the optional Arcade panel suppresses the matching `Fire` or `Engine failed` warning while its `On fire` / `Engine out` label is visible. `#warnings` stays absent.
- **Overheating is separate from damage:** the existing gun badge, FIRE heat ring and reticle continue to represent firing heat (`Overheat` / `Cooling` / `Hot`), while `Guns disabled` is driven only by zero gun condition. The pause summary shows both rows independently.
- **Cockpit coverage:** warnings do not depend on pilot or aircraft model visibility, so `Pilot wounded` / `Pilot critical` remain readable in cockpit view; the pause summary carries the hidden tail and pilot condition in both cameras.
- Warnings are text plus a coloured left rule (not colour alone); the top-left stack stays clear of the top-right Pause/Tools controls at phone, iPad and Xbox viewport sizes.

## Preserved controls and cues

Compass/heading tape, mission/mode wing, encounter or practice wing, reticle/physical sight, lead pip, directional arrows, landing-aid/leveling tools, touch combat triad, airspeed/altimeter dials, throttle arc, gun-heat badge, escort signals/orders and ground service workshop are unchanged. Existing D02–D05 world damage, D04 smoke/fire/fuel effects and D05 pilot posture remain the primary in-flight damage vocabulary.

## Architecture

- `src/flight/damage-hud.ts` — pure, renderer-independent presentation rules: `damagePartTier`, `damageStatusLabel`, `damageWarnings`, `damagePartSummaries`, `gunHeatSummary`, `formatConditionPercent` and `neutralDamageSnapshot`. Reuses the existing snapshot fields and thresholds; no gameplay or damage tuning changes.
- `src/settings/hud.ts`, `src/settings/hud-controls.ts` — sixth HUD option `damagePanel`, preset values (`Arcade: true`, `Standard/Immersive: false`) and sanitisation/label.
- `flight/index.html`, `src/flight/flight.css` — `#safetyWarnings` stack and pause `#conditionSummary`; optional old `#damagePlate` styles retained for Arcade.
- `src/flight/entry.ts` — updates the optional panel, warnings, condition summary and gun-heat row from the same authoritative snapshots; exposes read-only `damageHud` telemetry through `__FLIGHT__.getState()` for tests.
- `src/flight/damage-hud.test.ts` — thresholds, status priority, warning rules/suppression, pilot bands, gun heat vs gun damage, repair/treatment/pilot transfer/replacement lifecycle.

## Verification (actual results)

Automated checks were run in the repository root on `deepseek/d06` after syncing `develop` and stacking D05 #99:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — **56 test files passed, 5 skipped; 438 tests passed, 6 skipped** (includes 7 new D06 presentation tests and new HUD preference sanitisation/preset coverage).
- `npm run build` — passed (Safari 15 production bundle).
- `npx playwright test e2e/damage-hud-d06.spec.ts` — **6 passed** (1.1 min desktop Chromium/SwiftShader). Covers:
  1. Default Standard/Immersive remove `#damagePlate` and pilot bar; optional Arcade keeps it; matching status text is not duplicated; Pause summary shows all parts, status and gun heat; touch pause access.
  2. Fire, engine failure, pilot bands, leak and disabled-gun warnings; no duplicate fire/leak; gun damage `60% Damaged` stays distinct from live `Overheat`/`Cooling` in both warning and summary states.
  3. 18-frame matrix: Arcade/Standard/Immersive × chase/cockpit × phone (844×390), iPad (1024×768) and Xbox (1920×1080); cockpit hides pilot/tail while warnings and pause summary preserve critical info; zero HUD layout shift from warnings; no overlap with Pause/Tools.
  4. Airfield Drill real service: Repair clears structure damage while keeping pilot wound; Treat pilot clears the wound; Switch to B6289 transfers the same 52% wounded pilot and warnings/summary follow the new airframe.
  5. Low detail + Injury effects Reduced and Off: warnings and pause summary still report pilot injury while marks/posture presentation changes; low-detail capture.
  6. 2v2 patrol preserves `#orders`, compass, reticle, landing-aid controls and condition summary.
- Existing regressions updated to opt into Arcade where they intentionally verify the historical panel or screenshots: `e2e/aircraft-damage.spec.ts`, `e2e/visual-damage.spec.ts`, `e2e/visual-damage-d03.spec.ts`, `e2e/damage-effects-d04.spec.ts`, `e2e/pilot-posture-d05.spec.ts`, plus `e2e/hud.spec.ts`. See final handoff/PR results for exact pass counts.

### Simulated vs physical

All checks above ran in **desktop Chromium with software graphics (SwiftShader)** at emulated phone, iPad and Xbox viewport sizes. **Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification has not been run and remains pending.** Emulated viewports and simulated controller input are not physical-device passes. No merge or deployment was performed.

## Evidence and ambiguous cues

Screenshots and the full before/after list are in [`docs/screenshots/d06/`](screenshots/d06/README.md). The same damaged snapshot is shown with the optional Arcade panel (`04-arcade-damaged.png`, representing the old permanent layout) and the new Standard layout (`02-standard-damaged.png`, panel removed).

Remaining ambiguous cues to watch in playtesting:

- **Tail-only and gun-mount damage** are still the quietest in-world marks at normal chase distance; the pause condition summary is the authoritative detailed read, and cockpit view relies on it for the hidden tail.
- **Pilot injury** in cockpit view has no cockpit body cue (pilot model hidden); the `Pilot wounded/critical` warning and pause summary intentionally carry it. With **Injury effects: Off**, posture/marks no longer show injury, but the warning and summary still report health — confirm this is the desired accessibility balance.
- **Fire versus fuel leak** is warned as one state while burning (fire wins), matching the previous warning priority; the world fire/vapour effect and pause rows remain distinguishable.
- **Immersive** hides instruments but keeps critical safety warnings and Pause summary; confirm the owner wants this exception rather than fully silent Immersive.
