# C08 · Twin Vickers integration

Import from `src/combat/index.ts`. Runtime exports are `Combat` and the frozen `arcade` defaults. Type exports are `Vec3`, `Gun`, `FireInput`, `Target`, `Terrain`, `Tuning`, `Projectile`, `Shot` and `Impact`.

Create one `new Combat(shooterId: string, team: string, tuning?: Partial<Tuning>, seed?: number)` per aircraft. Use stable unique aircraft IDs and distinct replayable seeds (default 1). Call `reset(): void` on sortie restart to restore the initial seed, sequence, readiness and empty buffers. Clear presentation state then too.

## Antigravity handoff

1. Cache the two local positions from A03 on aircraft creation. Both anchors are direct children of the Camel root at (±0.125, 0.515, −1.51) m, negative X left. Local +X is right, +Y up and −Z forward. The unit quaternion rotates local offsets and optional local unit `direction` into world axes. Combat adds world position only to the origins. Avoid interpolated scene transforms.
2. Advance all flight states for one `STEP_SECONDS` (1/60 s). Inside the fixed loop after each `Flight.tick`, use `previous` as the launch pose and `state` as the endpoint. Build a stable ordered target list with world center `start` and `end`, positive `radius` in meters, string `id` and `team`. Repeat a center for stationary objects. Use one entry per sphere. Ground velocity can use displacement divided by STEP_SECONDS to avoid nose-up taxi drift.
3. Call `step(input: FireInput, targets: readonly Target[], terrain?: Terrain): void` even with the trigger released. Skip paused frames. Sample world elevation in meters with A04 via C07's `surface(x, z)`.
4. Consume all shooters' events before the next tick, including during catch-up. Apply damage separately after all sweeps.

Example from a sibling folder under src, with the existing Camel instance and flight supplied by the caller.

```ts
import { Combat, type Target } from '../combat'
import type { AircraftInstance } from '../aircraft/types'
import type { Flight } from '../flight/simulation'
import { surface } from '../flight/ground'
import { flightTelemetry } from '../physics/flight'

function equip(camel: AircraftInstance) {
  const guns = new Combat('camel-1', 'RFC', {}, 123)
  const { left, right } = camel.attachments.gunMuzzles
  const muzzles = { left: left.position, right: right.position }
  function airborneTick(flight: Flight, trigger: boolean, targets: readonly Target[]) {
    const pose = flight.previous
    guns.step({
      position: pose.position, orientation: pose.orientation,
      velocity: flightTelemetry(pose).velocity, muzzles, trigger,
    }, targets, surface)
    return guns
  }
  return { guns, airborneTick }
}
```

## Reading results

Treat all outputs as borrowed and read-only. The `shots` and `impacts` arrays are cleared at the next step. Queue individual event objects if rendering later. Key effects by (shooterId, projectileId). Start flashes and sound at each Shot's world position with its gun side. Every fifth round across both guns has `tracer` set. Follow those live `projectiles` for trails and terminate at Impact.position, including same-tick hits. Expiry silently removes rounds. Impact.fraction is time within the tick. Terrain has null targetId and targetTeam with zero damage. Shooter ID is excluded, allies can block rounds. Decide friendly damage downstream.

Read `heat` (0–1), `overheated` and `canFire` (next tick readiness including cadence and free slots). Unlimited ammunition needs no inventory. A future ammo check belongs in canFire with debit at pair emission.

## Initial balance and limits

Defaults fire 10 pairs/s at 740 m/s plus world velocity, with a 0.004 rad spread and 5 m/s² downward acceleration. Each target hit reports 10 damage. Five seconds held heats to lockout. Cooling at 0.35/s continues while locked to 0.4, then held fire resumes. These are gameplay tuning choices pending playtesting.

Rounds stop at 2 s or 1100 m of world travel. At most one pair per tick, with a 64-round cap per shooter. Full buffers skip whole pairs. Live rounds compact in place. Each tick costs one analytic relative sweep per round per target sphere plus terrain samples up to the nearest contact. The path uses straight chords per tick. Equal sphere hits follow input order and terrain wins ties. Terrain probes every 2 horizontal meters or less with bisection on entry. Narrower ridges can be missed. Reduce terrainSpacing for finer surfaces at increased sampler cost.
