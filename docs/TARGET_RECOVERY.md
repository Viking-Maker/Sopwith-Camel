# Astra20 · Péronne Supply Yard

**Proposal for design review.** The aim is to let a pilot recognize the damage from a previous sortie and see when enemy supplies get through. All target rules and record shapes below are provisional. This draft changes no game code, saves or tuning.

## What a pilot would see

Use AG17 [#97](https://github.com/Viking-Maker/Sopwith-Camel/pull/97)'s Central Powers landmark **Péronne Supply Yard**, keyed by `east-depot` in [terrain](../src/world/terrain.ts) at world x = 2250, z = 1100 metres. Resolve the position from the landmark each time. The Allied `forward-depot` at Vert Galant stays untouched. The yard exists in the 8 km sector and 20 km experiment. On the 4 km fallback omit the marker, strike opportunity and hit detection. Keep the same campaign record and resolve logistics independently of map detail.

Today [AG18 #102](https://github.com/Viking-Maker/Sopwith-Camel/pull/102) adds Reconnaissance over Bapaume and Escort of an Allied aircraft to Patrol, Interception and Defence. None emits depot damage. Interception still targets the lead Dr.I. [Sector control](SECTOR_CONTROL.md) already records delivery, denial or no change. A denied shipment is an abstract result. There is no evidence of a particular convoy being hit.

Consider a posting with the enemy strip at stage 2 after two failures. The supply and stage columns use today's rules. The optional strafing pass, persistent scenery and diversion of excess supplies to the yard would all be new.

| Filed operation | Supply | Strip | What the next pilot sees |
| --- | --- | --- | --- |
| A · On patrol the pilot strafes the yard twice with confirmed hits, then withdraws before deciding the patrol | Unchanged | 2 → 2 | Both sheds burnt out. The patrol was withdrawn even though the strike hit. |
| B · On a later flight the pilot passes over those ruins and fails Escort | Delivered | 2 → 2 | Enemy crews restore one shed after filing. The other roof is still gone. |
| C · Interception succeeds without a pass over the yard | Denied | 2 → 1 | The next delivery is interrupted. The single standing shed remains. |
| D · Reconnaissance fails | Delivered | 1 → 2 | The forward strip takes this shipment. No second shed yet. |
| E · Defence fails | Delivered | 2 → 2 | The second shed reopens. Reopening report B still describes one restored shed. |

The player can skip the yard on every sortie. No scheduled raid, missed offer or elapsed real time changes it. A different filed mission can still supply it, as in B.

## One decision per filing

Propose two repairable units, represented by integer damage **0** (intact), **1** (one shed down) or **2** (both down). Always show the same shed first. The sheds illustrate total damage, with no per-building identity.

1. At launch bind the campaign, revision, mission ID and target ID. In the fixed-step simulation count each distinct Allied crew projectile once on its first confirmed collision with the yard's authored target volume before or at the filing cutoff. Exclude terrain hits, misses, proximity, map selections and visual effects. Stop at two across the flight. A repeated collision callback for the same projectile adds nothing. Freeze the observed count at the last completed tick when filing begins. No extrapolation for airborne crew or rounds still in flight.
2. Resolve the objective and [sector turn](../src/campaign/sector.ts) once as today. Completion denies supply and lowers the stage by one, failure delivers and raises it by one, withdrawal holds. Stages stay within 0–2. Neither success nor a personal victory proves a hit. A failed sortie, death or withdrawal can still carry confirmed hits.
3. Give the strip first claim. Only a delivery **starting at stage 2** leaves one unit for the yard. Spend it on pre-existing damage before applying new hits. Waste unused capacity. No stockpile, timer or repair of fresh damage. For starting damage `d` and confirmed count `h`, set `repair = 1` if delivered at the cap and `d > 0`, otherwise `0`. Set `end = min(2, d - repair + h)`. Record both causes even when they cancel. A hit on a ruined yard with no repair has zero additional effect.
4. Commit at filing. The next launch uses the committed state. Keep control points, enemy counts, service, aircraft and the existing 75 m per strip stage unchanged. The yard grants no extra control, spawn shift, supply penalty or objective credit. This proposes a use for a previously wasted shipment at the cap. It never funds two improvements.

## Proposed save contract

Keep [storage](../src/campaign/storage.ts)'s database and slot key. A future reader would accept versions 1–4. For v1–v3, display an intact starting yard with no target history. Preserve existing control, stage, dates, crew and turns. Never infer hits or repairs from earlier missions. Loading, browsing and cancelling write nothing. Upgrade only on the first successful mission filing under the new rules.

For v4, extend the existing campaign record with `targetStart`, the zero-based index of the first tracked sector turn. Each turn from that index onward requires exactly one nested record, even for quiet turns. For example, B above would carry these fields alongside its existing supply and stage fields.

```json
{ "target": { "id": "east-depot", "start": 2, "hits": 0, "repair": 1, "end": 1 } }
```

Use the enclosing turn's `missionId` and the crew history's sortie date. The last tracked end is the current state. No second mutable total. On upgrade set the index to the old turn count, zero for absent turns. Validate an integer index within the new turn array, an untracked prefix and a complete tracked suffix starting intact. Require unique turn IDs, the existing crew and sector checks, a known target, bounded integers, continuity and exact replay of each repair and end. Reject corrupt or unsupported records as unreadable and preserve the slot. Never silently reset it.

Use [saveMission](../src/campaign/storage.ts) and [resolveMission](../src/campaign/campaign.ts) with a proposed immutable hit summary bound to the launch. In one read/write transaction read and validate the slot, then check history for the mission ID **before** comparing revisions. A duplicate returns the stored campaign unchanged, even after later filings or with a different retry payload. A different stale mission fails and requires reloading HQ. Reject mismatched evidence. Compute the new turn from stored state, append crew rows, update roster, inventory, date and revision once, validate and put the whole slot. Publish the report only after completion.

An abort, quota error or failed validation leaves the prior revision including its original version. Retry the frozen submission with the same ID. After a lost acknowledgement reload and match by ID. Reload before any commit discards the unfiled flight. Older readers reject v4, so retain a v4-capable reader for a release rollback and disable new filings if necessary. Never down-convert or overwrite upgraded slots.

## Read-only views

| Consumer | Input and limits |
| --- | --- |
| AG17 scenery and maps | Launch snapshot of ID and damage, joined to the active landmark. Select intact, broken or ruined geometry while assembling the existing merged meshes. No storage access or damage from mesh visibility. |
| DS23 Mission Orders | Latest committed ID, damage and stage plus existing stakes. Show a conditional repair only for a damaged yard at stage 2 on failure. Never predict hits. Preserve Launch and Back. |
| DS24 report | Select the exact filed turn by mission ID. Show start, actual repair, additional damage and end once above both pilots. Distinguish hits from effective damage, computed as `end - start + repair`. |
| DS25 newspaper | Use the same report facts for each operation on the edition's sortie date. Group crew by mission ID. Mention changes once, omit quiet sites and avoid claims about unseen convoys. |

Both historical views omit yard claims for missing records. Neither substitutes today's condition. Keep all adapters pure and preserve existing controller and touch navigation.

## Acceptance matrix for implementation

| Exercise | Expected result |
| --- | --- |
| Replay A–E, reloading between sorties and changing pilots | Damage ends 2, 1, 1, 1, 0. Strip ends 2, 2, 1, 2, 2. A recruit inherits the site. |
| Two pilots hit once each, one duplicated callback | Two hits, two pilot rows, one turn, one day and one revision advanced. Solo works with one row. |
| File early with wingman airborne and one impact pending | Only observed hits count. A previously decided objective stands. An undecided withdrawal supplies nothing. |
| Skip the target, cancel before takeoff, pause overnight or play Quick Dogfight | No hit. Only a filed campaign operation can advance recovery. |
| Fail at cap with one damaged shed and one hit | Repair 1, damage ends 1. Report shows both events. With intact sheds the same hit ends at 1. |
| Sweep all three starting stages, damage levels, hit counts and objectives | All 81 combinations stay bounded. At most one improvement per delivery. Denial never damages the yard. |
| Load each legacy version, then file and reopen | No load writes. Old reports stay silent. First tracked turn starts at 0. Reject missing rows, impossible repairs and broken chains. |
| Race two tabs, retry after a later turn, abort a write | Same ID applies once, different stale ID fails, abort preserves the full checkpoint. Retry cannot double repair. |
| Reopen B after E, change sector size, return to 8 km | Report and edition facts for B remain historical. Current yard is intact. No fallback marker or fabricated target. |

## Delivery boundary

First implement the pure reducer, fixture-supplied evidence, migration and transaction tests behind a development gate. Then connect a single optional patrol pass on the 8 km map, two damage variants and the four read-only consumers. Verify the loop on Xbox Series X Edge, Android Chrome and iPad mini 4 Safari 15 before expanding. Review the two-hit threshold and cap-only repair frequency with playtesters.

Later consider dedicated strike orders, visible convoys, more sites and competing repair priorities. Any gameplay effect needs a separate balance review. Chapter length, campaign endings, historical events, promotion rules and loss of the home field remain owner decisions.
