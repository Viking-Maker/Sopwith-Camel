# C10 · Formation AI and the A14 integration contract

C10 is an airborne simulation library. First Contact and the Quick Dogfight duel retain their tuning. [A14](PATROL.md) fields two Camels and two Dr.Is through C11. Use one simulation owner per aircraft. Do not advance the same aircraft through Flight.tick, FirstContactEncounter or GunnerySession as well.

## Session ownership

For A14 use the [C11 CombatSession](COMBAT_SESSION.md) for the full 2v2 lifecycle. The lower-level example below demonstrates Sortie alone. Running both examples for one fight would advance the aircraft twice.

## Standalone Sortie example

From a sibling source folder, build initial poses once. Use the actual leader state for each side. Spawn order within a team sets succession and breaks equal scores.

```ts
import { Sortie, station, type Controls, type Layout } from '../simulation/sortie'
import { createFlightState } from '../physics/flight'
import { createEnemySpawnState } from '../flight/encounter'
import { surface } from '../flight/ground'

const sim = new Sortie(surface)
const layout: Layout = { shape: 'v', spacing: 60 }

function start() {
  sim.reset()
  const player = createFlightState(40)
  player.position.set(0, 300, 210)
  const opponent = createEnemySpawnState(player, surface)
  for (const team of ['RFC', 'DE']) {
    const friendly = team === 'RFC'
    const lead = friendly ? player : opponent
    sim.formation(team, layout)
    for (let i = 0; i < 2; i++) {
      sim.spawn({
        id: team + i, pilotId: team + '-pilot-' + i, team,
        model: friendly ? 'camel' : 'dr1', seed: (friendly ? 70 : 91) + i,
        state: { ...lead, position: station(lead, i, layout) },
        difficulty: 'Recruit',
      })
    }
  }
  sim.command('RFC1', { kind: 'cover-me', allyId: 'RFC0' })
}

start()
const manual = new Map<string, Controls>()
function fixedTick(playerInput: Controls) {
  if (sim.paused) return
  manual.set('RFC0', playerInput)
  sim.step(manual)
  // Consume sim.hits and each aircraft's guns.shots and guns.impacts here.
  // Interpolate previous and state separately at render time.
}
```

## Exports and lifetime

Import Sortie, station and the types Spawn, Aircraft, Controls, Layout, Formation, Order and Status from [sortie.ts](../src/simulation/sortie.ts).

- `new Sortie(terrain, area?)` takes a height function in meters and an optional horizontal center and radius, defaulting to FIRST_CONTACT_AREA. Use the same terrain for every participant.
- `spawn(spec)` copies the flight pose and returns the aircraft. Provide unique nonempty aircraft and pilot IDs, a nonempty team, model, state and integer pilot seed. Equal teams are friendly. The aircraft ID is also the shooter ID. Provide distinct seeds per aircraft. Optional combatSeed defaults to seed + 1, difficulty to Recruit, order to engage-freely and base to spawn X/Z. Supply a friendly field inside the arena for return orders.
- `aircraft` is a read-only map keyed by ID. Treat its values as borrowed. Read state, previous, velocity, pilot.behavior, guns, damage.getSnapshot(false), lastHitBy, order, status, manual, leaderId, slot, stationError (meters or null), avoiding, contacts and targetId. Slot zero leads. Contacts are IDs at the last scan. A target assignment can briefly outlive visibility. Manual control overrides pilot outputs including avoidance. The order remains available for AI control.
- `formation(team, { shape, spacing })` changes the desired slots. Shape is v, echelon-left, echelon-right, line-abreast or trail. Spacing is measured along each occupied horizontal axis, minimum 25 m. Default V spacing is 60 m. `station(leader, index, layout)` returns a world position. Use it for spawning or debugging only. Joining uses throttle, heading and pitch through the standard pilot and physics.
- `command(id, order)` replaces the order and returns false for a missing or destroyed recipient. Status updates on the next step. See below.
- `remove(id)` deletes the aircraft and its rounds. Keep destroyed aircraft registered until rounds drain if late impacts matter. IDs remain reserved for the sortie to prevent projectile ID reuse. The cap is 32 spawns including removals. `reset()` clears the roster, reservations, layouts, pause, events, metrics and tick. Drop old references and respawn in the same order with the same seeds.

