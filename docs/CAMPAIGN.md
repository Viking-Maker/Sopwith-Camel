# Squadron campaign

[Astra20 · Persistent target damage](TARGET_RECOVERY.md) proposes a five-sortie example at Péronne Supply Yard. The current campaign records sector supply only. Depot strikes and rebuilding await design review.

The squadron owns the war. A pilot owns a career. Choose an entry chapter and a pilot identity for an Allied squadron. The Central Powers are AI-controlled. Historical availability sets the baseline. Strategic actions can change the outcome.

## Astra16 · First posting

Choose **Campaign → New Campaign**. The form arrives complete. Accept immediately or use the three dice independently. The name die uses the selected [place of origin](PILOT_ORIGINS.md). Type up to 48 characters to supply your own name. Origin has no effect on age, rank, appearance or ability. Aim for 10–20 seconds from opening the form to headquarters.

Use the Xbox D-pad or enabled left stick and A, tap, or use Tab or up/down and Enter. B, Escape and Back return one page. The form starts on the portrait die. Two upward presses reach Accept posting. Once filed, the roster is read-only. Headquarters assigns all wingmen and replacements.

The scenario opens on 1 April 1918, the day the RAF formed. The posting to No. 43 Squadron at the game's Vert Galant field, four Camel serials and all personnel are fictional scenario details. Every recruit begins as a second lieutenant aged 18–25. The eight [original SVG studies](../src/campaign/portrait.ts) use shared drawing paths and independent portrait IDs. Extend the ID list and study map together and retain existing IDs for saves.

**Continue Campaign** opens a single valid slot or lists several by current pilot, date and short ID. Inspect the squadron roll, aircraft and mission log. The first log is empty. Mission Orders opens the first playable operations. Dynamic front movement remains future work. Standalone modes remain separate.

**Aircraft** opens the read-only readiness board from the saved inventory. It totals serviceable, damaged and lost aircraft, lists each airframe's serial number, model, recorded condition and sortie count, and orders serviceable aircraft first while preserving source order within each condition. Circles, triangles and diamonds accompany the condition text. If no aircraft is serviceable, the board says so plainly. The board records condition only: it does not reserve aircraft, clear them for takeoff or change the saved campaign. Previous and Next page long inventories; Back, Escape and the controller's B button return focus to Aircraft.

**Mission log** lists the campaign's recorded sorties newest first, keeping later-recorded entries first for the same recorded day. Each entry shows the recorded day, pilot name and ID, aircraft serial, pilot fate, aircraft condition and confirmed victories for that sortie. Former pilots are resolved by ID, and missing or blank pilot names appear as Unknown pilot. New campaigns show an empty log. Previous and Next page long logs; Back, Escape and the controller's B button return focus to Mission log. The log is read-only and never infers, adds or alters history.

**Squadron newspaper (DS25).** **Latest newspaper** opens a short, period-style, read-only edition for the latest filed sortie day, even when the campaign clock has advanced. History rows and recorded `sectorTurns` are joined strictly by `missionId`; an older record without a matching turn shows its recorded operation result and a neutral no-strategic-record note instead of invented consequences. Each strategic operation item names the individual crew by pilot ID, credits only recorded personal victories, states recorded losses, aircraft condition and replacements, and reports the recorded objective, failure reason, actual Allied control change after 0-100% bounding, enemy supply outcome, enemy stage movement at cap or minimum, and any emergency Camel serial using the same interpretation as the combat report. Replacements are named but never counted as crew or casualties, two-person crews form one operation, and duplicate row IDs count once. Headlines vary deterministically from saved facts and stable IDs; quiet days and legacy missionless rows retain neutral fallbacks. The newspaper has no controls of its own, makes no network calls or archive, and never writes to saved campaigns. Tests live in `src/campaign/presentation/squadron-news.test.ts` and `e2e/campaign-newspaper.spec.ts`; captures are in `docs/screenshots/ds25/`. Chromium emulation and simulated Xbox input only; physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending.

