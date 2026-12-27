# Project status

**December 26, 2026 · Design baseline**

- Approved all 18 design decisions and the working subtitle Knights of the Western Front.
- Documented game design, architecture, cloud workflow, device matrix and agent handoffs.
- C01 (#1), C02 (#2), C03 (#3) and A01 (#4) are merged into develop.
- C04 on `codex/diagnostics-integration` connects the [live probes](LIVE_DIAGNOSTICS.md) to the dashboard and retains explicit [fixture routes](DIAGNOSTICS.md). Clean install, typecheck, lint, unit tests, production build and Chromium integration tests cover the workflow.
- [Pages setup](DEPLOYMENT.md) needs Cloudflare access. No preview URL verified. T01 remains pending on all four devices.

## Handoff

For each merged task record its ID, commit or pull request, checks run, preview link if available, remaining risk and next assignment. Keep device results in [testing](TESTING.md).
