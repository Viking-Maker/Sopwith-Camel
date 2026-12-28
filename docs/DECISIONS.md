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
| 07 | Historical hybrid | Fly Allied aircraft, progress through the war and influence the outcome |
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

**December 28, 2026 · Decision 07.** The owner removed the playable German aircraft assignment. Keep the Fokker Dr.I and other German aircraft as AI opponents. The player flies for the Allies in standalone modes and the campaign. Both sides still compete for supplies and territory.

**December 27, 2026 · Decision 18.** The owner tested First Contact on Fire TV and found it playable but unsatisfactory. Fire TV is outside the support scope. Its performance, browser compatibility and input behavior no longer constrain features, graphics budgets, testing or release decisions. The [device matrix](TESTING.md#physical-device-matrix) defines the required platforms. Keep Xbox controller navigation and TV readability.

**December 27, 2026 · Decisions 01, 04 and 10.** Following iPad playtesting, retain the existing handling, gunnery, damage balance and AI difficulty. The learning curve was enjoyable. Keep pilot health separate and require a stopped friendly landing for service.

**December 27, 2026 · Decisions 02, 13 and 15.** Evaluate a cockpit and physical sight in A11. In A12 remove the red square around visible enemies, keep the red off-screen direction arrow, use subtle distance cues, and revisit the lead indicator after cockpit feedback. Keep hit X overlays out. Standard is the default HUD plan with Arcade and Immersive alternatives. Show damage to both aircraft in the combat report. A13 addresses persistent settings and screen transitions. See [acceptance checks](TASKS.md).

**December 27, 2026 · Decisions 14 and 17.** Preserve louder gunfire relative to flight music. Improve material and distance cues later. Favor Antigravity for routine implementation and Codex for difficult systems and reviews. Work from GitHub in cloud environments. The live deployment is Cloudflare Workers Builds from develop.

## Scope boundaries

Keep history in the action and the skippable newspaper. Exclude the encyclopedia and historical archives. Multiplayer and additional theaters are future options. Numerical balance, visual budgets, specific aircraft dates and browser mappings require validation. Record future revisions with the date, decision ID and gameplay consequence.
