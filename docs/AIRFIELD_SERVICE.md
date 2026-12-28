# C12 · Airfield service and finite inventory

[AirfieldService](../src/simulation/airfield.ts) owns the roster and pending work for one battle. No standalone mode creates one. [Campaign](CAMPAIGN.md#airfields) defines the proposed durations. The following choices are provisional tuning.

## Integration

Create one service for all pilots and fields. Give each individual airframe a permanent ID, model, owning faction, fuel and stores fractions in [0, 1], and either a pilot assignment or a parking field. Duplicate aircraft, fields and pilot assignments fail construction. The initial roster starts undamaged. The owner of the battle supplies the starting inventory.

```ts
import { AirfieldService } from '../simulation/airfield'
import { WESTERN_FRONT_AIRFIELD as home } from '../world/terrain'
import { Flight } from '../flight/simulation'
import type { Gear } from '../flight/ground'

function prepare(gear: Gear) {
  const service = new AirfieldService([{ ...home, facility: 'operational' }], [
    { id: 'B3889', model: 'camel', faction: 'allied', fuel: 1, stores: 1,
      location: { pilotId: 'lead' } },
    { id: 'B6289', model: 'camel', faction: 'allied', fuel: 1, stores: 1,
      location: { fieldId: home.id } },
  ])
  const flight = new Flight(gear, 'air', service.damageFor('B3889'))
  const flights = new Map([['B3889', flight]])
  return {
    flight, service,
    requestSwitch: () => service.request('lead', 'B3889', home.id, flight,
      { kind: 'switch', targetId: 'B6289' }),
    afterCombatTick: () => service.step(flights),
  }
}
```

1. Bind the live damage object from `damageFor(id)` to physics and the combat target. Keep it inside the simulation. Apply hits and advance fire once per fixed tick, including while parked. Keep AI, gunnery, projectiles and facility attacks running. The service system never pauses or advances the battle itself.
2. Pass the live flight to `blocked` for a rejection reason or null, then use `request` with the same arguments to check again and start atomically. Require a surviving landing, Parked phase, zero speed, idle throttle, no boost and coordinates inside the chosen friendly service zone. A runway spawn alone cannot qualify. The legacy Free Flight apron indicator has a separate, less restrictive purpose.
3. Call `step` once after combat each 60 Hz tick with all active observations keyed by airframe ID. Consume returned events once, including those from `cancel` and `setFacility`. A new hit, loss, movement, missing or mismatched observation, invalid target, cancellation or field destruction discards work and releases the reservation. A last-tick hit wins. Pause by stopping the entire fixed loop.
4. After a completed switch, rebind the pilot's flight, damage object, weapons, model and observation key to the target at the parked pose before the next tick. Preserve the landing record until takeoff. Keep existing projectiles attributed to their original shooter. Never call standalone restart or full damage reset to service an airframe.
5. Use detached `snapshot()` data for UI. Job progress is work divided by required work. Each operational tick contributes one unit, a damaged field contributes half and a destroyed field rejects every request. Field restoration permits fresh requests. Use `blocked` for action eligibility, including field and pilot checks beyond inventory availability.

## Effects at completion

| Action | Seconds | Effect |
| --- | ---: | --- |
| Refuel | 3 | Fill fuel quantity. Fuel system damage persists. |
| Rearm | 3 | Fill expendable stores. Gun damage and heat persist. |
| Treat | 10 | Restore the surviving pilot's health. |
| Repair | 5 / 15 / 30 | Restore airframe components and clear leaks and fire. Preserve pilot health, hit history and projectile deduplication. |
| Switch | 3 | Transfer pilot and injury, park the old aircraft with its own condition and supplies. |

Repair uses the weakest aircraft component. At or below 60% use major work, at or below 25% or with fire or engine failure use critical work. A surviving forced landing can qualify even though it ends a standalone duel. Terminal losses stay unavailable.

Aircraft parked at destroyed or hostile fields are stranded. A pending switch holds exactly one local, friendly, undamaged, fueled spare. Reservations derive from pending jobs. Damage or loss of a parked spare invalidates the switch. An empty stores rack does not prevent takeoff. Use `expend` to debit fuel and finite stores together. Unlimited arcade guns, heat and handling remain as approved. No consumption rates are imposed.

## Verification and remaining work

Run `npx vitest run src/simulation/airfield.test.ts` for a landing, concurrent assignments, damage and service timing, and seed 91 incoming rounds on the final refuel tick. See [tests](../src/simulation/airfield.test.ts) for combat ordering. A future ground-capable mission owns active aircraft rebinding, parked hit targets, facility damage events, approach aids and service UI. Background workshop queues, supply logistics, save migration and persistent campaign outcomes remain future work.
