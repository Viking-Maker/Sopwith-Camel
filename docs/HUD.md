# Flight HUD · Astra13

Open **Settings → Flight HUD** from the airfield, or pause a sortie and scroll to **Flight HUD**. Select a preset to replace all five options. Adjust individual rows in any order. When the combination matches a preset its button lights up again. Choose Standard to restore just the HUD. Settings → Reset Defaults resets all menu preferences.

Use Xbox D-pad up/down and A, keyboard Tab/Shift+Tab and Enter, or tap a button. Resume with B, P or Resume flight. No restart is needed.

| Display | [Arcade](screenshots/astra13/Arcade.png) | [Standard](screenshots/astra13/Standard.png) · default | [Immersive](screenshots/astra13/Immersive.png) |
| --- | --- | --- | --- |
| Targeting assistance · projected chase sight | On | On | Off |
| Predictive lead pip | On | On | Off |
| Enemy identification | Full | Fade | Off |
| Off-screen arrow and incoming fire direction | On | On | Off |
| Flight instruments and status panels | On | On | Off |

The screenshots show the same close First Contact pass. Full identification keeps the Dr.I label and range at close quarters. Fade starts at 350 m and hides the label at 125 m. The red arrow independently tracks off-screen contacts at any range. Lead retains the existing visibility and range limits. All assistance is visual. The physical cockpit sight and gauges, manual focus, flight controls, warnings, hit vignette and mission results remain available.

## Brass Aviator Gauges layout

The flight HUD uses a period WWI brushed-brass aviator layout designed to keep the sky and Sopwith Camel unobstructed on Android phone, iPad, Xbox, and desktop viewports:

- **Bottom-center winged brass compass bezel** — moves the heading tape (`#compass`), gold base/waypoint bearing pip (`#basePip`), left mission/mode wing (`#sector` / `#modeSubtitle`, showing compact campaign timers such as `Defend 0:47`), and right contact/target wing (`#encounterHud` or `#practiceHud`) to the bottom-center footer between the Camel silhouette and gun status badge, keeping the entire upper sky unobstructed for spotting enemies.
- **Top-right vertical medallion stack** — stacks **Pause** (`#pause`) above **Flight Tools** (`#toolsBtn`) along the right edge. Tapping **Flight Tools** opens its popover to the left (clear of right-thumb controls) with **View** (`#cameraBtn`, toggling Chase/Cockpit alongside Xbox `Y` / keyboard `V`), Landing Aid, Leveling, Fullscreen, and aircraft serial/fuel/ammo readouts.
- **Left-edge curved brass throttle arc** — replaces stacked `+ Throttle` / `− Throttle` buttons with a curved SVG brass lever (`#throttleControl`) supporting smooth touch/pointer dragging and keyboard/range input alongside Xbox `RB`/`LB` and `E`/`Q`.
- **Bottom-left aviator micro-dials & silhouette** — paired antique-brass **Airspeed** (`#airspeedDial`) and **Altimeter** (`#altimeterDial`) analog needles with crisp digital center readouts, an outer curved brass **Fuel/Ammo** supply arc on the altimeter, and a borderless translucent **Camel damage silhouette** (`#damagePlate`).
- **Bottom-right combat triad & integrated gun-heat ring** — on touch devices, anchors crimson **`FIRE`** (wrapped with a 360° gun-heat progress ring), brass **`FOCUS`**, winged **`ORDERS`**, and compact **`Target`** in the lower-right corner, auto-hiding `#touch` when active gamepad input is detected. **`Brake`** appears only when grounded or on low landing approach (`<= 45 m`), and the `.workshop` airfield service panel appears only when grounded or servicing.

Chromium verification captures: [Android phone landscape](screenshots/brass-hud/brass-phone-landscape.png), [Android phone tools popover](screenshots/brass-hud/brass-phone-tools.png), [iPad landscape](screenshots/brass-hud/brass-ipad-landscape.png), and [1280×720 TV/desktop](screenshots/brass-hud/brass-tv-1280x720.png).

## Device preferences

The five fields in [HudOptions](../src/settings/hud.ts) extend the existing device preferences record in place. Missing or invalid fields fall back individually to Standard on load. Only the effective choices are saved. Both menus use the same controls and store API. Blocked writes leave changes active in memory for the current page. See [device settings](SETTINGS.md) for camera and difficulty migration. Campaign data stays separate.

Run the production [browser checks](TESTING.md) with `npm run test:e2e -- hud.spec.ts` to capture comparison images under `test-results/hud/`. Check TV readability, touch margins and controller recovery on the physical device matrix separately.
