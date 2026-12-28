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

## Device preferences

The five fields in [HudOptions](../src/settings/hud.ts) extend the existing device preferences record in place. Missing or invalid fields fall back individually to Standard on load. Only the effective choices are saved. Both menus use the same controls and store API. Blocked writes leave changes active in memory for the current page. See [device settings](SETTINGS.md) for camera and difficulty migration. Campaign data stays separate.

Run the production [browser checks](TESTING.md) with `npm run test:e2e -- hud.spec.ts` to capture comparison images under `test-results/hud/`. Check TV readability, touch margins and controller recovery on the physical device matrix separately.
