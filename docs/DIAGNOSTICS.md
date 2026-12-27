# Phase 0 diagnostics contract

A01 can render any `DiagnosticsSnapshot` from `src/diagnostics/snapshot.ts` using plain HTML. Use `statusText(reading)` for a readable label and render errors as text. No canvas or browser APIs are needed to consume a snapshot.

For development, import `diagnosticsFixtures` from `src/diagnostics/fixtures.ts`. Pass a fixture to the same view that will receive live data. Keep fixtures out of production polling.

| Fixture | Expected display |
| --- | --- |
| connected | Standard controller with A held and RT at 75%, measured FPS |
| disconnected | Landscape phone, no controller values, audio awaiting activation |
| missingWebGL | Input still visible, WebGL 2 and benchmark unavailable |
| unsupported | Separate explanations for all unavailable features |
| error | Lost context, interrupted benchmark and recovery message |

C03 should publish fresh snapshots with the boot screen's build ID. Copy axes in Gamepad API order (−1 to 1) and button values (0 to 1). Only use standard labels for standard mappings. Replace the controller reading on disconnect. Use CSS pixels for viewport dimensions and the device pixel ratio for scaling.

Use pending before measurement. Only measured timing includes FPS, sample count, median and 95th percentile in milliseconds and stall count. Unsupported means a capability is absent. Error means an operation failed. Keep reasons and error messages short and safe to share. Omit raw hardware identifiers, stacks and URLs.

Run `npx vitest run src/diagnostics` for hardware-independent checks.

## Routes

Open `/diagnostics/` for live readings. The dashboard refreshes changed snapshots at most ten times per second. Navigation uses every poll. The report dialog freezes the displayed reading until closed. **Export report** downloads the sanitized live JSON. The report dialog also offers text copying and a screenshot fallback.

For development use `/diagnostics/?fixture=connected`, replacing the value with any exact fixture name in the table. Only recognized names activate simulation. Use `&report=1` or `&safeframe=1` to open the report or show overscan guides. Remove the fixture parameter to resume live readings.
