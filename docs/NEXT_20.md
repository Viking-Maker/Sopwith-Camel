# Next 20 pull requests

**December 31, 2026 · Proposal against develop at `0c5bbb1`** · [Roadmap](ROADMAP.md) · [Queue](TASKS.md) · [Testing](TESTING.md)

Start **Astra21** and **AG21** independently. The first tests whether a sortie matters on the next launch. The second checks whether the historical opening can work with one aircraft and a short route. Pick up **DS29** once [DS28 #111](https://github.com/Viking-Maker/Sopwith-Camel/pull/111) lands. That order keeps campaign playtesting moving while historical research proceeds.

## What we have built

| Playable on develop | Evidence | Gap to close |
| --- | --- | --- |
| Assisted Camel flight, chase and cockpit views, Free Flight, practice, Quick Dogfight against a Dr.I, component damage and visible injury | [Flight](FREE_FLIGHT.md), [cockpit #100](https://github.com/Viking-Maker/Sopwith-Camel/pull/100), [damage](DAMAGE_HUD.md) | Retest controller focus on physical iPad after #114–117. [AG20 audio #101](https://github.com/Viking-Maker/Sopwith-Camel/pull/101) remains open. |
| 1918 Picardy headquarters, local slots, crew succession, tactical map, patrol, interception, defence, reconnaissance and escort | [Orders](../src/campaign/orders.ts), [campaign](CAMPAIGN.md), [mission tests](../e2e/campaign-missions.spec.ts) | The existing browser route covers withdrawal. Also follow success, failure and successor through the next launch. |
| Sector control, enemy supply stages, briefing stakes, filed reports and newspaper (#77, #107, #110, #112) | [Rules](../src/campaign/sector.ts), [campaign news](../src/campaign/presentation/squadron-news.ts) | A supply denial proves no physical hit. [Astra20 #106](TARGET_RECOVERY.md) is a merged proposal. Yard damage is absent. |
| Wingman takeoff, join, emergency response, return, landing, service and requested relaunch (#96, #108, #89, #109) | [Departure](WINGMAN_DEPARTURE.md), [service](WINGMAN_SERVICE.md) | DS28 exposes contextual orders. Test the entire cycle through that menu after integration. |

At this checkpoint, typecheck, lint, build and 494 unit tests passed with seven skipped. Three targeted Chromium tests passed across campaign missions and wingman service. The full browser suite and physical devices were not run for this review.

The [current sector](SECTOR_CONTROL.md) remains playable at both extremes. The [planned chapters](ROADMAP.md#campaign-progression-and-the-wider-war) end at 90% Allied control or 0%, with special final-war timing. Keep the 1918 testbed intact. The proposed 1914 trial stops after one delivered report. Chapter transitions, the remaining three introductory sorties, evacuation, Survival, optional Flight Academy, weather and cloud sync remain outside this batch.

## Proposed order

Numbers are priorities within this proposal. GitHub assigns PR numbers when work opens. Dependencies determine when work can start. Both open PRs above are outside the count.

### 1–6 · Validate the Picardy campaign

Keep current balance. Prioritize reproducible blockers discovered in these flights before adding features.

| Order | Brief | Owner | Start after |
| --- | --- | --- | --- |
| 1 | [Astra21 · Prove the next sortie remembers the last](tasks/Astra21.md) | Codex | Ready |
| 2 | [AG21 · Verify the August 1914 opening](tasks/AG21.md) | Antigravity | Ready |
| 3 | [DS29 · Fly the wingman orders through a full turnaround](tasks/DS29.md) | DeepSeek | DS28 #111 |
| 4 | [DS30 · Follow a replacement into the next operation](tasks/DS30.md) | DeepSeek | Astra21 |
| 5 | [AG22 · Make the return leg clear in Picardy](tasks/AG22.md) | Antigravity | Astra21 |
| 6 | [AG23 · Playtest one complete Picardy posting](tasks/AG23.md) | Antigravity | DS29, DS30, AG22 |

### 7–12 · Make one supply yard remember the fight

**Depot approval** means the owner accepts a trial of two distinct hits and one repair from delivery starting at maximum strip readiness, as proposed in [Astra20](TARGET_RECOVERY.md). If deferred, continue with the opening independently.

| Order | Brief | Owner | Start after |
| --- | --- | --- | --- |
| 7 | [Astra22 · File yard damage and enemy repairs atomically](tasks/Astra22.md) | Codex | Astra21, depot approval |
| 8 | [Astra23 · Count confirmed hits at Péronne](tasks/Astra23.md) | Codex | Astra22 |
| 9 | [AG24 · Show the damaged supply yard on the next flight](tasks/AG24.md) | Antigravity | Astra23 |
| 10 | [DS31 · Brief pilots on the supply yard](tasks/DS31.md) | DeepSeek | Astra23, AG22 |
| 11 | [DS32 · Explain a strike and rebuilding in the dispatches](tasks/DS32.md) | DeepSeek | DS31 |
| 12 | [Astra24 · Replay the supply war across several sorties](tasks/Astra24.md) | Codex | AG24, DS32 |

### 13–20 · Fly First Orders in 1914

**Opening approval** means the owner selects the date, unit, field and aircraft from AG21. The B.E.2a near Mons is a candidate. This work can begin before the yard ships. Keep German aircraft AI-only.

| Order | Brief | Owner | Start after |
| --- | --- | --- | --- |
| 13 | [Astra25 · Separate First Orders from the 1918 posting](tasks/Astra25.md) | Codex | AG21, opening approval |
| 14 | [AG25 · Build one reconnaissance aircraft for First Orders](tasks/AG25.md) | Antigravity | Astra25 |
| 15 | [AG26 · Lay out the home field and observation village](tasks/AG26.md) | Antigravity | Astra25 |
| 16 | [Astra26 · Fly the two-seater and collect an observation](tasks/Astra26.md) | Codex | Astra25 |
| 17 | [Astra27 · Deliver intelligence by landing at home](tasks/Astra27.md) | Codex | Astra26, AG26 |
| 18 | [DS33 · Guide the observer flight without a tutorial menu](tasks/DS33.md) | DeepSeek | Astra27, AG25 |
| 19 | [AG27 · Launch and retry First Orders from headquarters](tasks/AG27.md) | Antigravity | DS33, AG23 |
| 20 | [DS34 · Decide whether First Orders is ready to expand](tasks/DS34.md) | DeepSeek | AG27 |

## Opening an assignment

Follow the brief-first approach used in [DS28's initial commit](https://github.com/Viking-Maker/Sopwith-Camel/commit/854c2ea5faf7c61115cc704fbfd17e1cb7ae5ea2). These are proposed assignments. No implementation branches are reserved.

1. Check open PRs and prerequisites against current develop. Use the branch in the brief. If this planning PR has landed, change that brief to In progress in the first commit. Otherwise copy only the selected brief. Open one draft PR to develop titled `ID · Title` with the unchecked list.
2. Coordinate shared files before parallel work. Astra owns simulation and save contracts. DeepSeek consumes read-only presentation data and tests the integrated paths. Antigravity owns scenery, aircraft and menu integration. Serialize overlapping panel edits and recheck the latest save reader before merging.
3. Describe the player-visible change, linked prerequisites and exact preview path. For research provide sources and a review walkthrough. For code follow [testing](TESTING.md), include deterministic evidence and relevant browser results. Attach UI captures under `docs/screenshots/<id>/` where useful.
4. Record skipped checks, risks and actual hardware results separately for Xbox Series X Edge, Android Chrome and iPad mini 4 Safari 15. Update the brief, queue, progress and changelog with the PR as work lands. Leave merge, deployment and promotion to the reviewer.
