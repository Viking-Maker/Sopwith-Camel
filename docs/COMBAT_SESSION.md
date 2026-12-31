# C11 · Airborne 2v2 session for A14

Use [CombatSession](../src/simulation/combat-session.ts) for the two-Camel versus two-Dr.I encounter. It owns one [C10 Sortie](FORMATION_AI.md), which advances all four aircraft, pilots, guns, rounds and damage models. The [playable patrol](PATROL.md) uses this session. First Contact and the duel keep their original path.

## Integration example

From a sibling folder under src, create one instance for the fight and feed it actual control values. Read events inside the fixed loop. Read poses after catch-up.

```ts
import { CombatSession, roles, type Controls, type CombatTick } from '../simulation/combat-session'
import { surface } from '../flight/ground'

const combat = new CombatSession(surface, { seed: 91, difficulty: 'Regular' })

function fixedTick(input: Controls, consume: (tick: CombatTick) => void) {
  const events = combat.step(input)
  if (events) consume(events)
}

function sendAttackOrder() {
  return combat.command('attack-my-target')
}

function regroup() {
  combat.formation({ shape: 'echelon-left', spacing: 60 })
  return combat.command('form-up')
}

function readFrame() {
  return {
    aircraft: roles.map(role => combat.aircraft(role)),
    contacts: combat.contacts,
    selected: combat.targetId,
    report: combat.report,
  }
}
```

- Call fixedTick once per STEP_SECONDS (1/60 s). Controls contains `flight: { throttle, roll, pitch }` and `trigger: boolean`. Patrol also supplies optional boost, leveling and sectorAid flags for manual flight. They default to the original C11 behavior when omitted. Supply the human controls every tick, including a released trigger. Never tick Flight, FirstContactEncounter, GunnerySession or a second Sortie for these aircraft. Keep the presentation accumulator and interpolation separate.
- Use `combat.paused = true` and discard paused time. Paused or finished steps return null without replaying events. Keep stepping after player loss with neutral input while the team fight continues.
- `restart()` recreates the opening from copied poses, layout, bases and seeds. It clears pause, commands, assignments, projectile buffers, scores and results, then scans the initial contacts again. Drop old views and clear effects, held inputs and the frame accumulator. IDs and projectile sequences repeat across restarts. Create another session to change the scenario.

## Typed surface

Import from `src/simulation/combat-session.ts`. The module exports CombatSession, roles, aircraftIds and the types SessionOptions, Role, AircraftView, Contact, WingmanCommand, Controls, Layout, Order, Status, CombatTick, CombatStats, Loss, AircraftResult and TeamReport.

| Role | Aircraft ID | Team | Control |
| --- | --- | --- | --- |
| player | camel-1 | RFC | Manual |
| wingman | camel-2 | RFC | AI receiving orders |
| enemyLead | dr1-1 | DE | AI |
| enemyWing | dr1-2 | DE | AI |