### Save contract

[Storage](../src/campaign/storage.ts) uses IndexedDB database `sopwith-camel.campaigns`, store `slots`, keyed by campaign ID. The device preference reset only touches settings. New postings use add-only writes. Headquarters opens after commit. Storage failures leave the draft available for retry. Unknown versions and malformed slots stay untouched. Clearing browser data can erase local records. No cloud sync, import or backups yet.

The v1 record stores a revision and parent, recruitment seed, date, Allied squadron, pilot roll, aircraft, sector control, home field state and dated outcomes. The legacy single-sortie API calls `saveOutcome(campaignId, revision, outcome)` with a stable unique outcome ID. One transaction rejects stale revisions and ignores retries. Each accepted result advances one day for now. Aircraft condition comes from the result independently of pilot fate. Death or capture retains the old record and appends a fresh recruit in the same role with no personal awards, victories or sorties. Only the player role moves the active player ID. No player-facing control can manufacture losses or select a replacement.

Run `npm test` for seeded continuity, malformed saves and transaction tests using fake-indexeddb. Build and run `npm run test:e2e -- campaign.spec.ts` for browser storage, simulated controller, touch and keyboard. On physical devices also check the on-screen keyboard, name editing, readability, timing, reload and controller focus.

## Astra18 · Mission Orders

Open **Campaign → New Campaign → Accept posting → Mission Orders**, or continue an existing posting. Pick an operation, read the orders and launch. Headquarters assigns a serviceable Allied Camel with fuel to the current pilot and another to the first active wingman if possible. A single available machine means a solo flight. The player starts on Vert Galant's runway. A present wingman starts on the ground at the clear east parking spot, taxis to hold short, yields to the player, takes off, joins formation and hands off to the normal formation AI; a solo flight has no ground wingman.

| Operation | Objective |
| --- | --- |
| Combat Patrol | Pass within 300 m of the patrol point 850 m north of the field and clear both Dr.Is. |
| Interception | Destroy the lead Dr.I within three minutes of takeoff. Landing for service does not stop the clock. |
| Airfield Defence | Keep within 1 km of the field for 90 airborne seconds or eliminate both attackers. Crossing the perimeter fails the objective. |

### Strategic stakes (DS23)

Mission Orders shows the current Allied control and balance, the known enemy resupply stage and advance, and each operation's relative priority before launch. Every mission row and briefing lists the projected success, failure and withdrawal effects in percentage points (`pp`) after bounding Allied control to 0-100%, plus the resulting control percentage and resupply stage. The read-only stakes panel sits below the existing briefing so the objective, map, assignment and fixed `Launch` / `Back` controls stay easy to find; it adds no controls and never promises rewards or reveals hidden contacts. Fresh campaigns and legacy v1/v2 saves without sector turns show stage 0 and `No prior sector reports`.

The view reads `sectorRules` and `sectorSummary` from [sector](../src/campaign/sector.ts). Priority comes directly from the existing stakes: each mission's stake is `max(|completed|, |failed|, |withdrawn|)`; distinct stakes are ranked highest to lowest, with the top tier `High`, bottom tier `Low`, middle tier `Moderate` and ties sharing a dense rank. With current rules that maps Airfield Defence (15) to High, Escort (8), Interception (5) and Reconnaissance (3) to Moderate and Combat Patrol (1) to Low. Requested changes are bounded as `clamp(control + requested, 0, 100) - control`, so a `+15` defence at 100% shows `0 pp`. Enemy resupply uses the latest filed `endStage` (or 0 with no prior turns), `sectorRules.maxStage` (2) and `sectorRules.metresPerStage` (75 m): success denies and lowers one stage where possible, failure delivers and raises one stage where possible, and withdrawal leaves the stage unchanged. Browsing, cancelling or returning from orders writes nothing and never advances the campaign date.

