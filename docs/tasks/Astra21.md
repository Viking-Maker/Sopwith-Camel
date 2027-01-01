# Astra21 — Prove the next sortie remembers the last

Codex · Implemented · `astra21-sortie-continuity` → `develop`

**Prerequisites** · Ready · [Campaign](../CAMPAIGN.md) · [Sequence and decisions](https://github.com/Viking-Maker/Sopwith-Camel/blob/bdec9c2c8e4825526e5a6fda6f83a923b42aa35e/docs/NEXT_20.md)

## Acceptance checks

- [x] Trace campaign/mission.ts through sector.ts and storage.ts for a win, failure and withdrawal. Include solo and two-pilot crews.
- [x] Assert one date advance, revision and sector turn per filing. Replay duplicate and stale reports after reload and compare inventory, control and enemy stage.
- [x] Publish a before/after table with mission IDs and next spawn offsets. Preserve tuning and isolate any failures for follow-up.

## Picardy filing trace

Run `npx vitest run src/campaign/mission.test.ts -t 'Picardy continuity'`. Both a single Camel and a two-Camel posting produce the same sequence. Each row adds one history entry per pilot and one sector turn for the crew. The last column measures the enemy lead at a fresh patrol launch after reload, relative to the normal Z of −850 m.

| Mission ID | Result | April 1918 | Revision | Control | Enemy stage | Next patrol offset and Z |
| --- | --- | --- | --- | --- | --- | --- |
| mission-1-defence | Failed | 1 → 2 | 1 → 2 | 50 → 35 | 0 → 1 | +75 m, −775 m |
| mission-2-patrol | Withdrawn | 2 → 3 | 2 → 3 | 35 → 34 | 1 → 1 | +75 m, −775 m |
| mission-3-intercept | Completed | 3 → 4 | 3 → 4 | 34 → 39 | 1 → 0 | 0 m, −850 m |

[CampaignMission](../../src/campaign/mission.ts) produces a report after landing. [saveMission](../../src/campaign/storage.ts) checks the mission ID before the revision in the same IndexedDB transaction. [resolveMission](../../src/campaign/campaign.ts) applies the crew and inventory changes and records one [sector turn](../../src/campaign/sector.ts). After loading the slot, an identical filing returns the saved campaign and a competing ID at the old revision is rejected. A second reload checks the entire slot, including aircraft, fuel, stores and damage. The test compares the briefing model, pause guidance and actual spawn. No tuning changes were needed.

## Review

Open Campaign → New Campaign → Accept posting → Mission Orders. Launch defence, fly beyond 1 km, return to Vert Galant, land, stop and file. Reload and choose Continue. Look for control 35 and a 75 m advance. Launch patrol and pause before takeoff to check the closer-raiders message. The automated test sets aircraft positions to trigger outcomes and uses fake IndexedDB for repeatability.

Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 remain untested.

Local typecheck, lint, production build and all 530 Vitest cases passed with the seven optional checks enabled (`DS19_BENCH=1 DS20_BENCH=1 DS21_BENCH=1 DS22_BENCH=1 DS26_BENCH=1 DS27_TRACE=1 C10_BENCH=1 npm test -- --maxWorkers=2`). See [PR #119](https://github.com/Viking-Maker/Sopwith-Camel/pull/119) for browser results.
