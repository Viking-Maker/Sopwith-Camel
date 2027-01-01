# DS28 · Context-sensitive wingman orders

DS28 builds on the [DS27 service and relaunch seam](WINGMAN_SERVICE.md), the [DS20 Return to Base guidance](WINGMAN_RETURN.md) and [DS22 departure](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join). The existing signals menu stays in place, but filters its entries by No. 2's live phase and keeps the airborne menu short. Controller bindings are unchanged: tap or release **X** for target/service confirmation, hold **X** for the signals menu, use the D-pad/arrows, **A/Enter** to confirm and **B/Escape** to go back. Touch keeps the existing **Orders** button and menu buttons.

## Offered orders and phases

| Signal | Typed action | Valid phases | Behaviour and cancellation |
| --- | --- | --- | --- |
| Hold position | `hold-position` | Airborne free flight, departure-air and return-approach before final/flare; grounded departure (taxi/hold/lineup/takeoff) | On the ground the existing departure controller brakes to zero with idle power and stays held; it cannot launch and is released by another valid flight order. Airborne it flies a terrain-safe orbit around its issue position with no target and `fire: false`. Repeated input is idempotent and does not move the anchor. Cancelled by any other valid order, including Form up or Return to base. |
| Circle airfield | `circle-airfield` | Airborne free flight, departure-air and return-approach before final/flare (campaign missions) | Flies a safe 450 m orbit around the friendly base at a terrain-cleared altitude, with no target and no firing. Repeated input is idempotent. Cancelled by another order or Form up. |
| Break off attack | existing `disengage` | Airborne when No. 2 is attacking, searching or on a combat order | Reuses the existing typed disengage order: drops the target, stops firing and flies clear. Cancelled by Form up, Engage freely or another order. |
| Defend airfield | `defend-airfield` | Same airborne phases as Circle airfield | Assigns visible raiders within 900 m of the friendly base, otherwise orbits the base at 360 m without firing. It is replaced by another order or Form up. |
| Return to base | existing `return-to-base` | Airborne, return-approach; grounded departure holds in place | Keeps the existing plain DS20 Return to Base available separately. It never auto-services or auto-relaunches. Reissue before final restarts from the live aircraft. Reissue during final or flare keeps the current landing approach. |
| Return, service and rejoin | mission coordinator + DS27 `service`/`rejoin` | Airborne or departure-air; returning before abort/off-field; parked or return-ground waiting | Starts or adopts the DS20/DS27 landing cycle, then runs needed existing C12 jobs (`repair`, `treat`, `refuel`, `rearm`) in order and relaunches with `form-up` only when `wingmanRejoinBlocked()` is clear. Repeated requests during the same cycle are idempotent. Cancel service (or any replacement flight order while airborne) clears the automatic goal without granting partial work. |
| Take off and rejoin | DS27 `rejoinWingman()` | Parked at the Vert Galant service spot | Shown only at the parked menu; disabled with the blocker (`Service in progress`, `No fuel`, `Outside the service zone`, `Service facility destroyed`, `Aircraft is not stopped`, etc.) until the DS27 eligibility check passes. No launch or movement is attempted while blocked. |

The existing **Cover me**, **Attack my target**, **Form up**, **Engage freely** and **Help me** orders remain. **Protect leader** is not duplicated in the menu because single-wingman `protect` and `cover-me` share the same 500 m defensive radius; the typed `protect` order still works through the session API. **Attack my target** stays visible but disabled with `No enemy target selected` when the player has no selected contact. Grounded departure keeps a four-button menu (`Hold position`, `Help me`, `Cover me`, `Return to base`); parked/service states show only service/cancel/launch options.

## Controllers, locking and cancellation

- **One controller at a time.** New airborne orders never start a second flight controller. Issuing one stops/cleans the departure controller (airborne) or cancels the return controller before handing the live pose back to the existing Sortie AI. While the wingman is grounded in departure, `circle-airfield`, `defend-airfield` and `return-to-base` controller switches are rejected; `hold-position` uses the same departure controller's brake path. Touchdown, rollout, taxi, waiting and service lock out flight orders through `wingmanLanded`/service checks. Final and flare approach reject airborne replacement orders and formation changes until touchdown or a safe abort.
- **Cancellation and replacement.** `Form up` and the formation buttons cancel hold/circle/defend/break-off/return and recall No. 2; `Return to base` replaces hold/circle/defend/break-off; `Cancel service` aborts the active C12 job and any automatic service/rejoin goal and leaves the aircraft parked without partial credit. Incoming damage, destroyed facilities, loss and early filing keep the DS27 interruption rules.
- **Eligibility before launch.** `Take off and rejoin` and the automatic cycle both use the DS27 `wingmanRejoinBlocked()` checks (solo, lost/destroyed, departing, servicing, not parked/stopped, outside zone, no fuel, destroyed facility, unknown field). The automated cycle also needs a successful C12 job before it requests relaunch.
- **No unintended fire or resource changes.** Hold, circle and defend set no target; controllers and AI orders pass `fire: false`/no trigger. The order layer never edits fuel, damage, ammunition or supplies directly: only completed existing C12 jobs change them, and incomplete/cancelled jobs apply nothing.

