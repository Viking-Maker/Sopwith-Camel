# Phase 0 work queue

C08 · Codex · C07 and A05 · [Gunnery core](GUNNERY.md) ready for review. Antigravity owns presentation and gameplay integration.

Phase 1 follow-up C06 integrates the merged A03, A04 and C05 work. [Free Flight](FREE_FLIGHT.md) is in review. Ground handling remains separate.

**C01, C02, A01 and C03 merged into develop.** C04 integration is in review. [Pages setup](DEPLOYMENT.md) needs an authorized account before the T01 device pass.

| ID | Owner | Depends on | Deliverable and acceptance |
| --- | --- | --- | --- |
| C01 | Codex | Documentation | Create develop from the reviewed baseline if absent. Scaffold Vite, strict TypeScript, Three.js, lockfile, checks and GitHub Actions. Clean cloud build produces dist and passes a browser startup test |
| C02 | Codex | C01 | Expose a typed diagnostics snapshot and fixtures for controller, viewport, frame timing, errors, audio, fullscreen and build ID. Show unsupported states without crashing |
| A01 | Antigravity | C02 contract | Build the controller-friendly diagnostics screen from fixtures. Include large text, safe margins, visible focus and screenshot-friendly errors |
| C03 | Codex | C02 | Implement live polling, disconnect handling, WebGL 2 workload, audio test and sanitized report export. Keep diagnostics usable if canvas creation fails |
| C04 | Codex | A01, C03 | Integrate /diagnostics, verify automated checks, configure Pages preview with authorized account access and record its URL |
| T01 | Owner and Codex | C04 | Exercise each [required device](TESTING.md#physical-device-matrix), record results, triage obstacles and choose starting graphics presets |

A01 and C03 can proceed independently after the contract lands. Keep UI and browser adapters in separate modules.

## First Codex assignment

> Implement C01 on codex/cloud-bootstrap from develop. Read AGENTS.md and the linked test plan. Preserve the design documents. Provide a minimal boot screen with build identity, a clean-install CI workflow and a reproducible browser smoke test. Confirm the built site starts without a controller attached. Return the pull request, exact checks and any missing deployment access. Leave flight and campaign code for their milestones.

## First Antigravity assignment

> Once C02 lands, implement A01 on antigravity/diagnostics-ui. Read GEMINI.md and consume the shared snapshot fixtures. Demonstrate connected, disconnected, missing WebGL and error states using controller navigation. Include screenshots for landscape phone and television layouts. Leave browser polling to C03.