Run `npx vitest run src/campaign/presentation/strategic-stakes.test.ts` for priority, all three missions, extreme control 0/100, stage 0/2, legacy saves and immutability. After `npm run build`, `npx playwright test e2e/strategic-stakes.spec.ts --workers=1` covers touch phone/iPad, simulated controller/Xbox layout, read-only checks and unchanged saves; captures are in `docs/screenshots/ds23/`. Physical Xbox Series X, Android phone and iPad mini 4 verification remains pending.

These distances, timers and the northern capture line are provisional scenario rules. Use RB / E / + Throttle and pull back at 47 mph. Follow bearing and range in the supply strip. Tap X to cycle contacts or hold X for wingman signals. Touch players have Target and Orders. Enable the landing aid for runway alignment. Pause and choose **Withdraw to Vert Galant** to break off early. Enemy fire, progressive damage and flight continue after the objective is decided.

**Wingman departure.** A present wingman starts on the ground at the east parking spot using the actual Camel gear and DS21 departure controller. It taxis to the hold-short point, waits safely while the player is on or near the runway, takes off after clearance, climbs, joins the player's formation station and hands off to the existing formation AI after five continuous seconds on station. If a visible threat, an attack on the lead or an explicit assistance order arrives once No. 2 is safely airborne (55 m AGL, 26 m/s, 20 m separation), it hands off once to the existing combat AI before the five-second formation handoff; grounded holds, player runway priority, aborts, Return to Base and calm joins are preserved, and No. 2 regroups when danger clears. The No. 2 readout shows `Taxiing`, `Holding`, `Lining up`, `Takeoff`, `Climbing`, `Joining`, `Formation` or `Unable to depart` during departure, then the existing AI status after handoff. A grounded wingman ordered Return to Base brakes and holds; an airborne one hands off to DS20. After Return to Base the wingman taxis to the west service spot, waits off-runway if it is occupied, and can use shared C12 service jobs and a requested relaunch from its actual parked pose without auto-relaunching after ordinary Return to Base. See [Wingman Departure](WINGMAN_DEPARTURE.md) and [Wingman Service](WINGMAN_SERVICE.md).

**Return to Base.** Choose **Return to base** from wingman signals. A living wingman hands off from its current airframe state to the DS19 landing controller, yields to the player on the runway or final approach, goes around when blocked, lands and taxes clear to the east grass with ordinary ground controls. The No. 2 readout shows concise `Landing`, `Holding`, `Going around`, `Taxiing`, `Parked` or `Unable to land` states. See [Wingman Return to Base](WINGMAN_RETURN.md).

**Land and stop at idle.** Use LT, Shift or Brake. On the runway or apron, pause to file the report. To service and take off again, taxi onto the green apron west of the runway and use the [Airfield Drill controls](AIRFIELD_SERVICE.md). Only an available local spare can replace the current aircraft. Work takes time and combat continues. A shot can interrupt a job. Airframe repairs and pilot treatment are separate. Use full throttle to depart.

Abandoning a stopped aircraft outside the field loses the machine. North of the 1 km line the pilot is captured. A terminal crash or combat loss kills the pilot. Death or capture posts a recruit automatically. A surviving wingman (grounded or airborne) is counted as returned at filing. The report records each pilot's fate and final aircraft separately from the objective. A returned damaged airframe stays unavailable until future workshop support. If a completed mission leaves no fueled serviceable machine, headquarters issues one emergency Camel with a fresh serial.

### Persistence and verification

The last committed posting is the reload point. There is no mid-flight resume. On first mission commit, v1 becomes v2 in the same IndexedDB transaction. Existing history, pilots and serials remain intact. Unsupplied legacy health, fuel and stores start full. Each mission has one stable ID per revision and operation. Its one or two pilot outcomes share the original date and mission ID. Revision and day advance together once. The transaction updates all used airframes, including those parked after switching. It records component snapshots and supplies by serial, health and confirmed kills by pilot, and explicit replacement IDs. A stale revision cannot overwrite another turn. Reports read the committed slot.

