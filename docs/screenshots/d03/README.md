# D03 — fuselage, cowling, fuel and gun-mount visual damage screenshots

Real in-game captures from `e2e/visual-damage-d03.spec.ts`. The old bottom-left damage panel is intentionally retained for comparison; HUD dials, compass, warnings and controls are unchanged. Normal chase distance is the default 12.8 m. Phone and Xbox rows are browser viewport sizes (844×390 and 1920×1080), not physical-device claims.

| File | View / snapshot | Expected visual |
| --- | --- | --- |
| `01-camel-structure-only.png` | 1280×720 chase, structure damaged only | Aft/mid fuselage punctures, torn fuselage fabric, exposed frame strips and hanging strips; wings, tail, engine, fuel, guns clean. |
| `02-camel-engine-only.png` | 1280×720 chase, engine damaged only | Cowling damage plus restrained dark oil marks trailing along the engine-bay shoulders; no fuel/gun/structure marks. |
| `02b-camel-engine-only-cockpit.png` | 1280×720 cockpit, engine damaged only | Restrained oil streak visible on the forward shoulder; sightline unobstructed. |
| `03-camel-fuel-leak.png` | 1280×720 chase, fuel damaged + leaking, `onFire: false` | Localized amber fuel staining around the tank and local punctures; no engine/structure marks. |
| `03b-camel-fuel-leak-cockpit.png` | 1280×720 cockpit, fuel leaking | Local puncture and amber staining on the forward deck/tank area; sightline clear. |
| `04-camel-guns-only.png` | 1280×720 chase, guns damaged only | Gun-mount damage (local holes/metal fragments) on the airframe; no fuel/engine/structure marks. |
| `04b-camel-guns-only-cockpit.png` | 1280×720 cockpit, guns damaged only | Dark mount debris and punctures around the breech area; physical ring-and-bead remains centered. |
| `05-camel-chase-combined.png` | 1280×720 chase, all six airframe sections damaged, starboard wing 0.82 clean | Combined structure/engine/fuel/guns/wing/tail marks with a clean adjacent starboard wing. |
| `06-camel-cockpit-combined.png` | 1280×720 cockpit, combined damage | Forward deck/cowl/gun marks stay local; no sight obstruction. |
| `07-fokker-chase-combined.png` | 1280×720 chase, Fokker Dr.I combined damage | The same controller/layout renders localized marks on the Dr.I while the Camel remains intact. |
| `08-phone-camel-chase-combined.png` | 844×390 phone-sized chase, both models damaged | Combined marks readable at landscape phone viewport size. |
| `09-phone-camel-cockpit-combined.png` | 844×390 phone-sized cockpit | Cockpit marks and clear sightline at phone viewport size. |
| `10-xbox-camel-chase-combined.png` | 1920×1080 Xbox-sized chase, both models damaged | Combined marks readable at TV viewport size. |
| `11-xbox-camel-cockpit-combined.png` | 1920×1080 Xbox-sized cockpit | Cockpit marks and clear sightline at TV viewport size. |
| `12-team-2v2-combined.png` | 1280×720 2v2 patrol, all four aircraft damaged | Paired with the 172 → 188 draw-call measurement (16 added visual calls, 4 per plane). |

See [`docs/DAMAGE_VISUALS.md`](../../DAMAGE_VISUALS.md) for thresholds, architecture, performance budget, update-cost measurement and verification details. Physical Xbox Series X/Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending.
