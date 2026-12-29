# Squadron campaign

The squadron owns the war. A pilot owns a career. Choose an entry chapter and a pilot identity for an Allied squadron. The Central Powers are AI-controlled. Historical availability sets the baseline. Strategic actions can change the outcome.

## Astra16 · First posting

Choose **Campaign → New Campaign**. The form arrives complete. Accept immediately or use the three dice independently. The name die uses the selected [place of origin](PILOT_ORIGINS.md). Type up to 48 characters to supply your own name. Origin has no effect on age, rank, appearance or ability. Aim for 10–20 seconds from opening the form to headquarters.

Use the Xbox D-pad or enabled left stick and A, tap, or use Tab or up/down and Enter. B, Escape and Back return one page. The form starts on the portrait die. Two upward presses reach Accept posting. Once filed, the roster is read-only. Headquarters assigns all wingmen and replacements.

The scenario opens on 1 April 1918, the day the RAF formed. The posting to No. 43 Squadron at the game's Vert Galant field, four Camel serials and all personnel are fictional scenario details. Every recruit begins as a second lieutenant aged 18–25. The eight [original SVG studies](../src/campaign/portrait.ts) use shared drawing paths and independent portrait IDs. Extend the ID list and study map together and retain existing IDs for saves.

**Continue Campaign** opens a single valid slot or lists several by current pilot, date and short ID. Inspect the squadron roll, aircraft and mission log. The first log is empty. Campaign flying, mission generation and dynamic front movement are future work. Standalone modes remain separate.

**Aircraft** opens the read-only readiness board from the saved inventory. It totals serviceable, damaged and lost aircraft, lists each airframe's serial number, model, recorded condition and sortie count, and orders serviceable aircraft first while preserving source order within each condition. Circles, triangles and diamonds accompany the condition text. If no aircraft is serviceable, the board says so plainly. The board records condition only: it does not reserve aircraft, clear them for takeoff or change the saved campaign. Previous and Next page long inventories; Back, Escape and the controller's B button return focus to Aircraft.

**Mission log** lists the campaign's recorded sorties newest first, keeping later-recorded entries first for the same recorded day. Each entry shows the recorded day, pilot name and ID, aircraft serial, pilot fate, aircraft condition and confirmed victories for that sortie. Former pilots are resolved by ID, and missing or blank pilot names appear as Unknown pilot. New campaigns show an empty log. Previous and Next page long logs; Back, Escape and the controller's B button return focus to Mission log. The log is read-only and never infers, adds or alters history.

### Save contract

[Storage](../src/campaign/storage.ts) uses IndexedDB database `sopwith-camel.campaigns`, store `slots`, keyed by campaign ID. The device preference reset only touches settings. New postings use add-only writes. Headquarters opens after commit. Storage failures leave the draft available for retry. Unknown versions and malformed slots stay untouched. Clearing browser data can erase local records. No cloud sync, import, backups or migrations yet.

The v1 record stores a revision and parent, recruitment seed, date, Allied squadron, pilot roll, aircraft, sector control, home field state and dated outcomes. A future sortie calls `saveOutcome(campaignId, revision, outcome)` with a stable unique outcome ID. One transaction rejects stale revisions and ignores retries. Each accepted result advances one day for now. Aircraft condition comes from the result independently of pilot fate. Death or capture retains the old record and appends a fresh recruit in the same role with no personal awards, victories or sorties. Only the player role moves the active player ID. No player-facing control can manufacture losses or select a replacement.

Run `npm test` for seeded continuity, malformed saves and transaction tests using fake-indexeddb. Build and run `npm run test:e2e -- campaign.spec.ts` for browser storage, simulated controller, touch and keyboard. On physical devices also check the on-screen keyboard, name editing, readability, timing, reload and controller focus.

## Longer-term design

The sections below describe the wider campaign plan.

## Time and place

| Year | Chapter | Emphasis |
| --- | --- | --- |
| 1914 | The Dawn of Air Warfare | Reconnaissance and early encounters |
| 1915 | The Fokker Scourge | Dedicated fighters |
| 1916 | The Battle for the Skies | Verdun and the Somme |
| 1917 | Bloody April | Fighter squadrons and rivals |
| 1918 | The Final Offensive | Large formations and late aircraft |