## HUD, map and acknowledgements

`src/flight/wingman-orders.ts` provides the pure menu model and shared `wingmanStageLabel`/`wingmanHudLabel` helpers. The HUD (`#wingStatus`) and tactical-map No. 2 label use the same labels for `Holding`, `Circling airfield`, `Defending airfield`, `Breaking off`, servicing (`Repairing`, `Treating`, `Refuelling`, `Rearming`), departure and return states. Selecting a signal shows a concise `No. 2 · …` acknowledgement for two seconds (`Holding position`, `Circling airfield`, `Defending airfield`, `Breaking off`, `Returning for service`, `Taking off`, `Service cancelled`) before returning to live status. The removed safety warning banner remains removed.

Ground orders can be opened by touch or by holding **X** (keyboard or controller) while parked; a short **X** tap still confirms the selected workshop service, and a short tap in flight still cycles targets. While the signals overlay is open, D-pad/arrows move focus, A/Enter confirms, B/Escape closes without changing orders, and every button remains touch-activatable.

## Modules and tests

- `src/flight/wingman-orders.ts` — pure phase detection, contextual menu options, disabled reasons, labels/acknowledgements.
- `src/ai/formation.ts`, `src/simulation/sortie.ts` — new typed order kinds and safe orbit/airfield-defence navigation; `hold-position` anchors its orbit at issue time.
- `src/simulation/combat-session.ts` — command validation, ground hold, conflict locking, replacement/cancellation and `grounded` state.
- `src/campaign/mission.ts` — DS27-backed `returnServiceRejoin()`, automatic service/rejoin step and `cancelWingmanService()` clearing the goal; `wingmanAutoOrder` exposes the active goal.
- `src/flight/signals.ts`, `src/flight/entry.ts`, `src/flight/tactical-map-model.ts` — contextual menu rendering, ground/air X handling, shared HUD/map status.

Focused checks:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- campaign-orders.spec.ts
```

Added regression coverage:

- `src/flight/wingman-orders.test.ts` — solo/lost/final-lock/busy-service/no-fuel/menu availability, short grounded menu, unavailable-target state, shared HUD/map labels.
- `src/simulation/wingman-orders.test.ts` — safe non-firing hold/circle orbits, defend selection near base vs distant raider, break-off firing stop, repeated input, form-up return and grounded controller rejection.
- `src/campaign/wingman-orders.test.ts` — ground hold braking/cancellation, automatic return → repair/treat/refuel/rearm → relaunch cycle, busy-service cancellation without credit, solo, lost, unavailable-target, fuel-starved eligibility and recovery.
- `e2e/campaign-orders.spec.ts` — browser touch/keyboard/Xbox-pad menu flow over every new signal, disabled target, HUD labels, complete automatic service-and-rejoin cycle, plain Return to Base staying parked and Take off and rejoin, with screenshots in [docs/screenshots/ds28](screenshots/ds28).

## Browser evidence

Captured by `e2e/campaign-orders.spec.ts` at 1280×720 touch viewport (and an 844×390 simulated Xbox pad check) in [docs/screenshots/ds28](screenshots/ds28):

- [Airborne menu](screenshots/ds28/ds28-01-airborne-menu.jpg) · [Break off](screenshots/ds28/ds28-02-break-off.jpg) · [Hold position](screenshots/ds28/ds28-03-hold-position.jpg)
- [Circle airfield](screenshots/ds28/ds28-04-circle-airfield.jpg) · [Defend airfield](screenshots/ds28/ds28-05-defend-airfield.jpg) · [Returning for service](screenshots/ds28/ds28-06-returning-for-service.jpg)
- [Automatic service](screenshots/ds28/ds28-07-auto-service.jpg) · [Automatic relaunch](screenshots/ds28/ds28-08-auto-relaunch.jpg) · [Rejoined](screenshots/ds28/ds28-09-rejoined.jpg)
- [Parked orders](screenshots/ds28/ds28-10-parked-orders.jpg)

## Limits

- **Field geometry:** Circle/Defend use the same flat Vert Galant base and terrain sampler as the existing campaign adapters; arbitrary fields, sloped strips or new obstacles need re-surveying. Orbit guidance uses the existing Sortie terrain recovery and sector boundary.
- **Service scope:** The automatic cycle uses only the existing DS27 repair/treat/refuel/rearm jobs in that fixed order and never switches aircraft, changes serial/pilot identity, or consumes anything outside C12. If service is blocked (for example a destroyed facility) the cycle remains parked and exposes the blocker; it does not invent a facility repair.
- **Device coverage:** The browser evidence is Chromium with simulated standard Xbox input and touch; physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending.
