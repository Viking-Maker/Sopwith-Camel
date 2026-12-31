# C12 · Airfield service and finite inventory

[AirfieldService](../src/simulation/airfield.ts) owns the roster and pending work for one battle. The standalone Airfield Drill creates one for Vert Galant. [Campaign](CAMPAIGN.md#airfields) defines the proposed durations. The following choices are provisional tuning.

## Astra17 · Airfield Drill

Choose **Free Flight → Airfield Drill** or open `/flight/?mode=airfield`. The drill starts on short final beside the hangars with the throttle at idle. Leave the stick centred and hold the brake until stopped. For the full circuit, use `/flight/?mode=airfield&start=ground`. No campaign or posting is required.

| Action | Xbox | Keyboard | Touch |
| --- | --- | --- | --- |
| Raise / lower power | RB / LB | E / Q | + / − Throttle |
| Rotate at 47 mph | Pull back | Down arrow | Drag down |
| Steer or bank | Left stick | Left / right | Drag sideways |
| Brake | LT | Shift | Brake |
| Choose a service | D-pad left / right | Left / right | Tap the action |
| Start or cancel work | X | Enter or X | Tap the action or Cancel |

Fly a circuit and follow the runway bearing, distance and sink cues. Aim north or south along the gold strip at about 56 mph with wings level. After landing, taxi to the green apron west of the runway. The bearing in the supply strip points to the apron. Close the throttle and brake to zero. The workshop opens automatically. A runway spawn, low pass or rolling landing never qualifies.

A fresh B3889 has minor damage, 55% fuel, 40% ammunition and an injured pilot. Try **Switch** before repair. B6289 takes the same pilot and B3889 stays behind needing repair. To try a round trip between airframes, repair and refuel before switching. Raise power to leave the workshop. Repairs never treat the pilot.

The Fokker keeps flying and firing. A hit, departure or cancellation discards pending work. Pause stops the entire battle. The parked spare can be hit, which can invalidate a reservation. Player guns are safed during a change of aircraft so existing rounds finish their flight before the transfer.

### State and integration

[GroundOperations](../src/flight/airfield-drill.ts) exposes the active serial, readiness, detached snapshot, rejection reasons, commands and latest result. The [workshop](../src/flight/airfield-hud.ts) translates jobs and results to DS04. C12 remains authoritative. The flight loop advances both combat sweeps before work and rebinds the active and parked targets at completion. Both aircraft use the Camel model. The facility starts operational. Facility attacks and campaign transactions are outside this drill.

The drill stores aircraft assignment, component and pilot condition, losses and supplies in session storage under `sopwith.airfield-drill.v1`. Reloading in the same tab starts a new approach or runway attempt with that inventory. Position, the opponent and unfinished work reset. **Reset drill and inventory** starts fresh. Closing the tab ends the session. With storage disabled the roster lasts only until navigation. Campaign IndexedDB slots are untouched.

Provisional drill-only capacities are 15 minutes at full throttle and 400 rounds. Leaks add a full-power fuel drain. Other modes retain their existing guns, handling and damage settings.

[Approach](screenshots/astra17/approach.jpg) · [Repair](screenshots/astra17/repair.jpg) · [Switch](screenshots/astra17/switch.jpg) · [Interruption](screenshots/astra17/interruption.jpg)

## Campaign integration

[Astra18](CAMPAIGN.md#astra18--mission-orders) shares FieldOperations and the workshop. The mission binds campaign serials to the player and wingman, and reserves other serviceable Camels at Vert Galant for switches. The first available spare appears in the workshop. The drill's session storage stays isolated. Campaign supplies use the same consumption rates. The campaign simulates the two flying sides and the player's serviced aircraft. DS27 adds the campaign wingman as a second live observation in the same `service.step()` call: a returned wingman taxis to the west service spot and can use repair/treat/refuel/rearm jobs through typed mission actions, with cancellation, hits, facility state, early filing and loss handled by this contract; see [Wingman Service](WINGMAN_SERVICE.md). Separate attacks on parked reserves and facilities are deferred.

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

Run `npx vitest run src/simulation/airfield.test.ts` for a landing, concurrent assignments, damage and service timing, and seed 91 incoming rounds on the final refuel tick. See [tests](../src/simulation/airfield.test.ts) for combat ordering. Run `npx vitest run src/flight/airfield-drill.test.ts` for the playable adapter and `npm run test:e2e -- airfield.spec.ts` after a build for browser coverage. Background workshop queues, supply logistics, save migration and persistent campaign outcomes remain future work.
