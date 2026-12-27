# Verification plan

## Automated checks

Use Node from `.nvmrc` and run these commands in the repository root. Before the first browser run use `npx playwright install --with-deps chromium` after `npm ci`. With compatible system Chromium, use `CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` instead. Rebuild after changes because Playwright serves `dist` on port 4173.

C04 exercises the production routes, controller navigation and reconnect, fullscreen, audio, benchmark, JSON download, restart, missing APIs and fixture selection. Chromium uses simulated gamepads and software graphics for live tests. These checks do not establish physical device support.

| Command | Expected result |
| --- | --- |
| npm ci | Install from committed lockfile |
| npm run typecheck | Validate TypeScript contracts |
| npm run lint | Check source conventions |
| npm run test | Run Vitest logic and fixture tests |
| npm run build | Produce dist with complete asset paths |
| npm run test:e2e | Run Playwright against built output after installing browser dependencies |
| npm run dev | Optional interactive cloud preview |

Exercise startup, menu focus, fixture input, error states and missing assets. Add deterministic flight, collision, AI detection, damage, campaign and save tests alongside features.

## Physical device matrix

These three device and browser combinations define the required hardware checks for development and release. Use Xbox Series X for TV layout and viewing-distance checks.

| Device | Browser | Initial focus | Result |
| --- | --- | --- | --- |
| Xbox Series X | Edge | Game controls, reserved buttons, viewport | Owner confirmed First Contact and controls. Recheck browser input mode after page changes |
| Android phone | Chrome | Bluetooth input, orientation, resume | Owner reported smooth flight. Recheck Bluetooth and resume |
| iPad mini 4 | Safari 15 | Audio unlock, controller recovery, safe margins | Owner confirmed startup on iPadOS 15.8.8 after #19 and enjoyed A09 balance |

These are owner observations on earlier builds. Record build-specific results again during beta. Diagnostic FPS alone does not measure busy gameplay.

## First preview run

1. Open the HTTPS diagnostics route. Record device model, OS, browser version, build ID and display size. Activate with the controller. Record any interaction the browser requires first.
2. Exercise every axis, trigger, click, D-pad and button. Look for drift, held repeats, reserved actions and missing inputs. Disconnect and reconnect. Confirm safe pause.
3. Test audio after activation, fullscreen availability, viewport changes, backgrounding and resume. Capture unsupported states explicitly.
4. Start the WebGL 2 benchmark. Record [performance measurements](PERFORMANCE.md) and capture the report screen. If graphics fail, retain readable HTML diagnostics.
5. File the exact steps, expected and observed behavior, severity and screenshot or sanitized report. Retest on the same device after fixes.

## Regression scenarios

- Once the action map is settled, holding a weapon or order control must not trigger its tap action. Disconnecting clears inputs.
- Replaying a fixed flight trace at different frame rates produces equivalent positions within documented tolerance.
- A low pass, moving touchdown or enemy field never services the player. A stopped friendly landing does. Two pilots cannot take the same aircraft.
- Skipped travel stops at threats. Clouds conceal targets equally across presets. A critical sortie affects control more than a patrol.
- Applying a mission outcome twice changes the campaign once. Pilot replacement preserves the front and resets personal awards.
- Offline edits on two devices preserve both revisions. A corrupt import leaves the active slot intact. A reused pairing code fails.
