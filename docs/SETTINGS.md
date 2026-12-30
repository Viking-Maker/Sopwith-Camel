# Astra14 · Device settings and controller continuity

Open **Settings** on the airfield or pause with Menu, View, B, P or the pause button. Changes take effect immediately. Use D-pad up/down and A on either screen. In pause, use left/right for sliders and lists, then B to resume. Keyboard and touch remain available. **Reset Defaults** on either screen resets all device preferences, including HUD overrides, without restarting the sortie or repairing the aircraft.

| Setting | Default and scope |
| --- | --- |
| [Flight HUD](HUD.md) | Standard. The six individual choices determine the displayed preset. **Damage panel** is on only in Arcade, so Standard/Immersive retire the permanent silhouette and pilot bar; Pause always keeps the detailed condition summary and concise safety warnings remain available. |
| Camera | Chase, normal distance. A camera URL parameter applies to the opened view. Y, V, touch and menu selections save the preferred view. |
| Graphics | Auto preserves High scenery on the airfield and Medium in flight. Explicit Low, Medium and High apply across screens. Hangar aircraft use low detail on Low and high detail otherwise. |
| Music and effects | Independent 35% levels. Ready means music is allowed and waiting for activation. Use the music button to opt in. The existing quieter flight music mix remains. M or the pause music control toggles playback. A browser can require a fresh tap or key press after navigation. |
| AI pilots | Quick Dogfight starts on Regular, First Contact on Recruit. Each remembers its own selection. Explicit difficulty links select the corresponding pilot. |
| Controls | 14% dead zone, 100% sensitivity, stick navigation on, leveling on, landing aid off. Disabling stick navigation leaves steering and D-pad navigation available. |
| Injury effects | Full keeps the four pilot injury poses with subtle shoulder/scarf marks. Reduced keeps the poses and hides marks. Off keeps the pilot upright and mark-free. Stored locally, default Full, resets to Full. |
| Other | FPS off. Reduced menu animation initially follows the device motion preference. |

## Storage and recovery

The shared [preferences store](../src/settings/preferences.ts) validates individual fields in `sopwith-camel.preferences.v1`. Older records can supply the camera and dogfight pilot through the standalone v1 keys. Successful updates also mirror those two keys for compatibility. Open pages refresh on browser history restoration, visibility return and storage notifications from another tab. A write first reads the latest record to preserve unrelated changes.

Preferences belong to the current browser profile and origin. Private sessions and cleared site data can remove them. If storage access fails, changes remain available in memory for this page. Malformed JSON falls back to defaults and valid legacy choices. The next successful save repairs the record. No campaign data, combat state, held buttons or controller identifiers belong in the preference record. Practice and encounter selection are sortie actions.

## Xbox Edge

Home and flight are separate documents. A navigation creates a new focus target, controller poller and browser audio context. Briefing, pause, combat report and replay are transitions inside flight. The game tracks controller use in tab session storage and requests gamepad input on hosts that expose the optional input emulation property. Browser focus, reserved buttons and the browser's controls mode remain under browser control.

If Edge returns to browser controls, focus the game and choose **Use game controls** in Edge where available. Release the sticks and buttons, then press a button and release it to expose the pad. Use B to pause if Menu or View is reserved. A disconnected or backgrounded flight waits for deliberate resume. A controller arriving with held controls must return to neutral before it can navigate, fire or boost.

## Verification

Run `npm run build` and `npm run test:e2e -- continuity.spec.ts` with Chromium configured as in [Testing](TESTING.md). The simulated controller and touch checks walk home → briefing → flight → pause → report → replay → home. The test uses the existing damage fixture to reach the report. It also covers held A and RT, disconnect, reconnect, backgrounding, blocked storage and an audio activation retry.

On Xbox Series X Edge, repeat the loop with one physical pad. Record whether Edge keeps game controls across both document changes, which buttons it reserves and whether the recovery cue appears. On Android Chrome and iPad mini 4 Safari 15, repeat with touch, lock and unlock the device, then close and reopen the browser. Check settings, audio unlock, pause and the absence of unintended actions. Physical device results are pending.
