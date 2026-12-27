# A02 — Diagnostics Dashboard Optimization Review

**Branch:** `antigravity/diagnostics-optimization`  
**Starting commit (`origin/develop`):** `efcbeb4951eead7d5639866173e298ff1cce4412` (PR #4 merge)  
**Target branch:** `develop`  
**Owner:** Antigravity (parallel with Codex C04)

## Summary of changes

Preserves the WWI vintage aviation instrument aesthetic and full public dashboard API (`element`, `update()`, `setReportOpen()`, `setSafeFrame()`, `dispatchNav()`, `destroy()`) while eliminating per-frame DOM reconstruction so continuous live telemetry runs smoothly on lower-powered devices (including Fire TV):

1. **Retained, dirty-checked dashboard views (`src/ui/diagnostics/dashboard.ts`)**
   - Header badges, build plates, fixture tabs, utility buttons, footer legend, error banner, controller panel, timing panel, 4 capability cards, and build card are created once and updated in place.
   - O(1) early return when `snapshot === currentSnapshot` and metadata fields match.
   - Text mutations reuse retained `Text` child nodes via `nodeValue` (`setTextIfChanged`) rather than replacing child nodes via `textContent`.
   - Zero-allocation loops update active input chips, axis meters, and button matrix cells in place.
   - `alertSlot.hidden` writes are guarded to prevent redundant attribute mutations; when empty, the error banner stays hidden so there is no blank flex gap.
   - Connected and offline controller views are retained and toggled via `hidden` so reconnects restore the SVG and matrices without re-creating DOM nodes.
   - Event listeners are bound once at creation and never recreated during `update()`.
   - Controller focus, selected fixture state, and safe-frame settings persist across continuous updates.

2. **Retained SVG views (`src/ui/diagnostics/controller-svg.ts`)**
   - Added `createControllerSvgView()` and `createTimingDialSvgView()` while preserving `createControllerSvg()` and `createTimingDialSvg()` exports for backward compatibility.
   - Analog stick knobs move as a single `<g class="pad-stick-knob">` via `transform="translate(dx dy)"` rounded to 0.05 px; centered sticks remove `transform`.
   - Trigger fill bars only update `width` when integer pixel width changes (preserving rounded corners).
   - Buttons, bumpers, D-pad arms/titles, and raw/standard mapping labels update only on change via retained `Text` `nodeValue` and guarded `classList.toggle`.
   - Timing dial needle rotates via `transform="rotate(deg 110 104)"` and hides fill/needle cleanly at `0 FPS` or unmeasured state.

3. **Stable, photograph-friendly report dialog (`src/ui/diagnostics/dashboard.ts`, `src/ui/diagnostics/dashboard.css`)**
   - Report overlay is lazily created once and toggled via `hidden` instead of being rebuilt by `update()`.
   - Continuous telemetry updates preserve the open dialog node, active button focus, scroll position, and clipboard feedback message.
   - Adds a controller-navigable **Freeze / Resume Live** toggle (`aria-pressed`) in the report header so testers can lock a live snapshot while photographing the screen (`Snapshot frozen for capture`). Closing and reopening resets freeze to live mode.
   - `Copy Text` reads the currently displayed report text on click without rebinding listeners and guards stale async clipboard results with a request sequence number.
   - Adds `overscroll-behavior: contain`, `contain: layout style`, and `font-variant-numeric: tabular-nums` to prevent scroll bleed and numeric jitter.

4. **CSS layout containment, GPU-composited bars, and TV-safe margins (`src/ui/diagnostics/dashboard.css`)**
   - Switched `.axis-fill` from `left`/`width` layout mutations to compositor-friendly `transform: scaleX(...)` from `left: 50%; width: 50%; transform-origin: 0 50%;`.
   - Added `contain: layout style` to instrument cards, controller stage, axes grid, button matrix, and report containers (avoiding `contain: paint` on toolbars so 10-foot focus rings remain unclipped).
   - Added explicit `aspect-ratio` values on `.controller-svg` (`584 / 248`) and `.timing-dial` (`220 / 116`).
   - Added `.diagnostics-app [hidden] { display: none !important; }` so author `display: flex` rules never override `[hidden]` on retained nodes.
   - Tuned TV overscan safe margins (`--safe-x: clamp(1rem, 4.5vw, 5.5rem)`, `--safe-y: clamp(0.75rem, 4vh, 3rem)`) to stay cleanly inside the 4.5% horizontal / 4% vertical safe zone at 1280×720 and 1920×1080.
   - Expanded the compact landscape media query to `max-height: 520px` so **854×480** uses the two-column landscape layout instead of a tall single column.

5. **Regression tests (`e2e/diagnostics-optimization.spec.ts`)**
   - Follows the repository's existing Vite single-entry in-memory bundling convention from `e2e/live-diagnostics.spec.ts` (zero changes to `vite.config.ts`, `preview.ts`, or `e2e/diagnostics.spec.ts`).
   - Verifies zero mutations for same-ref and cloned snapshots, zero `childList` mutations across 120 live stick/trigger/FPS updates, retained SVG/DOM identity, focus/safe-frame/fixture/listener retention, error banner show/hide transitions, report dialog stability/scroll/focus/copy-feedback/freeze-resume behavior, non-standard SVG label switching, timing dial states, and overflow/TV-safe margins across 8 viewports.

## Performance benchmark (desktop Chromium, 200 updates per workload)

Measured via Vite dev server in headless Google Chrome at 1280×720 with `MutationObserver` observing `childList`, `attributes`, and `characterData` across the dashboard mount:

| Workload (200 calls) | Baseline A01 | Optimized A02 | Delta |
| --- | ---: | ---: | --- |
| Unchanged snapshot (same ref) | 337.4 ms (1.687 ms/call), 2,800 nodes, 600 attrs | **0.2 ms (0.001 ms/call)**, **0 nodes**, **0 attrs** | **1,687× faster**, 0 DOM mutations |
| Unchanged snapshot (cloned object) | N/A (rebuilt every call) | **13.2 ms (0.066 ms/call)**, **0 nodes**, **0 attrs** | 0 DOM mutations |
| Moving sticks, triggers & buttons | 303.1 ms (1.516 ms/call), 2,800 nodes, 600 attrs | **26.1 ms (0.130 ms/call)**, **0 child nodes** (2,290 attrs, 1,777 charData) | **11.6× faster**, **0 childList mutations** |
| Report open + live FPS/axis updates | 145.9 ms (0.730 ms/call), 3,200 nodes, 1,400 attrs | **18.8 ms (0.094 ms/call)**, **0 child nodes** (1,999 attrs, 1,588 charData) | **7.8× faster**, **0 childList mutations** |

> Note: Desktop Chromium timings demonstrate reduced CPU/GC churn and eliminated DOM reconstruction; physical Fire TV (Firefox Android APK) frame times still require testing in T01.

## Scope compliance

Modified / added files (all within A02 ownership):
- `src/ui/diagnostics/controller-svg.ts`
- `src/ui/diagnostics/dashboard.ts`
- `src/ui/diagnostics/dashboard.css`
- `e2e/diagnostics-optimization.spec.ts`
- `docs/A02-REVIEW.md`

Untouched (reserved for Codex / C04):
- `src/diagnostics/live/**`
- `src/diagnostics/snapshot.ts`, `src/diagnostics/fixtures.ts`, `src/diagnostics/snapshot.test.ts`
- `diagnostics/index.html`, `src/ui/diagnostics/preview.ts`
- `vite.config.ts`, `playwright.config.ts`, `eslint.config.js`, `tsconfig.json`, `package.json`, `package-lock.json`
- `e2e/diagnostics.spec.ts`, `e2e/live-diagnostics.spec.ts`, `e2e/startup.spec.ts`
- `docs/PROGRESS.md`, `docs/TASKS.md`, `docs/TESTING.md`, `CHANGELOG.md`

No new dependencies were added.

## Automated checks run

- `npm ci` — passed (140 packages from committed lockfile)
- `npm run typecheck` — passed
- `npm run lint` — passed
- `npm run test` — passed (4 test files, 22 tests)
- `npm run build` — passed (`dist/assets/diagnostics-BE-HEKLe.js` 39.48 kB / 13.76 kB gzip, `diagnostics-Cu8VGQIk.css` 19.82 kB / 5.08 kB gzip)
- `CHROMIUM_PATH=/usr/bin/google-chrome npm run test:e2e` — passed (24/24 tests across `diagnostics.spec.ts`, `diagnostics-optimization.spec.ts`, `live-diagnostics.spec.ts`, and `startup.spec.ts`)

## Responsive layout & TV-safe verification

Verified in Chromium with zero horizontal overflow (`scrollWidth - clientWidth <= 1`) for both dashboard and open report dialog across:
- `640 × 360` (compact landscape)
- `854 × 480` (FWVGA landscape — now uses 2-column compact landscape grid)
- `844 × 390` (landscape phone)
- `915 × 412` (landscape phone)
- `1024 × 768` (tablet landscape)
- `1133 × 744` (iPad mini landscape)
- `1280 × 720` (TV 720p — verified ≥ 4.4% horizontal / ≥ 3.9% vertical margins)
- `1920 × 1080` (TV 1080p — verified ≥ 4.4% horizontal / ≥ 3.9% vertical margins)

Screenshots captured locally during verification covered:
- `1280×720`: connected with safe frame, error banner, missing WebGL 2, unsupported features, and frozen report dialog
- `1920×1080`: connected with safe frame (fits cleanly inside single screen with no scroll)
- `640×360`, `854×480`, `844×390` (disconnected), and `1133×744` (tablet landscape)

## Open risks and limitations

- **Physical devices not yet tested:** Xbox Series X (Edge), Android phone (Chrome), iPad mini (Safari), and Insignia Fire TV (Firefox APK) remain **Pending** per `docs/TESTING.md`. Emulation does not verify hardware gamepad mapping, overscan behavior, or ARM Firefox compositor performance.
- **Vertical scrolling on smaller heights:** `640×360`, `854×480`, `844×390`, and `1280×720` scroll vertically to show all instruments while keeping large legible text. The `1920×1080` layout fits on one screen without scrolling.
- **C04 integration:** C04 can call `dashboard.update(snapshot, { simulated: false })` continuously on the live feed without DOM thrash; throttling DOM updates (e.g., 15–30 Hz for text/report while running smooth input frames) remains recommended for Fire TV.
