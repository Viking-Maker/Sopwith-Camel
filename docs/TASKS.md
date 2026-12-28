# Work queue

Start with the [project plan](MASTER_PLAN.md). The [progress log](PROGRESS.md) records completed work. Check GitHub for an active branch or PR before assigning the same ID. This queue describes planned work, not completed features.

## Assignment order

| ID | Owner | Starting point | Deliverable |
| --- | --- | --- | --- |
| A11 | Antigravity | PR #28, device feedback pending | Cockpit and physical gunsight |
| A12 | Antigravity | A11 tested, cockpit feedback available | Period HUD, target cues and two-aircraft combat report |
| A13 | Antigravity | A12 settings defined | Persistent preferences and controller continuity |
| C10 | Codex | Merged in PR #27 | Multi-aircraft simulation and formation AI |
| C11 | Codex | Merged in PR #29 | [Airborne 2v2 session](COMBAT_SESSION.md) |
| A14 | Antigravity | C11 session merged | Wingmen and multiple opponents in play |
| C12 | Codex | In review from develop 5932a86 | [Airfield service and inventory](AIRFIELD_SERVICE.md) |

Default to one active feature. Reserve Codex time for complex work. After A14 take the next incomplete package from phase 3 of the [delivery sequence](MASTER_PLAN.md). Split later milestones into reviewable assignments when reached.

## A11 · Cockpit and physical sight

Use branch antigravity/a11-cockpit-view. Work from the existing Camel, camera attachments and gun muzzle positions. Chase remains the initial default. Toggle with Xbox Y, keyboard V or a discreet touch button. Remember the choice locally with a safe fallback. Hide obstructing pilot geometry only for the cockpit and restore it on exit.

Show the wooden instrument panel, working gauges, twin guns, propeller, struts and upper wing. Keep movement subtle. Use the physical sight aligned to actual fire, suppress the duplicate floating ring in cockpit view and preserve the external sight. Retain right-stick look, rear view, LT focus in the air and LT braking on the ground. Keep current target indicators for this evaluation. Do not retune flight or damage.

**Acceptance.** Test all flight modes including runway, practice, First Contact and Quick Dogfight. Compare the sight and real bursts at different ranges. Check clipping, focus transitions, smoke, replay, performance and readability on phone, iPad and TV layouts. Document in docs/COCKPIT_VIEW.md. Record owner feedback before A12.

## A12 · HUD, targeting and combat report

- Remove the red square or diamond framing a visible enemy. Keep the red off-screen arrow. Fade distant identification as the aircraft approaches. Keep range discreet and use a small selected-target chevron if needed for larger fights. No electronic lock animation or hit X. Move or suppress ENEMY DOWN where it covers the target.
- Offer Arcade, Standard (default) and Immersive displays. Allow individual assistance choices. Review lead and sight cues with cockpit feedback. Keep the physical sight usable. Do not alter projectile trajectories or AI.
- Verify the [Quick Dogfight report](QUICK_DOGFIGHT.md) against both final snapshots in src/flight/dogfight.ts. The current report summarizes playerCondition. A victory with 38 hits landed and zero received can correctly show a pristine Camel. The missing information is the Fokker's condition.
- Label **Your aircraft** and **Enemy aircraft** separately. Show actual final structure, engine, wings, tail, fuel, guns and pilot condition, highlight damaged parts and state the loss cause. Preserve left/right wing differences. Capture final values before reset, including late damage during observation. Keep valid full-health readings and handle unknown values explicitly.

**Acceptance.** Reproduce an undamaged player defeating a damaged enemy, a damaged winner, defeat, mutual loss and an unrelated enemy crash. Compare the report to both frozen states. Verify no stale results after Fly Again. Check the marker is gone, arrow remains, and all layouts fit with no overlap.

## A13 · Settings and controller continuity

Connect menu preferences in src/settings/preferences.ts to flight, pause, cockpit, HUD and audio. Keep device settings separate from campaign data. Preserve saved difficulty and camera choice. Validate missing, invalid and unavailable storage. Provide defaults and reset.

Reproduce Xbox Edge returning to browser controls after a screen change. Trace full-page navigation, focus, reserved buttons, controller polling and visibility changes separately from saved preferences. Preserve the chosen game input mode where the browser permits. If Edge requires user activation, show a concise recovery cue and document the limitation. Avoid promising control over a browser-owned setting.

