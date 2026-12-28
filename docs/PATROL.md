# A14 · Astra15 · Quick Dogfight patrols

Open **Quick Dogfight** at `/flight/?mode=dogfight`. Choose **2v2 · Patrol**, set the pilot difficulty and launch. The first assignment is still the [1v1 duel](QUICK_DOGFIGHT.md). Difficulty comes from [device preferences](SETTINGS.md) and applies to all three AI pilots for the sortie. Switch assignments from the report with **Change Difficulty**.

## Lead a patrol

You fly Camel 1. No. 2 starts off your left wing in a V and is free to engage. The two Dr.Is wear different liveries. The numbered Dr.I is your selected enemy. The roundel and **No. 2** identify your wingman. Friendly rounds can bring either Camel down.

- Tap **X** on Xbox or keyboard, or tap **Target** on the touch screen. The next visible enemy becomes the focus and lead reference. Hold LT, Shift, T or **Focus** to follow it. Losing sight or destroying the target lets C11 select another visible opponent.
- Hold **X** for 380 ms or tap **Orders**. The game pauses while you choose a signal. Use the D-pad or arrows and A or Enter, or tap a choice. B or Escape cancels. Y, V and the camera button still switch cockpit and chase in flight.
- **Attack my target** captures the current enemy. Send a new order to redirect No. 2. **Cover me** and **Protect leader** defend you within 500 m. **Help me** extends that radius to 900 m. **Engage freely** shares targets automatically. **Form up**, **Disengage** and **Return to base** stop attacks. Return steers toward Vert Galant without landing.
- Choose V, either echelon, line abreast or trail to recall No. 2 to a 60 m station. With one wingman, V and left echelon occupy the same slot. The wing rock acknowledges the signal. Damage and avoidance may override the order. The [C10 guide](FORMATION_AI.md) covers pilot behavior.
- The [HUD settings](HUD.md) control identification, off-screen cues, lead and instruments. No. 2 keeps a close-range friendly label when identification is enabled. The brief wing-rock message remains available in Immersive.

If No. 2 falls first, you can still switch targets. If you go down first, follow No. 2 in chase view, restart or return home. Spectating leaves control with the AI and preserves your camera preference. The mission waits for the last rounds in flight. The RFC wins if only its side survives. Losing both sides produces a draw. The four report cards distinguish enemy kills from friendly losses.

[Briefing](screenshots/a14/briefing.jpg) · [Patrol](screenshots/a14/patrol.jpg) · [Signals](screenshots/a14/orders.jpg) · [Wingman](screenshots/a14/wingman.jpg) · [Cockpit](screenshots/a14/cockpit.jpg) · [Spectator](screenshots/a14/spectator.jpg) · [Report](screenshots/a14/report.jpg)

## Runtime and verification

[TeamFlight](../src/flight/team-flight.ts) advances one [CombatSession](COMBAT_SESSION.md) at 60 Hz, consumes events inside the fixed loop and reads the four poses after catch-up. The solo adapters do not step. The flight screen shares the throttle and boost controls, camera, preferences and HUD. The manual aircraft uses the existing sector turn. A ground strike is a loss in this airborne encounter.

The two extra low-detail aircraft and their pooled effects are allocated on patrol launch and released on return to briefing. Engine voices share a single audio context and use camera-relative stereo pan and distance attenuation. Each replay resets C11, event pools, sound sources, signals and controls. Results come directly from the frozen team ledger.

Run the [standard checks](TESTING.md). The Playwright patrol script covers touch, keyboard and a simulated standard controller. The seeded test pulls up for 340 ticks on Regular, follows the surviving wingman, checks defeat and compares the replay opening. To repeat the measurements after building, run

```sh
C11_BENCH=1 npx vitest run src/simulation/combat*.test.ts --silent=false
A14_BENCH=1 CHROMIUM_PATH=/usr/bin/chromium npx playwright test e2e/patrol.spec.ts -g 'profile patrol' --workers=1
```

### Cloud measurements

Node 24.22.3 on two vCPUs averaged **0.056 ms/tick** and **0.038 ms/tick** on restart for the C11 seed 91 script. Each run produced 346 rounds, 15 hits and one loss over 7,200 ticks.

Chromium with SwiftShader used a 1024 × 768 viewport and 960 × 720 drawing buffer. Each pass used 50 frames of eight fixed ticks with periodic firing. The first ten frames warmed the scene. The following 40 animation frame intervals include software rendering, simulation and test instrumentation.

| Run | Median | p95 | Maximum | Peak draws | Peak triangles | Geometries | Textures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Crossing | 433 ms | 500 ms | 517 ms | 169 | 130,626 | 166 | 46 |
| Restart | 450 ms | 583 ms | 650 ms | 169 | 130,626 | 166 | 46 |

These software frame times are well outside the [target budgets](PERFORMANCE.md). GPU-backed performance remains unknown. The separate spectator run exposed more of the world and reached 215 geometries and 62 textures. Those counts held on replay. Three.js reports object counts here. No GPU memory byte measurement was available.

Keep the 2v2 limit. Repeat the pass on Xbox Series X Edge, Android Chrome and iPad mini 4 Safari 15. Check simultaneous steering and firing, controller recovery, menu scrolling, stereo separation, smoke in a crossing turn, pauses and multiple replays. Hardware results remain pending.
