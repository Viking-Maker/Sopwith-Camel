# D05 - pilot injury posture and animation screenshots

Real in-game captures from `e2e/pilot-posture-d05.spec.ts` against the production build, desktop Chromium with software graphics (SwiftShader), viewport **1280x720** (and low-detail preset where noted). Normal chase distance is the default 12.8 m. The old bottom-left damage panel is intentionally retained comparison UI; HUD dials, compass, warnings and controls are unchanged.

| File | View / snapshot | What it shows |
| --- | --- | --- |
| `01-upright.png` | Chase, pilot health 1.00, Full | Upright pilot with both hands near controls; no injury marks; old panel reads Intact. |
| `02-wounded.png` | Chase, pilot health 0.52, Full | Head tilts/drops left, torso hunches, left arm guards ribs, right hand stays on stick; subtle stain appears; old panel reads Damaged. |
| `03-critical.png` | Chase, pilot health 0.28, Full | Torso slumps onto left cockpit rim, head hangs low, left arm dangles outside; old panel reads Damaged (pilot bar critical). |
| `04-incapacitated.png` | Chase, pilot health 0.00, Full | Collapsed forward-left over the coaming, face hidden, limp arms outside the cockpit; `uncontrolled-descent` outcome; player Camel remains visible for the pose (the same shared rule keeps the wingman Camel visible); old panel reads Down. |
| `05-critical-cockpit.png` | Cockpit, pilot health 0.28 | First-person view still hides the pilot group and keeps the physical ring-and-bead sight active/clear. |
| `06-transition-00-start.png` | Chase, 2 pilot hits applied, first rendered frame | Timed sequence start: blend 0.01, pose still near upright. |
| `07-transition-01-mid.png` | Same transition after 0.20 s | Blend 0.50, torso/head/arm midway to wounded pose. |
| `08-transition-02-wounded.png` | Same transition after 0.42 s | Blend 1.00, settled wounded pose. |
| `09-wounded-reduced.png` | Wounded, Injury effects = Reduced | Same wounded posture, subtle injury marks hidden; one fewer draw call than Full. |
| `10-wounded-off.png` | Wounded health, Injury effects = Off | Neutral upright pose and no marks while pilot health remains 0.35-<0.72. |
| `11-low-detail-wounded.png` | Low graphics preset, wounded, Full | Low-detail Camel with rig pose + marks: 113 calls vs 112 intact. |
| `12-low-detail-reduced.png` | Low graphics preset, wounded, Reduced | Marks hidden, pose retained: 112 calls, 68,180 triangles vs intact baseline. |
| `13-pilot-detail-crops.png` | Derived 2x2 labeled 4x crops of `01`-`04` | Cockpit detail comparison of the four states (not separate captures). |
| `14-transition-detail-strip.png` | Derived labeled 4x crops of `06`-`08` | Timed transition detail strip (not separate captures). |

Measured low-detail rendering cost (desktop Chromium/SwiftShader, 1280x720, `e2e/pilot-posture-d05.spec.ts`):

| Low-detail state | Draw calls | Geometries | Textures | Triangles |
| --- | ---: | ---: | ---: | ---: |
| Intact | 112 | 112 | 34 | 68,180 |
| Wounded, Full (pose + marks) | 113 (+1) | 113 (+1 on first use) | 34 | 68,252 (+72) |
| Wounded, Reduced (pose only) | 112 | 113 (marks geometry remains uploaded) | 34 | 68,180 |

See [`docs/PILOT_POSTURE.md`](../../PILOT_POSTURE.md) for thresholds, architecture, budgets, transition values, verification and limitations. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending.
