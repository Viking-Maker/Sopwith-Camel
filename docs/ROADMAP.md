# Delivery roadmap

See the [master plan](MASTER_PLAN.md) for the complete delivery sequence and [task queue](TASKS.md) for next assignments. A10 delivered the first Quick Dogfight ahead of phase 3. The versions below describe scope rather than the current package number.

Each milestone should leave a testable build. Versions indicate sequence, not promised dates.

See the [next 20 proposed PRs](NEXT_20.md) for the build review, ordered briefs and decisions still needed.

## Current priority — campaign and gameplay

Keep the playable 1918 Picardy campaign as the testbed. Finish the work on mission orders, combat reports, newspaper consequences, wingman response, servicing and orders. Test a win, a failure and a withdrawal through the next sortie and a reload. Check that the objective is clear, the fight is fun, landing matters, the result applies once and the next briefing explains what changed. Verify replacement after pilot loss and controller and touch play. Keep current balance until playtesting identifies a problem.

In parallel, research the [historical opening](CAMPAIGN.md#time-and-place) and [aircraft](AIRCRAFT.md). Propose a date, sector, unit, operating field, mission and minimum aircraft roster with sources for service, armament and roles. Validate one enjoyable sortie before commissioning a fleet. Keep German aircraft AI-only.

## Chapter 1 — The Dawn of Air Warfare

Use short reconnaissance sorties to teach flight during August–December 1914. Players can start the campaign directly. Flight Academy remains available later for optional practice and advanced manoeuvres.

**Historical candidate.** Research an August start near Mons with No. 2 Squadron, Royal Flying Corps, flying the B.E.2a. The [RAF Museum account](https://www.rafmuseum.org.uk/blog/a-few-of-the-first-the-rfc-august-1914/) documents the period, role and equipment. Compare a second RFC type and verify the field, opposing units and aircraft before locking the roster. The following sorties are game scenarios.

| Suggested sequence | Assignment | Skill introduced | Target time including landing |
| --- | --- | --- | --- |
| First Orders | Take off, observe a nearby village, return and land | Takeoff, navigation and landing | 3–4 min |
| Enemy Movements | Locate two enemy columns and report their direction | Turning and altitude control | 4–5 min |
| Behind Enemy Lines | Observe enemy positions while avoiding ground fire | Evasion and survival | 4–6 min |
| First Contact | Spot an enemy reconnaissance aircraft and bring the intelligence home | Situational awareness and disengagement | 4–6 min |

Keep routes short. Fly near each reconnaissance point at a suitable altitude for a few seconds. The observer gathers intelligence automatically and confirms each observation. No camera controls or minigame are needed. Once all observations are complete, guide the pilot home. Deliver the report by landing at the assigned friendly field. First Contact requires no shootdown.

Start with generous landing tolerances and optional prompts that fade as the player learns. Allow immediate introductory retries. Test that each recorded outcome affects the campaign only once. Increase danger gradually. Let the vulnerability of the reconnaissance aircraft make the first dedicated fighter with a mounted machine gun feel like a major upgrade on the path to the Sopwith Camel.

## Historical pacing

| Year | Chapter | Target playtime |
| --- | --- | --- |
| 1914 | The Dawn of Air Warfare | 15–25 minutes |
| 1915 | The Fokker Scourge | 30–60 minutes |
| 1916 | The Battle for the Skies | 2–3 hours |
| 1917 | Bloody April | 4–6 hours |
| 1918 | The Final Offensive | 5–8 hours |

Treat these durations and the four introductory sorties as playtest targets. Allied control at 90% or above completes the chapter regardless of elapsed time or mission count. Tune larger early success rewards so a successful opening moves quickly. Test recovery after setbacks without forcing repeat flights solely to fill time.

Advance several weeks between early sorties where appropriate, then shorten the calendar gaps as fighter combat develops. Use the squadron newspaper to explain the passage of time and introduce historically available aircraft, weapons and tactics. For example, a fictional October 1914 dispatch could warn RFC crews that opposing airmen may carry firearms. Keep reports distinct from verified historical events. Check that calendar jumps preserve losses, avoid duplicate events and respect the war outcome rules below.

## Later development

These are approved directions for future work. They do not block the current gameplay pass. Numerical tuning below is provisional except for the victory and defeat rules.

### Campaign progression and the wider war

- Follow the 1914–1918 chapters in historical order with no fixed sortie count. Mission success increases Allied control and failure reduces it according to importance. Failed operations can let the enemy rebuild.
- At 90% Allied control or above, complete the chapter and advance to the next historical opening. An early final chapter win cannot bring Allied victory before 11 November 1918. At 0% Allied control (100% German control) in any chapter, Germany wins the war. A lost airfield or pilot alone does not end the campaign.
- Suggested Allied control bands are 1–9% critical, 10–29% German advantage, 30–44% German initiative, 45–54% contested, 55–69% Allied initiative and 70–89% Allied advantage.
- Infantry and artillery operations, reinforcements, shortages, weather and historical offensives can independently affect territory, missions and enemy strength. Report their effects separately from player actions in the newspaper. Apply each event once, including after reload.

### Airfield evacuation and recovery

Test warnings below 30% Allied control, emergency defence below 20% and evacuation below 10%. Fly serviceable aircraft to a reserve field under possible interception. Preserve evacuated personnel and machines, account for abandoned damaged aircraft and offer a chance to retake the field. Keep repairs, treatment and aircraft changes dependent on landing.

### Careers and squadron reputation

- Try Second Lieutenant at entry, Lieutenant at 10 successful missions, Captain at 25 and 5 aerial victories, Major at 50 and 15, Lieutenant Colonel at 80 and 25. Test greater formation and command responsibility at higher ranks. Check period ranks and attainable mission counts before fixing thresholds.
- Reward exceptional service with mentions in despatches, the Military Cross, Distinguished Flying Cross, Distinguished Service Order and exceptionally rare Victoria Cross, subject to historical dates and eligibility. Keep rank, victories and honours with the individual. Headquarters assigns replacements without player selection. Preserve the former pilot's record.
- Carry squadron reputation across replacements. Explore priority replacement aircraft, experienced recruits, earlier access within historical availability and greater responsibility. Keep recovery possible for struggling squadrons.

### Flight Academy

Expand the existing Flight School mode into optional, replayable lessons. Keep practice targets in training. Protect campaign time, inventory, pilot records and casualties from training outcomes.

1. Learn throttle, takeoff, turns, climbing, stall recovery, approach and landing.
2. Practise spotting, evasive breaks, reversing direction and escaping a pursuer.
3. Learn attack positioning, deflection shooting, short bursts and safe disengagement.
4. Combine wingman support, damage management, emergency landing and return to base in a mock sortie.

Give each lesson a short demonstration, one measurable goal, immediate feedback and quick retry. Support controller and touch. Allow direct campaign entry without graduation.

## Delivery milestones

| Phase | Version | Scope | Exit test |
| --- | --- | --- | --- |
| 0 | 0.0.1 | Cloud bootstrap, agent guidance, CI, preview, input and graphics diagnostics | Record results for each [required device](TESTING.md#physical-device-matrix) and resolve or document blockers |
| 1 | 0.1.0 | First Flight. Camel, assisted physics, chase view, terrain, instruments and engine | Take off, turn, recover and land with controller |
| 2 | 0.2.0 | First Blood. Dr.I, guns, targeting, AI, damage and smoke | Complete and restart a one-on-one fight |
| 3 | 0.3.0 | Air superiority. Formations, wingmen, aircraft, Quick Dogfight, Survival and Free Flight | Replay multiple encounters with commands |
| 4 | 0.4.0 | Western Front. Airfields, service, switching, trains, convoys, balloons, bombs and map | Land to repair or switch and return to battle |
| 5 | 0.5.0 | Living battlefield. Weather, seasons, time, control, rebuilding, supplies and local saves | Reload and observe lasting mission consequences |
| 6 | 0.6.0 | Campaign. Careers, injuries, replacements, medals, rivalries, newspaper and history | Continue the same war after a pilot loss |
| 7 | 0.7.0 | Presentation. Headquarters, customization, briefings, debriefings, music, voices and Flight Academy | Navigate every screen with the controller |
| 8 | 0.8.0 | Cloud. Accounts, pairing, synchronization, backup and recovery | Transfer a campaign between devices and recover a conflict |
| 9 | 0.9.0 | Beta. Performance, balance, accessibility, historical review and fixes | Review device evidence and outstanding release risks |
| Release | 1.0.0 | Knights of the Western Front | Verify production deployment, save compatibility and rollback |

Future candidates include cooperative and competitive play, new theaters, naval operations, seaplanes, further Zeppelin missions and aircraft. Keep these outside the initial release dependencies.