Run `npx vitest run src/campaign/mission.test.ts` for fixed-step combat, scripted losses, service, return and progression. Run `npm run build` and `npm run test:e2e -- campaign-missions.spec.ts` for a keyboard and touch flight from posting to the next sortie. Physical Xbox Series X, Android and iPad mini 4 checks remain pending.

**Replacement continuity (DS30).** On death or capture, the archival record keeps the old pilot's original ID, rank, age, portrait, medals, victories, sorties and career history. A fresh recruit takes the same role with a new unique ID, a fresh rank and no inherited awards, and the next briefing assigns only serviceable fueled aircraft to the current pilot and the first active wingman. The filing commits one day, revision and sector turn; reloading Continue, reopening the roll or launching the next operation never posts a second recruit or changes the sector twice. An injured survivor keeps their identity, health and career without a replacement, and a damaged airframe stays unavailable. Exact checks are in `src/campaign/replacement-continuity.test.ts` and `e2e/campaign-replacement.spec.ts`; captures are in `docs/screenshots/ds30/`. Chromium emulation only; physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

**Strategic aftermath (DS24).** The filed mission report starts with one read-only **Strategic summary** above the individual pilot reports. It matches the campaign's strategic turn by the filed `missionId`, never by the latest operation. It shows the recorded objective and any recorded failure reason, start and end Allied control, the actual change as `endControl - startControl` in percentage points with a note when the record was bounded, the recorded enemy supply outcome, the enemy forward stage with its resulting movement or explicit cap/minimum reason, and an emergency Camel serial when one was issued. A failed or withdrawn objective is never turned into success by personal victories, and unresolved flights do not gain a landing claim. Historical v1/v2 saves keep their pilot reports; without a matching strategic turn the summary shows only the recorded result and states that battlefield consequences are unavailable. Viewing or re-opening a report is read-only and never writes storage. See `docs/screenshots/ds24/` and run `npx playwright test e2e/battlefield-consequences.spec.ts --workers=1` for the seeded scenarios and layout checks.

[Orders](screenshots/astra18/orders.jpg) · [Briefing](screenshots/astra18/briefing.jpg) · [Phone](screenshots/astra18/phone.jpg) · [Landscape](screenshots/astra18/landscape.jpg) · [Runway](screenshots/astra18/runway.jpg) · [Return](screenshots/astra18/return.jpg) · [Landing](screenshots/astra18/landed.jpg) · [Report](screenshots/astra18/report.jpg) · [Mission log after reload](screenshots/astra18/log.jpg) · [Portrait cockpit](screenshots/astra18/flight-390.jpg) · [Landscape cockpit](screenshots/astra18/flight-844.jpg) · [Tablet cockpit](screenshots/astra18/flight-1024.jpg)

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

## AG21 · Proposed August 1914 opening (Owner review)

> **Status:** Research recommendation only. Keeps the playable 1918 Picardy testbed unchanged and commissions no runtime, fleet, or art changes. Await owner approval of date, unit, field, and aircraft before starting Astra25 / AG25 / AG26.

### Recommended opening

