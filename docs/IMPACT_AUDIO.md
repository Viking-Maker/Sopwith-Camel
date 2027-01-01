# AG20 · Realistic impact sounds and audio refinement

Status: **In review** · Branch: `antigravity/ag20-impact-audio` · Base: `0c5bbb1` (latest `develop` with DS27 #109; `docs/tasks/AG20.md` scope added in `2b2ec99`)

## What changed

- **Material-specific impact synthesis** ([`src/audio/gun-sfx.ts`](../src/audio/gun-sfx.ts)):
  - Added `classifyImpactMaterial(component)` mapping real `DamageComponent` values from simulation hit events to four physical WWI acoustic profiles:
    - **`canvas`** (`leftWing`, `rightWing`, `tail`): doped-linen puncture/tear (bandpass noise `1750–1950 Hz → 680–860 Hz`, Q `1.85`) plus a brief taut drum-skin thump (`148–168 Hz → 58 Hz`).
    - **`wood`** (`structure`, `pilot`): hollow spruce splinter/knock (resonant bandpass noise `880–1020 Hz → 420–540 Hz`, Q `2.6`) plus a woody body thud (`185–230 Hz → 68–105 Hz`).
    - **`metal`** (`engine`, `guns`, `fuel`): rotary cowling / steel breech strike (high bandpass noise `3100–3500 Hz → 1800 Hz`, Q `2.8`) plus two short inharmonic partials (`1290 Hz`, `2140 Hz`) and low cowling punch on player hits.
    - **`neutral`** (fallback for unknown or missing components): restrained damped thud and soft filtered noise burst.
  - Replaced the arcade sine-wave balloon hit confirmation tick (`680 Hz → 320 Hz`) in `playTargetHit()` with a doped-canvas puncture/burst.
- **Player vs distant enemy separation and attenuation**:
  - Player/observed impacts (`onPlayer: true`) bypass distance attenuation, remain centered (`pan = 0`), and carry heavier low-end airframe resonance.
  - Distant hits (`onPlayer: false`) apply smooth inverse falloff (`pow(1 - d / 420, 1.65)`), atmospheric low-pass darkening (`4800 Hz` down to `950 Hz`), stereo panning from camera perspective, and a hard cutoff at `420 m` (zero audio node allocation beyond cutoff).
  - Cockpit vs chase perspective (`setCameraMode()`): inside the cockpit, own-airframe hits gain slightly firmer body presence (`×1.12`) while distant exterior impacts sit quieter (`×0.85`) and darker (`3800 Hz` base low-pass).
- **Anti-repetition, clipping protection, and voice budgeting**:
  - Added deterministic per-hit variation (`±8%` pitch/filter, `±12%` gain, varied noise buffer offset, `±10%` decay) seeded by projectile/hit position.
  - Bounded `hitKey` deduplication window (64 recent keys, cleared on `resetEngines()` / `dispose()`) plus `24 ms` per-target burst spacing so a single hit never plays twice. Checked **after** `audio.state === 'running'` so suspended hits do not pollute the dedupe window.
  - Added a soft `DynamicsCompressorNode` limiter (`threshold -6 dB`, `knee 10`, `ratio 6`, `attack 3 ms`, `release 90 ms`) on `sfxBus` before `masterGain` to prevent digital clipping during sustained bursts and 2v2 crossfire.
  - Capped concurrent one-shot voices at `MAX_CONCURRENT_VOICES = 16`, dropping excess low-priority distant sounds while protecting player shots and player impacts. Exposed `getStats()` / `resetStats()` and surfaced read-only `audio` stats in flight telemetry.
- **Flight integration** ([`src/flight/entry.ts`](../src/flight/entry.ts)):
  - Solo `encounter` (First Contact / Quick Dogfight 1v1): removed the duplicate `playIncomingHit()` call on `eEvents.impacts`, skipped `playTargetHit()` for enemy aircraft hits so they play **once** via `eEvents.damageApplied` with the actual struck component material, distance, and pan.
  - Practice balloons: routed through `playTargetHit()` with distance, pan, and `balloon:<projectileId>:<targetId>` dedupe key.
  - Team / 2v2 (`consumeTeam`): routed every hit in `tick.hits` through `playImpact()` with `hit.applied.component`, `hit.applied.worldHit` spatialization, and `<projectileId>:<targetId>` dedupe key. Distant aircraft losses now play distance-attenuated `playStructuralFailure()`.
  - Synced `gunAudio.setCameraMode(next)` whenever toggling chase/cockpit view.
- **Preserved behavior**: weapons, ballistics, scoring, damage tuning, approved Xbox gun/music mix, existing music tracks, and all existing settings/lifecycle hooks (mute, volume sliders, pause/suspend, resume, restart, audio unlock, dispose) remain unchanged.

## Asset provenance

| Effect | Source | License / Terms | Generation date | Runtime AI |
| --- | --- | --- | --- | --- |
| Gunfire, canvas puncture, wood strike, engine-metal strike, neutral fallback, balloon burst, near-miss, engine sputter, fire crackle, structural failure, ground impact, overheat hiss | 100% original procedural Web Audio synthesis in `src/audio/gun-sfx.ts` (one deterministic seeded 0.6 s white-noise buffer + biquad filters/oscillators) | Repository-owned original code | 2026-12-31 | None |

Existing music (`Wings Over France.mp3`) is untouched.

## Repeatable comparisons

Verified deterministically in [`src/audio/gun-sfx.test.ts`](../src/audio/gun-sfx.test.ts) using the recorded Web Audio graph:

| Scenario | Comparison verified |
| --- | --- |
| **Material separation** | Bandpass center frequency: `wood` (`880–1020 Hz`) < `canvas` (`1750–1950 Hz`) < `metal` (`3100–3500 Hz` + inharmonic partials). Zero `sine` oscillators across all materials and balloon hits. |
| **Near vs far targets** | Player shot peak (`0.42`) > near enemy hit at 60 m > far enemy hit at 280 m > 0 at `≥ 420 m`. Distant low-pass darkens and stereo pan tracks camera azimuth. |
| **Cockpit vs chase** | Cockpit increases own-airframe impact presence (`×1.12`) and softens/darkens distant exterior hits (`×0.85`). |
| **Deduplication** | Duplicate `hitKey` and same-target hits inside `24 ms` are suppressed (`dedupedHits = 2`, `playerImpacts = 1`). |
| **Sustained fire & 2v2 peak voices** | Dense 24-shot + 24-impact 2v2 burst hits the `16`-voice ceiling (`droppedVoices > 0`) while player shot and player impact still play immediately (`totalVoicesPlayed` increments by 2). Dynamics limiter remains active (`hasLimiter: true`). |
| **Lifecycle** | Mute, volume 0, suspend/resume, `resetEngines()` on restart, camera toggle, and `dispose()` all pass without leaking hit dedupe keys or throwing. |

## Verification & remaining device checks

- Automated checks run on latest `develop` (`0c5bbb1`): `npm run typecheck`, `npm run lint`, `npm run test` (**62 files passed, 6 skipped; 508 tests passed, 7 skipped**), `npm run build`, and Chromium Playwright `gunnery`, `first-contact`, `aircraft-damage` and `patrol` (**8/8 passed**).
- **Not yet verified on physical hardware** (per [`docs/TESTING.md#physical-device-matrix`](TESTING.md#physical-device-matrix)):
  - **Xbox Series X / Edge**: confirm gun/music mix, limiter behavior during 2v2 dogfight, and pause/resume recovery after screen transitions.
  - **Android phone / Chrome**: confirm audio unlock on first tap/fire, volume balance on phone speaker/Bluetooth, and background/resume recovery.
  - **iPad mini 4 / Safari 15**: confirm Web Audio unlock, `DynamicsCompressorNode` stability, and no crackling during sustained bursts in cockpit view.
