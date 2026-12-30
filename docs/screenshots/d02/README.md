# D02 — visual damage prototype screenshots

Real in-game captures from `e2e/visual-damage.spec.ts` at 1280×720, default chase distance (12.8 m). The old bottom-left damage panel is intentionally retained for comparison; HUD dials, compass, warnings and controls are otherwise unchanged.

| File | Condition used in the test | Expected visual |
| --- | --- | --- |
| `01-intact.png` | all wing/tail conditions 1.0 | Clean airframe; `visual_damage` group hidden; panel reads Intact. |
| `02-damaged.png` | left wing 0.64, tail 0.64, right wing 0.82 | Port wing and tailplane carry holes, torn fabric, ribs and fabric strips; starboard wing remains clean. Panel reads Damaged. |
| `03-critical.png` | left wing 0.28 critical, right wing 0.64, tail 0.46, engine 0.28 | Port wing gains more tears/ribs/holes and is visibly worse than the damaged starboard wing/tail; old panel reads Critical (heavy engine smoke from existing effects). |
| `04-tail-only-damaged.png` | tail 0.46 only, wings 1.0 | Only the tailplane carries holes/tears/ribs/strips; both wings stay pristine. Panel reads Damaged. |

See [`docs/DAMAGE_VISUALS.md`](../../DAMAGE_VISUALS.md) for thresholds, architecture, performance budget and test evidence. Device verification on physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 is pending.