## Orders

| kind | Additional data | Intent |
| --- | --- | --- |
| form-up | — | Stop attacking and rejoin the leader |
| cover-me | allyId of caller | Escort and engage threats within 500 m of caller |
| attack-my-target | targetId at issue time | Engage only that visible opponent |
| engage-freely | — | Break formation on contact, share targets and regroup when clear |
| protect | allyId | Escort the designated ally using the cover radius |
| disengage | — | Stop firing and fly away from a visible contact or the arena center |
| return-to-base | — | Navigate toward base X/Z |
| help-me | allyId of caller | Extend the defensive response radius to 900 m |

Forming becomes holding within 10 m of the slot. Other statuses are engaging, searching (assigned enemy unseen), lost-assignment (missing, destroyed or wrong team), disengaging, returning, retreating and destroyed. A lost assignment falls back to formation until replaced. Fire, structure below 30% or engine below 25% override AI orders with retreat. The first surviving teammate takes command on the next scan after a loss. No button mapping is reserved.

## One step per 1/60 second

1. Skip paused time. A paused step is a no-op. Each active step clears the previous hit list, advances progressive damage and selects live aircraft.
2. Scan at 5 Hz, immediately after roster, order or loss changes and every tick for two aircraft. Reject distant and friendly candidates before terrain queries. Rank by range and proximity to the protected aircraft or leader. Penalize existing claims and favor continuing an engagement. Explicit orders may concentrate fire.
3. Recheck the assigned sight line each tick. C09 delays observation, clears tracks on target switches and retains difficulty-specific aim, bursts and safety behavior. Group pilots predict closest approach over two seconds and split vertically for projected passes under 20 m. Terrain and arena recovery take priority. Opposing pairs retain C09 close-pass handling.
4. Decide from common starting poses. Apply A09 control and configuration modifiers, then step every live flight once. Sweep C08 rounds against all live moving spheres, including allies. Resolve impacts by within-tick fraction with spawn order breaking ties. Friendly fire causes damage. Each entry in `hits` pairs the attributed DamageEvent with its DamageAppliedEvent. Consume events before the next catch-up tick.
5. Record ground contact at 1.5 m clearance and freeze losses. Inspect damage.destructionOutcome for the cause. lastHitBy identifies the last damaging shooter, not necessarily the cause of a later crash. Read cumulative `metrics` for shots, aircraft hits, losses, collisions and minDistance. Collision counts are entries into center separation below 6.4 m sampled at tick ends. Overlaps do not cause damage.

## Reproduction and limits

Run `C10_BENCH=1 npx vitest run src/simulation --silent=false`. The regression compares 1,800 Regular ticks to First Contact using pilot seed 91 and combat seed 1918, including flight state, behavior, trigger, shot and hit counts. A separate flat-ground 2v2 repeats the same 7,200 ticks twice and compares aggregate results.

The scale experiment uses the game's surface sampler, a 3,500 m arena, opposing Regular flights at 300 m altitude, 3,200 m apart with 50 m lateral separation, seeds 91 and 191 plus slot index. Wingmen begin 45 m behind their V slots. Each run covers 120 seconds. Mean slot error covers seconds 20–24 before contact. Cloud Node 24.22.3 wall time includes losses, with no rendering or device input.

| Flight sizes | Mean ms/tick | Shots | Hits | Losses | Overlaps | Closest m | Mean slot error m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1v1 | 0.017 | 38 | 16 | 0 | 0 | 28.87 | — |
| 2v2 | 0.026 | 150 | 48 | 2 | 0 | 21.83 | 0.70 |
| 4v4 | 0.053 | 408 | 97 | 5 | 0 | 15.02 | 0.70 |
| 8v8 | 0.115 | 344 | 130 | 7 | 0 | 17.74 | 0.70 |

One seeded run per size cannot establish balance or device budgets. Pair checks are quadratic within the cap. Combat retains its 64-round limit per shooter and checks each round against all live targets. Dense crossing traffic, tight turns, a faster leader, low altitude or terrain between samples can defeat avoidance or disrupt spacing. Return is steering only. Landing, service, wreck animation, scoring, campaign persistence and the playable group mode remain outside C10. Measure A14 at 2v2 on Xbox, Android and iPad before increasing counts.