The first argument is a deterministic terrain height sampler. SessionOptions accepts a seed (91), AI difficulty (Recruit), layout (V with 60 m spacing), area (First Contact arena), friendlyBase and enemyBase (X/Z, otherwise each aircraft's spawn), and partial poses keyed by role. Pilot seeds advance by two in role order, leaving the adjacent seed for the guns. The default opening uses First Contact's airborne geometry and the two leaders' formation slots. Choose safe airborne poses for custom scenarios. Return-to-base steers toward a point without landing.

### Contacts, target and orders

The player scans at spawn and after each tick. Contacts include only live aircraft within 1,250 m (the Regular sight distance, independent of AI difficulty) with clear terrain sight lines. Contact supplies role, id, team, friendly, range in meters, closingSpeed in m/s (positive approaching) and sinceTick for uninterrupted visibility. Read the corresponding pose through `aircraft(contact.role)`. The full roster exists for world rendering. Use contacts for identification and targeting. AI observations still use C10's individual sight, reaction and occlusion rules.

- Selection starts on the closest visible enemy and stays until changed or lost. Ties and cycling use role order. `selectTarget(id)` and `cycleTarget(1)` or `cycleTarget(-1)` return success. Occlusion or destruction selects the next closest visible enemy, or null. Selection cannot steer the player or redirect bullets.
- `command(kind)` accepts all eight [C10 orders](FORMATION_AI.md#orders). Attack captures the selected ID when issued and fails without one. Switching targets later requires another attack order to redirect the wingman. Cover, help and protect refer to the player. A lost assignment follows C10's regroup behavior. `formation(layout)` changes friendly slots only. Send form-up to recall a fighter.
- Commands fail when paused, resolving, finished or either friendly is lost. Check the wingman's order and status after the next tick. Critical damage and safety overrides still apply. A surviving wingman switches to engage-freely on player loss. The player can still select opponents after wingman loss.
- AircraftView includes stable pilot and team identities, previous and current flight states, velocity, heat, projectiles, damage, stats, target and AI formation information. AI slots and status update on the first step. Treat live vectors, projectile lists and metrics as borrowed read-only data.

### Events, scoring and completion

Each non-null CombatTick includes shots, impacts, applied hits, new losses and a report only on completion. Key effects by shooterId and projectileId. Count each event once, even across several ticks in one frame. Do not apply hits again.

CombatStats counts individual rounds, all aircraft hits, the friendly subset, hits received, raw impact damage dealt and received, damageByShooter on each victim, enemy kills, friendly kills and the aircraft's single loss. Raw damage is in C08 points. Use the A09 damage snapshot for actual component health. The fatal applied hit earns credit once. A delayed fire loss credits ignition. Terrain crashes have no shooter credit. Surviving rounds still belong to their original shooter.

Phase starts active. Once one side has no survivors, resolving lets airborne rounds finish while flight, terrain and progressive damage continue. The human trigger is suppressed and the AI has no hostile targets. If both sides are gone, finish immediately. The frozen TeamReport contains the ending tick and four independent final snapshots. RFC survival alone gives victory, DE survival alone defeat, and mutual loss a draw. The report remains readable until restart. No timeout, scoring for assists, wreck simulation or post-combat observation camera is included.

## Campaign sessions

[Astra18](CAMPAIGN.md#astra18--mission-orders) supplies a ground-capable player pose callback to Sortie. Flight advances the Camel once per tick, including power, terrain, rollout and sector guidance. Sortie still owns combat sweeps and damage. The continuous option leaves resolution to the mission after the last enemy falls. Solo mode omits No. 2 from simulation and contacts. Stable combat role IDs track hits and victories while the damage model follows the current serial. DS22 optionally configures `wingmanDeparture`, which owns one DS21 controller and one real Camel tick per fixed step for a present grounded campaign wingman until it hands off to the existing formation AI; DS26 adds an early emergency handoff to the same combat AI for visible threats, attacks on the lead or explicit assistance orders once safely airborne, with one recorded `wingmanDepartureHandoff` (`formation`, `visible-threat`, `lead-attacked` or `assistance-order`). See [Wingman Departure](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join) and [emergency response](WINGMAN_DEPARTURE.md#ds26---emergency-wingman-response-during-departure).

## Reproduction and performance

Run `C11_BENCH=1 npx vitest run src/simulation/combat*.test.ts --silent=false`. The replay uses the game surface, seed 91, Regular pilots and 7,200 ticks (120 seconds). A scripted player rolls alternately, fires for 30 ticks every 240, orders an attack at one second and releases the wingman at ten seconds. The test compares all final flight states, damage, statistics and aggregate metrics after restarting.

| Run | Mean ms/tick | Rounds | Hits | Losses | Overlaps | Closest pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 0.098 | 346 | 15 | 1 | 0 | 19.99 m |
| Restart | 0.050 | 346 | 15 | 1 | 0 | 19.99 m |

Cloud Node 24.22.3 wall time includes session stepping and event collection. Browser checks ran concurrently. This script reaches the time limit with both teams still flying. Separate tests force victory, defeat, draw, late impacts and restart. Measurements exclude rendering, audio and real controls. A14 still needs Xbox Series X, Android phone and iPad mini 4 measurements.
