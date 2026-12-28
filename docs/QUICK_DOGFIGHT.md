# Quick Dogfight and Combat Report

Choose **1v1 · Duel** (default) or **2v2 · Patrol** on the assignment sheet. See [Astra15](PATROL.md) for patrol controls, session ownership and team results. The following describes the original duel.

Task A10 turns the existing A08/A09 **First Contact** encounter into a complete, repeatable one-on-one **Quick Dogfight** game mode over Vert Galant with a WWI Royal Flying Corps preflight order screen, authoritative Victory/Defeat/Draw outcome resolution, a 4-second post-destruction observation window, and an aged-paper **Combat Report (Form A.F. W.3338)**.

## Entry & Preserved Modes

- **Main Menu**: **Quick Dogfight** is active as the first primary menu item, routing directly to `/flight/?mode=dogfight`.
- **Direct URL**: `/flight/?mode=dogfight` (optional `&difficulty=Recruit|Regular|Veteran`).
- **Difficulty Persistence**: Selected difficulty is remembered locally in `localStorage` under `sopwith-camel.dogfight-difficulty.v1` (URL `?difficulty=` overrides and persists the new choice). Falls back safely to `Regular` when storage is unavailable.
- **Preserved Modes**: Free Flight (`/flight/`, `/flight/?start=air`), Runway Start (`/flight/?start=ground`), Target Practice (`/flight/?start=air&practice=1`), First Contact (`/flight/?start=air&encounter=1`), Hangar (`/hangar/`), World (`/world/`), and Diagnostics (`/diagnostics/`).

## Architecture

- **`src/flight/dogfight.ts`**: Pure TypeScript, zero-DOM, renderer-independent controller:
  - `DogfightController`: manages `preflight` → `active` → `observing` → `report` phases.
  - Authoritative outcomes consume existing `AircraftDamageSnapshot`, `game.mode === 'crashed'`, and `encounter.enemyCrashed` states.
  - Engine failure alone (`engineFailed && !destroyed`) does **not** end the sortie — damaged aircraft continue to glide and recover.
  - **4.0-second observation window** (`DOGFIGHT_OBSERVATION_SECONDS = 4.0`) lets players watch destruction before displaying results. If the second aircraft is destroyed on the same tick or during that 4-second window, the outcome resolves to **Draw** (`Mutual destruction`).
  - Finalized `DogfightReport` is immutable and strictly one-shot (duplicate evaluations cannot alter or re-fire results).
  - `HeldInputGuard`: requires a `650 ms` guard delay **and** release of confirm inputs (`A`, `Enter`, `Space`) before activating preflight launch or Combat Report replay, preventing accidental restarts from held inputs.
- **`src/flight/dogfight.css` & `flight/index.html`**: Aged RFC paper styling for the **Quick Dogfight** preflight order sheet, unobtrusive `#dogfightObserve` countdown banner, and **Combat Report** with dotted typewritten ledger rows, component breakdown cells, and rotated military ink stamps (`CONFIRMED VICTORY`, `SORTIE LOST`, `MUTUAL LOSS`).
- **`src/flight/entry.ts`**: Wires Quick Dogfight lifecycle, pause menu with inline **Abandon mission** confirmation (`Keep flying` / `Abandon`), complete reset between sorties (`Fly Again` and `Change Difficulty`), and lazy-loaded music transitions using the existing repository MP3 tracks:
  - Preflight: `Morning Briefing.mp3`
  - Active combat & observation: `Approaching Threat.mp3` (at the preserved `musicLevel = 0.4` behind Xbox-tuned gunfire)
  - Combat Report: `Officers' Mess.mp3`

## Combat Report Fields

Every value is populated from actual simulation state:

