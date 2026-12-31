# Astra19 · Picardy sector control

[Astra20 · Depot recovery proposal](TARGET_RECOVERY.md) explores spending a delivery at the strip cap on existing yard damage. This would preserve the stage and control rules below. No depot state is filed today.

The first posting starts at 50% Allied control. Headquarters shows the committed value.
Control stays within 0–100. The contested band includes 35 and 65. Outside it,
the Central Powers lead below 35 and the Allies lead above 65. Play continues at
both limits so the squadron can recover.

## Experimental balance

| Operation | Completed | Failed | Withdrawn |
| --- | ---: | ---: | ---: |
| Combat Patrol | +1 | −1 | −1 |
| Interception | +5 | −4 | −1 |
| Airfield Defence | +15 | −15 | −1 |

Use the explicit flight objective. Victories, pilot fate and aircraft condition
have no separate control value. Interception uses the supply interdiction weight
from [Campaign](CAMPAIGN.md#balance-experiments). The lead Dr.I remains its target.
An undecided withdrawal concedes routine patrol ground and leaves enemy logistics
unchanged. Breaking off after a decision preserves that decision. Cancelling
before departure files nothing.

A failed objective lets one shipment through. The enemy spends it immediately
rebuilding a forward strip by one stage, up to two. A completed objective denies
supply and reduces readiness by one stage, down to zero. There is no stockpile.
Each stage puts the pair of Dr.Is 75 m closer to Vert Galant at the next launch.
Pause on the runway to see the offset alongside the orders. The compass
continues to show the current objective, bearing and distance. Patrol waypoint, timers, enemy count and
aircraft performance stay fixed. Tune points and distance in
[sectorRules](../src/campaign/sector.ts). The two-stage cap and recovery
transitions are part of the v3 save contract.

For example, a patrol success moves 50 to 51. A failed interception leaves 47
and brings the next raiders 75 m closer. Successful defence restores normal
spacing and brings control to 62.

Filing never repairs, treats, refuels or rearms the squadron. C12 service still
requires a completed ground job. If no serviceable machine has fuel after filing,
HQ adds one emergency Camel under a fresh serial. Damaged and lost records remain.
With only one ready machine the next operation is solo.

A wingman holding, landing, taxiing or parking never commits a turn. Filing
uses the observed pilot and airframe outcomes, even if the wingman is still
airborne. A surviving pilot counted as returned has no implied touchdown.
Losing the wingman affects the roster and inventory without a second control
penalty.

## Persistence and UI handoff

- Call `saveMission` with the launch revision and stable mission ID. IndexedDB
  checks the stored revision, resolves the entire flight and writes one slot in
  one transaction. A duplicate ID returns the stored campaign. A different stale
  submission fails. An abort leaves the prior checkpoint available for retry.
- Loading v1 and v2 is read-only. The first new mission writes v3 using existing
  control and zero initial rebuilding. No strategic results are inferred for
  old flights. The database and store versions stay unchanged. Older builds
  that only understand v1/v2 cannot open an upgraded slot.
- `history` retains one row per pilot. `sectorTurns` holds one record per new
  mission, joined by `missionId`. The mission and objective explain the requested
  change. The optional `failureReason` preserves the flight's pause explanation
  when available. Existing records without this field remain readable. Display the actual change as `endControl - startControl` to account
  for clamping. Use `enemySupply`, `startStage`, `endStage` and optional
  `emergencySerial` for consequences.
- Import `sectorSummary(campaign)` from `src/campaign/sector.ts` for a typed
  read-only view of control, balance, enemyAdvanceMetres and the last turn.
  The last turn is absent before the first strategic filing. HQ continues
  reading `battlefield.control`. All existing orders exports remain unchanged.
- The combat report's single strategic summary matches `sectorTurns` by the
  filed mission ID even when later operations exist. It displays the recorded
  objective, available failure reason, start/end control, actual
  `endControl - startControl` change in percentage points, supply outcome,
  enemy stage movement (including a stage held at its cap) and an emergency
  serial when issued. Historical saves without a matching turn show only the
  recorded result and omit unsupported consequences. Viewing reports is
  read-only.

## Verification

Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` and
`npm run test:e2e -- campaign-missions.spec.ts campaign-wingman.spec.ts campaign.spec.ts`.
For a manual check launch Airfield Defence, cross the 1 km perimeter, return,
stop at idle and file. From a fresh posting expect 35% on 2 April, including
after reload. Launch Combat Patrol and pause on the runway to check the 75 m notice.
Physical Xbox controller, Android touch and iPad mini 4 checks remain pending.