| Element | Recommendation | Historical basis |
| --- | --- | --- |
| **Date** | **19 August 1914** | First official RFC wartime aerial reconnaissance flights over Belgium. |
| **Unit** | **No. 2 Squadron, RFC** | Commanded by Major C. J. Burke; standardized on the B.E.2a (see [AIRCRAFT.md](AIRCRAFT.md#ag21--august-1914-opening-candidate-owner-review)). |
| **Operating field** | **Maubeuge, France** (Pont-Allant landing ground) | Pre-war French military landing ground used as a BEF/RFC forward hub prior to the Battle of Mons (23 Aug) and the Great Retreat / Siege of Maubeuge (24 Aug). Distinct from the later 1930s Maubeuge–Élesmes aerodrome. |
| **Aircraft** | **Royal Aircraft Factory B.E.2a** (unarmed) | Two-seat tractor biplane, observer in front, pilot in rear, ~70 mph (112 km/h) top speed, wing warping. |
| **First sortie** | *First Orders* (out-and-back reconnaissance) | Short flight north from Maubeuge to observe a village on the approach toward Mons and return to land. |

### Out-and-back route: *First Orders*

```text
Maubeuge (Pont-Allant)  ──[north, ~2.0–2.5 km in game]──▶  Quévy (observation village)
      ▲                                                               │
      └────────────────────[south, ~2.0–2.5 km in game]───────────────┘
```

- **Target flight time:** **3–4 minutes** including takeoff, climb, brief observation orbit/pass (observer confirms automatically when within radius at suitable altitude), return leg, and landing at Maubeuge.
- **Flight math sanity check:** At ~70 mph (~31 m/s) cruise, a compressed **~4.5 km round trip** (2.25 km north to Quévy, 2.25 km south to Maubeuge) takes ~2.4 minutes in level flight, leaving ~1–1.5 minutes for takeoff roll, turn, observation pass, and generous landing approach — matching the 3–4 minute target in [ROADMAP.md](ROADMAP.md#chapter-1--the-dawn-of-air-warfare).
- **Real-world corridor:** Quévy lies roughly **12 km** north of Maubeuge along the cross-border road corridor toward **Ciply / Harmignies** and **Mons** (~21–22 km direct road distance from Maubeuge). The **Sambre** river valley lies south/near Maubeuge; the **Mons–Condé Canal** lies immediately north of Mons (contested during the Battle of Mons on 23 August).

### Separating fact, compression, fiction, and unresolved claims

| Category | What belongs here |
| --- | --- |
| **Documented geography & equipment** | Maubeuge (Pont-Allant landing ground) as an RFC forward base in mid-August 1914; Mons ~21–22 km north across the Belgian border; Quévy (~12 km north of Maubeuge), Ciply, and Harmignies along the approach; No. 2 Squadron RFC equipped with unarmed 70 hp Renault B.E.2a biplanes; 19 August 1914 as the first RFC operational reconnaissance day; German *Taube* monoplanes operated by *Feldflieger-Abteilungen* with 1st Army and infantry rifle fire as realistic early hazards. |
| **Compressed distance** | Scaling the ~12 km real-world Maubeuge–Quévy leg down to **~2.0–2.5 km** in-game (within the existing 4 km–8 km sector scale) so a ~70 mph aircraft completes the out-and-back sortie in **3–4 minutes** including takeoff and landing. |
| **Fictional orders** | Assigning the player's specific rookie crew to observe Quévy as a lone, calm *First Orders* checkout flight; automatic observer confirmation after a few seconds near the village without manual camera or sketching mechanics; generous landing tolerance prompts; simplified absence of weather/mechanical abort rolls on the first sortie. |
| **Unresolved claims** | Exact 1914 runway/grass-field dimensions, tent placements, and surrounding tree lines at **Pont-Allant** (do not conflate with interwar Maubeuge–Élesmes); which specific German *Feldflieger-Abteilung* detachment flew opposite No. 2 Squadron on 19 August specifically; exact individual B.E.2a airframe serial number and crew assigned to a village route near Quévy on that date; whether No. 2 Squadron's 19 August sortie departed Maubeuge itself or a nearby staging strip (sources place initial RFC ops across the BEF forward hubs around Maubeuge). |

### Owner decision needed

Before opening Astra25 / AG25 / AG26, confirm:
1. Accept **19 August 1914 · No. 2 Squadron RFC · Maubeuge (Pont-Allant) · B.E.2a** for *First Orders*?
2. Accept **Quévy** as the compressed (~2.0–2.5 km) observation village north of Maubeuge?