- **Outcome and cause**. The sortie summary records victory, defeat or draw. Each lost aircraft has its own cause.
- **Mission Duration** (`MM:SS`) and **Difficulty** (`Recruit`, `Regular`, `Veteran`)
- **Rounds Fired**, **Hits Landed**, and **Accuracy** (`XX.X%`)
- **Hits Received**
- **Your aircraft** and **Enemy aircraft**. Each card shows the condition of the structure, engine, left wing, right wing, tail, fuel and guns, plus pilot health and injury status. Damaged parts are highlighted. A valid full reading displays as 100%. An unavailable or invalid reading displays as Unknown.
- **Final condition**. Both snapshots are captured at the end of the four-second observation window, including any damage sustained after the first loss. Fly Again starts a fresh sortie.
- **Aerial victory claim**. A qualifying victory displays `1 Confirmed — Fokker Dr.I (425/17)`. Draw displays `Unconfirmed — Both Aircraft Lost`. Defeat and an enemy terrain impact carry no confirmed claim. Terrain impact still counts toward the sortie outcome.

Actions: **Fly Again**, **Change Difficulty**, and **Main Menu**.

## Controls

| Action | Xbox Controller | Keyboard | Touch |
| --- | --- | --- | --- |
| Navigate preflight / report / pause | D-pad / Left stick | Arrow keys / Tab | Tap |
| Confirm / Launch / Fly Again | **A** (guarded) | **Enter / Space** (guarded) | Tap |
| Pause / Abandon menu | **Menu / View / B** | **Esc / P** | Tap Pause |
| Fire / Enemy focus | **RT** / **LT** | **F** / **Shift** or **T** | **FIRE** / **FOCUS** |

## Protected Features Preserved

- No changes to `src/physics/flight.ts`, `src/ai/`, `src/combat/`, or `DEFAULT_DAMAGE_TUNING` in `src/flight/damage.ts`.
- Xbox gunfire volume (`0.42` / `0.33`) and `musicLevel = 0.4` preserved.
- Safari 15 build target (`target: ['es2021', 'safari15']`) preserved.
- Center-bead gunsight (`#reticle`) and off-screen directional arrow (`#enemyOffscreen`) preserved unchanged.

## Sol01 targeting cues

A visible enemy has a small Dr.I identification label above its silhouette. The label and accompanying range fade from full opacity at 350 m to hidden at 125 m. The red off-screen directional arrow and range stay active when the enemy leaves the view. During observation, the report countdown banner announces the loss. HUD presets and individual assistance choices are scheduled for Astra13.

## A10 verification

- `npm run typecheck` — passed
- `npm run lint` — passed
- `npm run test` — **21/21 files, 166/166 tests passed** (includes new `src/flight/dogfight.test.ts` covering persistence, engine-failure gliding, Victory/Defeat/Draw, simultaneous destruction during observation, duplicate prevention, resets, and `HeldInputGuard`)
- `npm run build` — passed
- Playwright E2E (`e2e/quick-dogfight.spec.ts`, `e2e/main-menu.spec.ts`, `e2e/first-contact.spec.ts`, `e2e/aircraft-damage.spec.ts`) — **10/10 passed** in headless Chromium (`SwiftShader`)

## Visual Verification (`docs/screenshots/a10/`)

- `01-preflight-desktop.png` — `1280×720` desktop preflight order over airborne Vert Galant scene
- `02-observation-banner.png` — 4-second post-destruction observation banner
- `03-report-victory-desktop.png` — Victory Combat Report with crimson `CONFIRMED VICTORY` stamp
- `04-report-defeat-desktop.png` — Defeat Combat Report with `SORTIE LOST` stamp
- `05-report-draw-desktop.png` — Draw Combat Report with olive `MUTUAL LOSS` stamp
- `06-preflight-phone.png` — `844×390` landscape phone preflight layout
- `07-report-phone.png` — `844×390` landscape phone Combat Report (zero horizontal clipping)
- `08-report-tablet.png` — `1024×768` tablet Combat Report layout
- `09-report-tv.png` — `1920×1080` TV Combat Report layout with safe margins

## Known Limitations

- Automated verification ran in headless Chromium (`SwiftShader`). Physical-device testing for audio transitions, controller ergonomics, and viewport safe margins remains pending on the [required devices](TESTING.md#physical-device-matrix).
- Quick Dogfight is currently fixed to Sopwith Camel F.1 vs. Fokker Dr.I (425/17) over Vert Galant; aircraft/map selection and campaign progression remain out of scope for A10.