**Acceptance.** Navigate home → briefing → flight → pause → report → replay → home using one controller. Test reload, disconnect, background, reconnect, audio unlock and held-button release. Confirm no accidental boost, shot or menu action. Repeat with touch. Record physical Xbox results separately from simulated input.

## C10 · Formation and opponent logic

**Merged in PR #27.** See the [A14 integration contract and seeded results](FORMATION_AI.md). A13 and A14 retain control mapping and presentation ownership.

Use a dedicated simulation branch. Generalize the current one-opponent encounter with stable aircraft, team, pilot and shooter IDs. Preserve the fixed tick, common physics, delayed perception, damage attribution and independent weapons. Add formation spacing, collision avoidance, leader loss, target assignment, engagement, regroup, disengage and return. Expose typed orders, observed contacts, role, target, outcomes and debug metrics to A14.

**Acceptance.** Seed one-versus-one and two-versus-two tests. Include occlusion, crossfire, simultaneous loss, reassignment, ground avoidance, pause and repeatable restart. Measure frame cost and behavior. Preserve the original duel tuning. Document the API and a minimal integration example.

## C11 · Multi-aircraft combat integration

**Merged in PR #29.** Build a [2v2 session](COMBAT_SESSION.md) over C10 with one manual pilot. Own contact selection, order routing, individual statistics, attribution, team results and restart. Keep the existing 1v1 modes and presentation independent.

**Acceptance.** Replay a seeded fight, test target changes and occlusion, friendly fire, pilot loss, late rounds, team outcomes and restart. Measure simulation cost and publish the A14 integration example.

## A14 · Wingmen and larger fights

Consume the [C11 session](COMBAT_SESSION.md) as the single simulation owner. Render independent aircraft, effects and audio. Add friendly identification, target switching, formation selection and controller/touch orders with period-appropriate acknowledgements. Start with cover, attack and regroup, then complete the [order set](CONTROLS.md). Keep Quick Dogfight one-versus-one available. Confirm target and order bindings before changing A11's Y toggle. Display the frozen C11 team outcome and individual contributions without recounting hits.

**Acceptance.** Lead a two-versus-two fight, issue orders, lose a wingman, switch targets, finish and replay. Verify team distinctions without relying on color alone. Check frame times, memory where measurable and cleanup on every required device before increasing group size.

## C12 · Airfield servicing and aircraft inventory

**In review on codex/c12-airfield-service.** [Simulation contract](AIRFIELD_SERVICE.md) for friendly landings, timed service, facilities and atomic aircraft changes.

**Acceptance.** Reject flyovers, rolling touchdowns, hostile fields, unavailable spares and duplicate claims. Continue combat and recheck hits, loss and facility state before completion. Preserve standalone modes and pilot injury across switches.

## Deferred details to carry forward

- Enemy-hit audio sounds artificial. During the audio pass distinguish canvas, wood and engine metal. Attenuate distant hits relative to the player's own engine and guns. Preserve the Xbox mix. Keep this separate from the cockpit task.
- Preserve the approved balance unless playtests identify a reproducible issue. Record shots, hits, difficulty and scenario. A quiet Recruit encounter alone is insufficient reason to change the AI.
- After C12 and ground-capable missions, Antigravity can connect approach aids, parked aircraft, timers and loadout UI. Campaign save and supply integration follow separately.

## Short agent prompt

> Implement [ID] in Viking-Maker/Sopwith-Camel from current develop on a dedicated branch. Read AGENTS.md, your agent guide and the matching docs/TASKS.md section. Follow its acceptance checks and docs/TESTING.md. Preserve approved device support and handling. Update documentation. Submit a PR to develop with results, screenshots where useful, limitations and test instructions. Do not merge or deploy.

## Handoff record

Record task ID, owner, base and head revision, PR, status, checks run, screenshots or replay seed, device evidence, known limits, deployment verification and next dependency. Keep skipped checks explicit. For the original bootstrap assignments, see the [historical work queue](https://github.com/Viking-Maker/Sopwith-Camel/blob/bbf1547f7b850ee1bd7f184afc740387dcf016e9/docs/TASKS.md).
