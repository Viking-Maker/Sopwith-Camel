# Approved design decisions

Baseline agreed December 26, 2026. Working subtitle **Knights of the Western Front**. Approval defines the intended game. Follow [the roadmap](ROADMAP.md) for delivery order.

| ID | Decision | Player experience |
| --- | --- | --- |
| 01 | Assisted arcade flight | Full 3D movement, forgiving stalls, coordinated turns and adjustable leveling |
| 02 | Chase camera | Partial rotation by default, fixed horizon and full roll available |
| 03 | Stylized historical realism | Recognizable aircraft, painterly landscapes and scalable effects |
| 04 | Combat | Heat-limited guns, component damage, secondary weapons and landing for service |
| 05 | Survival | Independent pilot health, aircraft inventory and three loss rules |
| 06 | Dynamic battlefield | Weighted objectives, rebuilding and reversible territorial control |
| 07 | Historical hybrid | Play either side, progress through the war and influence the outcome |
| 08 | Pilot careers | A new recruit inherits the squadron campaign after loss or capture |
| 09 | Wingmen | Persistent pilots, orders and optional management with automatic assignments |
| 10 | Enemy AI | Shared physics, imperfect information, personalities and recurring rivals |
| 11 | Five modes | Campaign, Quick Dogfight, Survival, Free Flight and Flight School. Optional safe travel |
| 12 | Weather | Dynamic conditions, day and night, seasons and tactical clouds |
| 13 | Controller and HUD | Xbox-first menus, configurable instruments and tactical map |
| 14 | Balanced audio | Dynamic music, directional effects and optional briefing voices |
| 15 | Presentation | Living airfield, vintage headquarters and quick controller navigation |
| 16 | Hybrid saving | Local-first slots, backups, offline play, pairing and cloud reconciliation |
| 17 | Cloud engineering | TypeScript, Three.js, Vite, GitHub, Cloudflare and two cloud agents |
| 18 | Staged release | Device diagnostics before flight, then combat, campaign and release |

## Revisions

**December 27, 2026 · Decision 18.** The owner tested First Contact on Fire TV and found it playable but unsatisfactory. Fire TV is outside the support scope. Its performance, browser compatibility and input behavior no longer constrain features, graphics budgets, testing or release decisions. The [device matrix](TESTING.md#physical-device-matrix) defines the required platforms. Keep Xbox controller navigation and TV readability.

## Scope boundaries

Keep history in the action and the skippable newspaper. Exclude the encyclopedia and historical archives. Multiplayer and additional theaters are future options. Numerical balance, visual budgets, specific aircraft dates and browser mappings require validation. Record future revisions with the date, decision ID and gameplay consequence.