Start with one Western Front battlefield. Test a 20 km square for standard sorties, smaller areas for training and quick play. Include operational airfields, villages, rail lines, bridges, depots, trenches, artillery, balloons and moving convoys. Make strategic positions and their victory or defeat conditions visible before committing to an operation.

## A campaign turn

1. Show a skippable daily newspaper, known threats, friendly inventory, forecast and objectives. Offer several assignments with importance and expected consequences.
2. Auto-select fit pilots and available aircraft. Allow eligible leaders to override. Resolve unselected missions through other squadrons using available strength and skill.
3. Fly the mission. Unexpected threats can force choices. Save critical events such as aircraft loss and emergency landings.
4. Resolve each sortie once. Record pilots, aircraft, objectives and sector changes. Apply supply deliveries, reinforcement and repair progress once per campaign turn. Persist the result before presenting the report.
5. Publish changes in the next briefing. Evaluate strategic victory and defeat. Let setbacks open recovery missions while the campaign is still active.

## Balance experiments

Track sector control from 0 (Central Powers) to 100 (Allied), with 50 neutral. Clamp scores and reverse the signs for simulated Central Powers operations. Treat 35–65 as the contested band for initial testing.

| Allied objective | Success | Failure | Consequence |
| --- | ---: | ---: | --- |
| Patrol | +1 | −1 | Local intelligence |
| Stop a supply convoy | +5 | −4 | Repair supplies denied or delivered |
| Escort bombers | +8 | −6 | Strike reaches the target or loses strength |
| Defend an airfield | +15 | −15 | Preserve or damage parked aircraft |
| Support a ground offensive | +25 | −25 | Shift the front |

Both sides track aircraft, supplies, infrastructure and morale. Resolve distant activity statistically. Give damaged installations a repair counter. A bridge might need four turns and an airfield six. Successful interdiction delays rebuilding. A missed convoy can accelerate it. Avoid charging a single failure twice for the same effect.

Example test: start at 50. An Allied patrol succeeds, then a convoy escapes. Control moves to 47 and supplies reach the enemy. A successful airfield defense brings control to 62. The newspaper should describe the convoy and the recovery.

Use defensive missions, emergency replacements and a protected rear base until the final stage to avoid an unrecoverable early spiral. Apply recovery opportunities to both sides.

## Mission pool

- Air combat — patrols, interception, escort, scramble, air superiority and ace hunts.
- Ground attack — trains, convoys, bridges, depots, airfields, artillery, anti-aircraft positions and offensive support.
- Special operations — balloons, Zeppelins, reconnaissance, rescue, fortified headquarters and protection of observation aircraft.

## Airfields

Try the [standalone Airfield Drill](AIRFIELD_SERVICE.md#astra17--airfield-drill) under Free Flight. It exposes typed ground operations for later sorties and keeps its roster separate from campaign records.

Land at an operational friendly field, reduce throttle and stop inside the service area. A flyover never repairs, heals, resupplies or swaps aircraft. Provide optional approach assistance. Allow loadout changes and switching only to a serviceable aircraft physically present. Reserve the selected airframe and release the former one into its correct repair state.

Suggested starting times in seconds: resupply or switch 3, minor repair 5, pilot treatment 10, major repair 15, critical repair 30. Let the battle continue during service. Damaged facilities slow work. Parked aircraft can be lost and friendly defenses can engage attackers.

## People and loss

- Arcade allows immediate replacement. Campaign uses limited pilots and inventory. Hardcore makes deaths and airframe losses permanent.
- Emergency landing may save a pilot. Behind enemy lines, capture is possible. A wounded pilot can recover while another flies.
- On death or capture, record the pilot's fate, name, portrait, rank, medals, victories, sorties and favorite aircraft. Introduce a fresh recruit. Preserve date, territory, aircraft, surviving wingmen, reputation, damaged targets and enemy aces. Never transfer personal rank or kills.
- Progress from rookie to regular, experienced pilot, flight leader and squadron commander. Unlock wingman choice, aircraft assignment, formation size, rest and mission priority. Keep automatic assignments available.
- Track individual wingmen and enemy rivals across encounters. Report promotions, losses, returning rivals, repairs and strategic shifts in the newspaper. Distinguish fictional reports from documented historical context.
