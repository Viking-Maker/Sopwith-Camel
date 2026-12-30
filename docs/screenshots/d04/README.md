# D04 — Engine smoke, cowling fire and fuel leaks captures

Real in-game frames captured by `e2e/damage-effects-d04.spec.ts` in desktop Chromium with software graphics (SwiftShader) at 1280×720. These are browser captures, not physical-device claims. The existing HUD damage panel and warnings are retained.

| File | State | View |
| --- | --- | --- |
| `00-intact-chase.png` | Intact baseline | Chase |
| `01-leak-chase.png` / `02-leak-cockpit.png` | Fuel leak, no fire | Chase / cockpit |
| `03-heavy-smoke-chase.png` / `04-heavy-smoke-cockpit.png` | Engine critical, heavy smoke, no fire | Chase / cockpit |
| `05-engine-out-chase.png` / `06-engine-out-cockpit.png` | Engine failed (`engineFailed`) | Chase / cockpit |
| `07-fire-chase.png` / `08-fire-cockpit.png` | Live fire (`onFire: true`, fuel .42) | Chase / cockpit |
| `09-team-2v2-burning.png` | Four-aircraft 2v2 burning pooled effects capture | Chase |

See [DAMAGE_EFFECTS.md](../../DAMAGE_EFFECTS.md) for snapshot mapping, anchors, pool bounds and measured cost.
