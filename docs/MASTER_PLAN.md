# Sopwith Camel | Knights of the Western Front

**Project plan and session recovery guide** · Baseline reviewed December 27, 2026

Build a single-player WWI browser shooter that makes a turning fight fun within 30 seconds of opening the menu. Make the aircraft recognizable, the controls forgiving and the consequences of each sortie visible on the next one. A new recruit can inherit a squadron's war.

## Resume from a new session

Copy this into a new cloud session with GitHub access.

> Open Viking-Maker/Sopwith-Camel on develop. Read AGENTS.md, docs/MASTER_PLAN.md, docs/PROGRESS.md, docs/TASKS.md and docs/DECISIONS.md. Check the latest commits, open PRs, assigned branches and GitHub checks before choosing work. State what players can do, what is unfinished and the next unblocked task. Preserve approved playtest decisions. If I ask for an Antigravity prompt, give one short prompt referring to the task ID and repository docs. If I ask for review, inspect the diff and test evidence against current develop. Report risks and do not assume deployment from a green check.

1. **Find the working game.** Use [develop](https://github.com/Viking-Maker/Sopwith-Camel/tree/develop), [pull requests](https://github.com/Viking-Maker/Sopwith-Camel/pulls), [Actions](https://github.com/Viking-Maker/Sopwith-Camel/actions) and the [live build](https://sopwith-camel.jgust74.workers.dev/). The default branch main can lag behind. Compare the short build ID with the intended commit. The package version alone does not identify the milestone.
2. **Locate the next task.** [Progress](PROGRESS.md) records merged work and owner feedback. [Tasks](TASKS.md) holds the handoffs. Use the [December 31 review and proposed queue](NEXT_20.md) for the current baseline. The original checkpoint below is historical. Avoid launching a second implementation if one already exists.
3. **Separate decisions from suggestions.** [Decisions](DECISIONS.md) and dated owner revisions define scope. Merged code, tests and PRs establish what exists. This plan orders the remaining work. Candidate aircraft, numerical budgets, sample durations and later work packages are provisional. If records disagree, document the discrepancy before changing behavior.
4. **Work in the cloud.** No owner development machine is assumed. Read [AGENTS.md](../AGENTS.md) and, for Antigravity, [GEMINI.md](../GEMINI.md). Use Node from .nvmrc, npm ci and npm run dev. See [testing](TESTING.md) for the clean build and Playwright sequence. No runtime AI account is needed.
5. **Finish the handoff.** Use a feature branch from current develop and a focused PR back to develop. Check the integrated diff and automation. A merge to develop can trigger the live Cloudflare Worker. Follow [deployment and rollback](DEPLOYMENT.md). Keep release promotion to main separate.

## Where the design lives

| Question | Read |
| --- | --- |
| What did the owner approve? | [18 decisions and revisions](DECISIONS.md), [gameplay](GAME_DESIGN.md), [controller map](CONTROLS.md) |
| What is implemented? | [Free Flight](FREE_FLIGHT.md), [countryside](WORLD.md), [Dr.I](FOKKER_DRI.md), [guns](GUNNERY.md), [practice](FIRST_SHOTS.md), [pilot AI](ENEMY_AI.md), [First Contact](FIRST_CONTACT.md), [damage](AIRCRAFT_DAMAGE.md), [Quick Dogfight](QUICK_DOGFIGHT.md) |
| How does the war progress? | [Campaign rules and sample turns](CAMPAIGN.md), [roster](AIRCRAFT.md), [persistence](ARCHITECTURE.md) |
| How should the game look and sound? | [Art direction](ART_DIRECTION.md), [audio plan](AUDIO.md), [performance](PERFORMANCE.md) |
| How do I test or recover? | [Testing](TESTING.md), [diagnostics](DIAGNOSTICS.md), [Workers deployment](DEPLOYMENT.md) |

## What exists at the checkpoint

| Try it | Current scope | Still ahead |
| --- | --- | --- |
| [Quick Dogfight](https://sopwith-camel.jgust74.workers.dev/flight/?mode=dogfight) | Camel vs Dr.I, difficulty, airborne start, four-second observation, win/loss/draw, RFC report and replay | Both aircraft's condition, more aircraft and encounter choices |
| [Free Flight](https://sopwith-camel.jgust74.workers.dev/flight/) and [runway](https://sopwith-camel.jgust74.workers.dev/flight/?start=ground) | Assisted flight, chase camera, takeoff, landing, parked service eligibility | Cockpit, service transactions, weather and time options |
| [Target Practice](https://sopwith-camel.jgust74.workers.dev/flight/?start=air&practice=1) and [First Contact](https://sopwith-camel.jgust74.workers.dev/flight/?start=air&encounter=1) | Five balloons or one AI opponent, two-way fire, damage and smoke | Preserve these as fast ways to test flight and combat |
| [Hangar](https://sopwith-camel.jgust74.workers.dev/hangar/), [world](https://sopwith-camel.jgust74.workers.dev/world/) and [diagnostics](https://sopwith-camel.jgust74.workers.dev/diagnostics/) | Aircraft inspection, Vert Galant scenery and device checks | Squadron inventory, strategic sector and release evidence |

The [game design](GAME_DESIGN.md) describes five finished modes. Astra16 adds [campaign creation and headquarters](CAMPAIGN.md) for 1918. Astra18 adds [Mission Orders](CAMPAIGN.md#astra18--mission-orders). Survival and Flight School remain ahead. First Contact and Target Practice remain useful practice options. A Quick Dogfight replay never advances campaign time or changes campaign inventory.

## Rules to protect across every phase

- **Devices.** Xbox Series X Edge with an Xbox controller, Android phone Chrome and iPad mini 4 Safari 15. Support simultaneous touch steering and firing, readable TV layouts and controller-only navigation. Fire TV was removed in [PR 24](https://github.com/Viking-Maker/Sopwith-Camel/pull/24). Preserve the Safari 15 production bundle check.
- **Feel.** The owner approved handling and combat balance after iPad playtesting. Preserve the shared 60 Hz simulation, assisted turns, heat-limited guns, gliding after engine failure and separate pilot health. Benchmark proposed tuning changes before replacing the baseline. Keep simulation independent of rendering, input polling and storage.
- **Presentation.** Preserve the Xbox gun/music mix and the red off-screen direction arrow. No yellow or red hit X overlays. Remove the visible enemy square in A12. Keep the chase sight intact until cockpit evaluation. Use WWI materials, instruments and silhouettes. Historical context belongs in the action and a skippable newspaper. No encyclopedia or historical archive.
- **Service.** Land, reduce throttle and stop in a friendly operational service zone before repairs, treatment, resupply or aircraft changes. Only switch to an available serviceable aircraft physically there. No healing by flyover, mode toggle or reload. Restarting a standalone encounter is a fresh sortie.
- **War and career.** Use real history as the starting point and let results change it. Key missions matter more than patrols. Failure can restore enemy supplies, rebuild targets and reverse gains. On death or capture, continue the same campaign with a new recruit. Never transfer personal rank, victories or medals.
- **Cost and ownership.** Give Antigravity most implementation, content and presentation work. Conserve Codex for difficult algorithms, shared state, cross-device problems and technical reviews. Parallelize only after agreeing interfaces and separate files. Keep prompts concise. Store approved assets and provenance in the project, never credentials or private saves.

## Delivery sequence through 1.0

The [roadmap](ROADMAP.md) gives the version labels. These are milestones, not deadlines. Quick Dogfight arrived early. Build on it. The first five assignments are detailed in [Tasks](TASKS.md). Later packages below are a proposed order for delivering the approved scope. Allocate new IDs when work is assigned.

### 1. Finish the single-aircraft experience · phases 0–2

Start from the merged diagnostics, First Flight and First Blood work. Complete A11 cockpit, A12 HUD and report, then A13 settings and controller continuity. Verify the full menu → briefing → fight → report → replay loop with controller and touch. Check the iPad can load the production bundle, the gun sight lines up, and both aircraft's damage remains legible after a replay.

### 2. Air superiority · phase 3

1. **Codex C10** generalizes one opponent into a bounded group. **Antigravity A14** connects models, formation selection, wingman orders, cues and audio. Start with a two-versus-two fight. Measure it on the three devices before raising counts.
2. Expand the [aircraft catalog](AIRCRAFT.md) in small batches. Validate era, faction, role, cockpit, mounts, damage regions and low-detail model for each. Include early reconnaissance aircraft so 1914 does not depend on a late-war fighter. Only Allied aircraft need player controls and cockpits. Keep the Dr.I and other German aircraft as AI opponents. See [Decision 07](DECISIONS.md#revisions).
3. **Antigravity** expands Quick Dogfight setup, Survival waves with aces and high scores, and Free Flight options as maps and weather become available. Add assisted maneuvers with speed, clearance and cooldown checks. **Codex** handles difficult steering, target allocation or performance issues.
4. **Exit.** Fly with a wingman, issue and cancel an order, lose a target, reacquire another, finish a wave and replay without stale contacts, sounds, projectiles or increasing resource use.

### 3. Western Front operations · phase 4

1. **Antigravity** extends the current 4 km square prototype into a measured Western Front sector. Try the proposed 20 km square only after testing visibility, streaming and device budgets. Add friendly and hostile fields, trenches, artillery, villages, bridges, depots, railways, balloons and moving supplies. Show routes, known contacts, objectives and nearest working field on the tactical map.
2. **Codex** defines airframe identity, ownership, facility state and atomic reservation/service rules. **Antigravity** builds approach aids, parked inventory, service timers and loadout UI. Let combat continue during servicing. Handle destroyed facilities and interrupted work without duplicating an aircraft.
3. **Antigravity** builds data-driven objectives and era-appropriate weapons, including bombs, rockets, incendiaries and defensive guns where suitable. Add patrol, scramble, interception, escort, reconnaissance, ground attack and special operations from the [mission pool](CAMPAIGN.md#mission-pool). Use shared damage and objective events. **Codex** handles complex ballistics or AI when needed.
4. **Exit.** Take off, intercept a convoy, return damaged, land and stop, service or switch aircraft, then take off again. Verify unavailable aircraft, enemy fields, moving touchdowns and flyovers cannot grant service.

### 4. Persistent battlefield · phase 5

1. **Codex** defines the campaign turn, versioned local slots, stable IDs, seeded events, checkpoints and one-time outcome application. Implement IndexedDB, migration on a copy, import/export, previous versions and visible recovery errors before relying on persistent progress.
2. **Antigravity** adds forecasts, time, seasons, changing weather, lighting and night cues. **Codex** ensures clouds and glare affect both sides consistently across graphics presets. Safe travel and time compression must resolve route events and stop for contact, danger or critical damage.
3. **Codex** resolves distant missions statistically and applies weighted objectives, supply, repair counters, morale and territorial shifts once per turn. **Antigravity** shows stakes before launch and changes afterward. Offer defensive recovery missions and emergency replacements. Avoid an early unwinnable campaign.
4. **Exit.** Exercise the [sample turn](CAMPAIGN.md#balance-experiments) in both directions. With the example weights, 50 → 51 → 47 → 62. Let a convoy through, watch a target rebuild, then interrupt resupply. Reload each checkpoint and replay a duplicate outcome without a second reward, loss or repair tick.

### 5. Squadron campaign · phase 6

1. Start with one end-to-end chapter. **Antigravity** builds the operations board, mission choices, pilot identity, aircraft availability and recommended assignments. **Codex** connects mission results, off-screen activity, strategic victory and defeat to the saved turn.
2. Add pilot injury, recovery, emergency landing, capture, replacement, promotions, medals, morale, wingman histories, recurring enemy aces and command privileges. Keep automatic assignments available. Distinguish Arcade, Campaign and Hardcore loss rules from HUD assistance and AI skill.
3. Generate a skippable newspaper from saved facts about missions, repairs, personnel, rivals and front movement. Separate fictional outcomes from historical background. Expand the Allied campaign across all [1914–1918 chapters](CAMPAIGN.md#time-and-place) with verified availability and meaningful start and end conditions.
4. **Exit.** Lose a pilot and start the next sortie as a recruit with fresh personal statistics. Verify date, front, inventory, damaged sites, wingmen, squadron history and rivals persist. Verify both strategic victory and defeat in the Allied campaign.

### 6. Headquarters, teaching and sound · phase 7

- **Antigravity** connects the living airfield, operations table, hangar and customization, officers' mess, commander's desk, notice board, logbook and memorial. Briefings show objectives, routes, threats and stakes. Reports summarize consequences. Keep instant replays and skippable transitions.
- Build Flight School lessons for basic control, shooting, landing, service and orders. Offer clear success criteria, immediate retry and accessible controls. Finish adaptive music, engine layers, material-specific impacts, environmental effects and optional captioned voices. Follow [art direction](ART_DIRECTION.md) and [audio production](AUDIO.md).
- **Exit.** A new player can learn, select a sortie, change an assignment, fly, review results and continue with the controller alone. Verify mute, captions, reduced motion, text scaling and touch targets.

### 7. Optional connected saves · phase 8

- **Codex** implements account and slot ownership, approved short-lived console pairing, revocation, queued offline edits, operation IDs and revision checks through a Worker and D1. Use R2 only if justified. **Antigravity** builds pairing, status, backup, restore and conflict selection screens. Keep guest play and local saves available. Test offline startup separately from saving while already loaded.
- **Exit.** Pair a console, move a campaign to a second device, diverge offline, reconnect and preserve both versions. Exercise revoked devices, expired codes, interrupted uploads, corrupt imports and restoration of a previous version. Follow [architecture and saves](ARCHITECTURE.md#hybrid-saving).

### 8. Beta and release · phase 9 and 1.0

- Run all five modes on the [device matrix](TESTING.md#physical-device-matrix). Include repeated restarts, a long busy sortie, disconnect/reconnect, background/resume, touch and controller navigation, audio, damaged landings, pilot succession and save recovery. Record build, device, observed result and open problems.
- Compare quiet and busy scenes using [performance measurements](PERFORMANCE.md#measurement). Review accessibility, assisted play, difficulty, historical accuracy, asset provenance, licensing, credits and privacy. Log unresolved risks with owner decisions. Keep multiplayer, extra theaters and naval expansion outside 1.0.
- Rehearse upgrade and rollback with a backed-up campaign. Verify a clean build and release candidate, document the known-good revision, promote the tested revision to the stable line through review and tag the approved release. Verify the actual Worker build and critical routes, then smoke-test an existing save. Recheck the live branch configuration before publishing.
- **Done.** The player can learn, fight, survive, land, change aircraft, influence the front, lose a pilot, continue the same war and reach a campaign ending. All five modes are playable on supported devices. Local progress survives updates, optional sync recovers conflicts, and release recovery has been demonstrated.

## Keep this record usable

At each handoff update the next task, merged PR or commit, acceptance evidence, owner feedback, known issues and remaining dependencies. Record scope changes in [Decisions](DECISIONS.md#revisions) and edits to release order here. Keep [Progress](PROGRESS.md), [Tasks](TASKS.md) and the [changelog](../CHANGELOG.md) aligned. Do not depend on chat history for any of these decisions.
