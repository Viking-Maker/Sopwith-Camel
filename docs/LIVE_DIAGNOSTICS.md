# C03 live diagnostics handoff

C04 can import `startDiagnostics` from `src/diagnostics/live` and call it once when entering the screen. Pass a callback that consumes the existing [C02 snapshot](DIAGNOSTICS.md). It runs every animation frame. Sample input each frame and throttle expensive DOM updates separately. A01 can keep using fixtures until integration.

- Show the optional session canvas in a 16:9 slot. Keep other controls usable if the canvas or context is unavailable.
- Call `session.startBenchmark()` to start or restart. Backgrounding or losing WebGL interrupts an active run. After restoration, start again explicitly.
- Call `session.testAudio()` directly from a user gesture. It plays a short low-volume tone. Offer a tap or click when gamepad input alone cannot unlock audio. Keep reading snapshots while browser activation is pending. Running does not prove sound reached a speaker.
- Read `session.xboxLike` as an Xbox/XInput hint only. Browsers may hide controllers until a button is pressed. An Xbox ID takes priority over standard mapping, then the first connected pad. Only standard mapping gives LT and RT at buttons 6 and 7. Treat disconnected, blocked and unavailable input as neutral.
- Use `session.exportReport()` for a local JSON string to save or copy. It summarizes the latest reading, omitting raw IDs, input values, browser strings, URLs and error text. Resolution estimates viewport pixels from CSS dimensions and pixel ratio. The benchmark records actual drawing buffer dimensions separately.
- Call `session.dispose()` when leaving, then remove any mounted canvas.

The benchmark rotates 64 instanced cubes at 640×360. It skips 20 warm-up frames and samples 120 animation intervals. FPS uses total elapsed time. The 95th percentile uses nearest rank and stalls count intervals of at least 50 ms. These are Phase 0 measurement choices. They measure browser frame cadence including page work, not GPU time or flight performance.

After the production build, run `npm run test:e2e` with the browser setup in [testing](TESTING.md). Playwright bundles the adapter separately in memory. For manual testing on a secure origin with the Vite development server, run this in the browser console:

```js
const { startDiagnostics } = await import('/src/diagnostics/live/index.ts')
const session = startDiagnostics(snapshot => { window.latest = snapshot })
if (session.canvas) document.body.append(session.canvas)
document.addEventListener('click', () => session.testAudio(), { once: true })
session.startBenchmark()
```

Click once, exercise the controller and inspect `window.latest` and `session.exportReport()`. Finish with `session.dispose()`.
