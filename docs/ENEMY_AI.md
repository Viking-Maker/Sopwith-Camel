# C09 · Enemy pilot

Use one pilot per airborne Dr.I. Start the first encounter with Recruit. No screen or asset changes are required to run the tests.

## Public API

Import from `src/ai`. Flight types come from `src/physics/flight`. Combat, Vec3 and Terrain come from `src/combat`. The declarations below use the exported presets for their exact key sets.

```ts
export declare const fokkerDrI: AircraftConfig
export type Difficulty = keyof typeof presets
export type PilotTuning = typeof presets.Regular
export declare function createPilot(seed: number, difficulty?: Difficulty,
  overrides?: Partial<PilotTuning>): Pilot

export type Behavior = 'patrol' | 'acquire' | 'pursuit' | 'attack' | 'break' |
  'reposition' | 'evade' | 'recover' | 'return' | 'search'

export interface PilotInput {
  own: FlightState
  target: { position: Vec3, velocity: Vec3 } | null
  terrain: Terrain
  area: { x: number, z: number, radius: number }
  weapon: Pick<Combat, 'heat' | 'canFire' | 'overheated'>
}

export interface Pilot {
  readonly behavior: Behavior
  step(input: PilotInput): { flight: FlightInput, trigger: boolean }
  reset(): void
}

```

`presets` exports Recruit, Regular and Veteran. Each has the numeric fields listed below. Supply finite values in world meters, seconds and radians, positive timing and speed limits, and probabilities from zero to one. The controller copies the selected settings. Use a stable integer seed per pilot. Reset the pilot, Combat and both flight states together to replay a sortie.

## Antigravity integration

Run this sequence once per STEP_SECONDS (1/60 s), including catch-up ticks. Skip paused time. Use both aircraft's start poses for observation, then advance both before sweeping projectiles. Keep simulation poses independent of interpolation.

```ts
import { createPilot, fokkerDrI } from '../ai'
import { Combat, type FireInput, type Terrain } from '../combat'
import { flightTelemetry, stepFlight, type FlightInput, type FlightState } from '../physics/flight'

const pilot = createPilot(91, 'Recruit')
const guns = new Combat('dr1', 'DE', {}, 92)

function tick(own: FlightState, camel: FlightState, player: FlightInput,
  visible: boolean, terrain: Terrain, muzzles: FireInput['muzzles']) {
  const { flight, trigger } = pilot.step({
    own, terrain, weapon: guns, area: { x: 0, z: 0, radius: 1900 },
    target: visible ? { position: camel.position, velocity: flightTelemetry(camel).velocity } : null,
  })
  const enemy = stepFlight(own, flight, fokkerDrI)
  const ally = stepFlight(camel, player)
  guns.step({
    position: own.position, orientation: own.orientation,
    velocity: flightTelemetry(own, fokkerDrI).velocity, muzzles, trigger,
  }, [{ id: 'camel', team: 'RFC', start: camel.position, end: ally.position, radius: 3 }], terrain)
  return { enemy, ally, behavior: pilot.behavior }
}
```

Use actual local Dr.I muzzle offsets and choose the arena and collision radius for the encounter. Pass the terrain elevation function even outside the soft perimeter. Supply null whenever visibility is blocked. Combat still needs the physical target for collisions while hidden. Advance all shooters, consume events and apply damage as described in [Gunnery](GUNNERY.md). The pilot checks canFire to begin each burst and holds through cadence so C08 can accumulate heat.

## Balance

The Dr.I copies sopwithCamel and overrides drag (0.0031), stallSpeed (15 m/s), rollRate (2.9), pitchRate (1.5), turnAssist (1.12) and turnDrag (0.16). Faster control response in turns costs level top speed (about 47.5 m/s versus 50). All pilots share this experimental profile.

| Setting | Recruit | Regular | Veteran |
| --- | ---: | ---: | ---: |
| reaction | .65 | .35 | .16 |
| interval | .30 | .18 | .10 |
| aimError (per-axis offset / distance) | .055 | .024 | .009 |
| sight | 950 | 1250 | 1550 |
| memory | 4 | 6 | 8 |
| aggression | .48 | .75 | .95 |
| evasion per eligible decision | .12 | .32 | .55 |
| range | 320 | 430 | 500 |
| burst (randomly scaled 65–100%) | .38 | .58 | .72 |
| rest | 1.5 | 1 | .8 |

Shared overrides in [tuning.ts](../src/ai/tuning.ts) apply as follows.

- Patrol holds heading. Acquire waits for delayed samples. Pursuit leads by up to maxLead 3 scaled by aggression. Attack enters above attackCos .92 and exits below exitCos .8 or beyond exitRangeFactor 1.15. Fire requires cone .045 and heat below heatLimit .78.
- Routine decisions respect minimum .6. Safety and close passes preempt. Break inside breakRange 65 or after an opening overshoot. Reposition after separation 230 or maxBreak 5. Evade for evadeSeconds 2 when a nearby opponent is behind (threatCos −.4, threatRange 320).
- Recovery takes priority below clearance 55 along lookAhead 3 or within speedMargin 6 above stall. Release requires extraClearance 25 and extraSpeed 6. Return starts within boundaryMargin 300 (capped at 35% of arena radius) and ends at 1.5 times that margin.
- Steering uses headingGain 4, bankGain 1.6, rollDamping .18, pitchGain 2.6, maxBank 1.12 and slew 3 units/s. Pursuit reduces power to turnThrottle .28 beyond turnAngle .4.

## Limits and replay

Sight is range-limited in every direction. The caller owns occlusion. Loss immediately cancels fire. Search extrapolates the last sample for up to two seconds then aims at that point until memory expires. Linear prediction assumes default C08 ballistics. Terrain probes every quarter second along current velocity can miss narrow ridges. Extreme dives, deep stalls and small arenas can exceed recovery or turning space.

Run `npx vitest run src/ai/pilot.test.ts --silent=false --reporter verbose`. Four 120-second Regular runs (seed 91) log seconds within 65–430 m and .045 rad of the relative-velocity lead vector, emitted rounds, minimum terrain clearance in meters and visited states. The geometric metric excludes aim jitter and drop. Scripted Camels can leave the arena. These runs measure opportunities, not hit rates or player difficulty.
