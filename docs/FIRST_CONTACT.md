# A08 — First Contact: Enemy Aircraft Integration and Combat HUD

Task A08 introduces the first playable one-on-one aerial combat encounter between the player's **Sopwith Camel F.1** and an AI-controlled **Fokker Dr.I Triplane** (`425/17` red livery) over Vert Galant using the existing A06 aircraft factory, C08 gunnery core, C09 enemy pilot AI, and shared 60 Hz flight simulation.

## Entry & Modes

- **Menu**: **Main Menu → Free Flight → First Contact**
- **Direct URL**: `/flight/?start=air&encounter=1` (optional `&difficulty=Recruit|Regular|Veteran`)
- **Pause Settings**: Toggle **First Contact** and select AI pilot difficulty (**Recruit**, **Regular**, **Veteran**) inside the pause dialog.
- **Preserved modes**: Ordinary Free Flight (`/flight/`, `/flight/?start=air`), Runway starts (`/flight/?start=ground`), Target Practice (`/flight/?start=air&practice=1`), Hangar (`/hangar/`), and Diagnostics (`/diagnostics/`). Practice balloons do **not** spawn during First Contact.

## Architecture

- **`src/flight/encounter.ts` (`FirstContactEncounter`)**: Pure TypeScript encounter controller (zero rendering/DOM dependencies).
  - Spawns the Fokker Dr.I ~485 m ahead, offset horizontally (+58 m) and vertically (+24 m), on an oblique crossing heading so the opening pass avoids an immediate head-on collision.
  - Steps `createPilot(seed, difficulty)` from `src/ai/` inside the same fixed 60 Hz loop (`STEP_SECONDS`), observing both aircraft's starting poses with terrain line-of-sight occlusion (`isLineOfSightClear()`), advancing both aircraft via shared `stepFlight(..., fokkerDrI)`, and passing moving collision volumes (`start` → `end`, radius `3.2 m`) to both `Combat` instances.
  - Exposes a clean typed `DamageEvent` interface prepared for A09 component damage without destroying either aircraft during A08.
  - Computes advisory predictive lead points (`computeLeadPoint()`) accounting for relative motion, projectile travel time, inherited shooter velocity, and ballistic drop (no auto-aim or magnetic bullets).
  - Detects near-miss events (`14 m` shell around the player outside hit radius).
- **`src/flight/gunnery.ts` (`GunnerySession`)**: Extended cleanly to accept dynamic external moving targets (the enemy Fokker Dr.I) and attach `shooterId` to queued shot/impact events while preserving full Target Practice compatibility.
- **`src/flight/gun-effects.ts` (`GunEffects`)**: Extended to render both shooters' muzzle flashes and tracers (golden-orange player vs distinct crimson-amber enemy) while remaining **strictly constant at 4 instanced draw calls** with bounded pools (`10` flashes, `128` tracer streaks, `128` soft puffs, `64` debris pieces).
  - Visual polish: aircraft hit debris is scaled smaller than balloon debris and suppressed on direct player hits so no oversized rectangles obscure the chase camera.
- **`src/flight/camera.ts` (`Chase`)**: Smoothly rotates toward the enemy when holding **LT** (controller), **Shift** (keyboard while airborne), **T**, or the touch **FOCUS** button, keeping all aircraft controls active and preserving LT braking on the ground, free look, rear view, and chase distance cycling.
- **`src/audio/gun-sfx.ts` (`createGunAudio`)**: Added distance-attenuated enemy gunfire (distinct lower/sharper LMG 08/15 report), incoming hit impact sound, subtle near-miss whiz, and distance-sensitive procedural rotary engine hum respecting existing volume/mute/pause settings. Music assets are untouched.

## Target identification

Sol01 replaces the visible diamond with a small Dr.I and range label, which fades between 350 m and 125 m. The red off-screen arrow continues to show direction and range. The First Contact panel shows a compact enemy loss notice.

## Controls (First Contact)

| Action | Xbox Controller | Keyboard | Touch (Phone / Tablet) |
| --- | --- | --- | --- |
| Fire twin Vickers guns | Hold **RT** | Hold **F** | Hold **FIRE** |
| Enemy focus camera (airborne) | Hold **LT** | Hold **Shift** or **T** | Hold **FOCUS** |
| Wheel brakes (on ground) | Hold **LT** | Hold **Shift** | Hold **Brake** |
| Pause & AI difficulty selector | **Menu / View / B** | **Esc / P** | Tap Pause button |

## Measured Headless Encounter Results

Run via `npx vitest run src/flight/encounter.test.ts` (90 s fixed-step headless encounters at 60 Hz against a gently banking Camel target flying a broad figure loop, `pilotSeed=91`, `combatSeed=1918`, real C08 projectile collision detection, flat terrain):

| Difficulty | Duration | Enemy Shots | Enemy Hits | Enemy Hit % | Player Shots | Player Hits | Min Sep. | Terrain Hits | Attack Time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Recruit** | 90 s | 0 | 0 | 0.00% | 0 | 0 | 122.1 m | 0 / 0 | 0.00 s |
| **Regular** | 90 s | 234 | 94 | 40.17% | 0 | 0 | 116.7 m | 0 / 0 | 35.48 s |
| **Veteran** | 90 s | 300 | 186 | 62.00% | 0 | 0 | 113.8 m | 0 / 0 | 34.27 s |

### AI Observation for Future Codex Task

Per A08 scope rules, `src/ai/` was **not** modified or artificially improved. These measurements expose two clear balance tuning items for a follow-up Codex AI pass:
1. **Recruit** (`reaction: 0.65`, `aimError: 0.055`, `aggression: 0.48`, `range: 320`) spent `0.00 s` in `attack` and fired `0` rounds during the 90 s encounter because its delayed lead/pursuit never remained tightly inside `attackCos: 0.92` and `cone: 0.045` within `320 m`.
2. **Regular** (`40.17%`) and **Veteran** (`62.00%`) achieve very high accuracy against a gently weaving target; loosening dispersion or burst alignment for casual play may be worth validating once A09 damage is live.

## A08 Visual Verification (`docs/screenshots/a08/`)

- `01-initial-encounter.png` — Opening spawn ~444 m ahead with Fokker marker and lead indicator.
- `02-fokker-ahead.png` — Fokker Dr.I `425/17` clearly visible ahead with uncluttered diamond marker and distance.
- `03-fokker-banking.png` — Triplane banking across the front with lead pip.
- `04-enemy-tracers.png` — Enemy LMG 08/15 tracers fired toward the Camel.
- `05-player-landing-hits.png` — Player landing hits with amber confirmation ticks and scaled aircraft hit sparks.
- `06-incoming-hit-feedback.png` — Incoming damage indicator state after enemy fire from astern.
- `07-offscreen-indicator.png` — Off-screen directional chevron clamped inside safe margins.
- `08-enemy-focus-camera.png` — Enemy focus camera smoothly tracking the Fokker Dr.I off-axis.
- `09-phone-landscape.png` — `844×390` landscape phone layout.
- `10-television-layout.png` — `1920×1080` TV layout with safe margins.

## Known Limitations & Open Risks

- Automated verification ran in headless Chromium (`SwiftShader`); physical-device frame pacing, audio feel, and controller/touch ergonomics on the [required devices](TESTING.md#physical-device-matrix) still require hardware testing.
- Aircraft destruction, permanent component damage, pilot injury, campaign consequences, and results screens are intentionally deferred to Task A09.
- Procedural Web Audio rotary engine and Spandau gunfire remain swappable placeholders behind `src/audio/gun-sfx.ts`.
