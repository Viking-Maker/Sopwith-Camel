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
| Damage panel · permanent silhouette and pilot bar | On | Off | Off |

The screenshots show the same close First Contact pass. Full identification keeps the Dr.I label and range at close quarters. Fade starts at 350 m and hides the label at 125 m. The red arrow independently tracks off-screen contacts at any range. Lead retains the existing visibility and range limits. All assistance is visual. The physical cockpit sight and gauges, manual focus, flight controls, hit vignette and mission results remain available.

## Damage panel retirement (D06)

**Standard** (default) and **Immersive** no longer show the permanent bottom-left silhouette, pilot bar or status label. **Arcade** keeps it as an optional **Damage panel** row; toggle the row in Settings or Pause (or choose Arcade) to restore it, stored in the shared device preferences. The row is a sixth HUD option, so custom combinations show **Flight HUD · Custom**.

- **On-demand condition summary:** Pause includes a focusable **Aircraft condition** section listing all eight sections (Structure, Engine, Left wing, Right wing, Tail, Fuel, Guns, Pilot) with percentages and bands, overall status, and a separate **Gun heat** row (`Ready` / `Warm` / `Hot` / `Overheat` / `Cooling`). Reachable by controller D-pad, keyboard and touch, including in cockpit view where the pilot model and tail are hidden.
- **Concise safety warnings:** A compact top-left annunciator stack (`#safetyWarnings`) appears only when needed: `Fire`, `Engine failed`, `Pilot incapacitated` / `Pilot critical` / `Pilot wounded`, `Fuel leak`, and `Guns disabled`. It replaces the removed `#warnings` banner without making a permanent panel and without moving the HUD layout. Fire suppresses a duplicate leak warning; the Arcade panel suppresses matching `On fire` / `Engine out` text.
- **Overheating versus damage:** Firing heat remains on the existing gun badge, FIRE ring and reticle (`Overheat` / `Cooling` / `Hot`), and appears separately as **Gun heat** in Pause. `Guns disabled` is reserved for zero gun condition.
- **Preserved cues:** Compass, orders, direction arrows, reticle/physical sight, landing aids, service controls and D05 injury effects are unchanged. In cockpit view, pilot warnings and the Pause summary carry the hidden pilot and tail state.
- Details, mapping rules and verification: [Damage HUD](DAMAGE_HUD.md) and `docs/screenshots/d06/` (18-frame preset × camera × viewport matrix plus before/after and service evidence). Physical Xbox/Android/iPad verification remains pending.

## Brass Aviator Gauges layout

The flight HUD uses a period WWI brushed-brass aviator layout designed to keep the sky and Sopwith Camel unobstructed on Android phone, iPad, Xbox, and desktop viewports:

- **Bottom-center winged brass compass bezel** — moves the heading tape (`#compass`), gold base/waypoint bearing pip (`#basePip`), left mission/mode wing (`#sector` / `#modeSubtitle`, showing compact campaign timers such as `Defend 0:47`), and right contact/target wing (`#encounterHud` or `#practiceHud`) to the bottom-center footer between the Camel silhouette and gun status badge, keeping the entire upper sky unobstructed for spotting enemies.
- **Top-right vertical medallion stack** — stacks **Pause** (`#pause`) above **Flight Tools** (`#toolsBtn`) along the right edge. Tapping **Flight Tools** opens its popover to the left (clear of right-thumb controls) with **View** (`#cameraBtn`, toggling Chase/Cockpit alongside Xbox `Y` / keyboard `V`), Landing Aid, Leveling, Fullscreen, and aircraft serial/fuel/ammo readouts.
- **Left-edge curved brass throttle arc** — replaces stacked `+ Throttle` / `− Throttle` buttons with a curved SVG brass lever (`#throttleControl`) supporting smooth touch/pointer dragging and keyboard/range input alongside Xbox `RB`/`LB` and `E`/`Q`.
- **Bottom-left aviator micro-dials & optional Arcade silhouette** — paired antique-brass **Airspeed** (`#airspeedDial`) and **Altimeter** (`#altimeterDial`) analog needles with crisp digital center readouts and an outer curved brass **Fuel/Ammo** supply arc on the altimeter. Since D06 the borderless translucent **Camel damage silhouette** (`#damagePlate`) is opt-in only in **Arcade**; Standard and Immersive leave this corner clean and report condition through Pause and concise warnings.
- **Bottom-right combat triad & integrated gun-heat ring** — on touch devices, anchors crimson **`FIRE`** (wrapped with a 360° gun-heat progress ring), brass **`FOCUS`**, winged **`ORDERS`**, and compact **`Target`** in the lower-right corner, auto-hiding `#touch` when active gamepad input is detected. **`Brake`** appears only when grounded or on low landing approach (`<= 45 m`), and the `.workshop` airfield service panel appears only when grounded or servicing.

Chromium verification captures: [Android phone landscape](screenshots/brass-hud/brass-phone-landscape.png), [Android phone tools popover](screenshots/brass-hud/brass-phone-tools.png), [iPad landscape](screenshots/brass-hud/brass-ipad-landscape.png), and [1280×720 TV/desktop](screenshots/brass-hud/brass-tv-1280x720.png).

## Device preferences

The six fields in [HudOptions](../src/settings/hud.ts) extend the existing device preferences record in place. Missing or invalid fields fall back individually to Standard on load. Only the effective choices are saved. Both menus use the same controls and store API. Blocked writes leave changes active in memory for the current page. See [device settings](SETTINGS.md) for camera and difficulty migration. Campaign data stays separate.

Run the production [browser checks](TESTING.md) with `npm run test:e2e -- hud.spec.ts` to capture comparison images under `test-results/hud/`, and `npm run test:e2e -- damage-hud-d06.spec.ts` to regenerate `docs/screenshots/d06/`. Check TV readability, touch margins and controller recovery on the physical device matrix separately.
