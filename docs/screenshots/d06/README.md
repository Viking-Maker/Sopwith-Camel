# D06 — Damage panel retirement evidence

All captures are real in-game frames from `e2e/damage-hud-d06.spec.ts` in desktop Chromium with software graphics (SwiftShader), 1280×720 unless noted. Phone captures use emulated 844×390 (and 390×844 for the portrait pause check); iPad uses 1024×768; Xbox uses 1920×1080. These are browser viewport sizes, **not physical-device results**.

## Before / after core states

| File | View / state | What it shows |
| --- | --- | --- |
| `01-standard-intact.png` | Standard, intact chase | Permanent silhouette/pilot bar/status gone; clean bottom-left dials; no warning stack. |
| `02-standard-damaged.png` | Standard, combined damage | Same snapshot as Arcade below: panel stays retired; concise `Pilot wounded` and `Fuel leak` warnings appear top-left; airframe/posture/effects carry damage. |
| `03-standard-pause-condition.png` | Standard, Pause | On-demand Aircraft condition summary: all 8 sections with percentages/bands, overall status and separate Gun heat; HUD preset row shows Standard selected. |
| `04-arcade-damaged.png` | Arcade, combined damage | Before-style optional permanent panel retained: silhouette, pilot bar, `DAMAGED` label; matching warnings are not repeated. |
| `13-cockpit-pause-phone.png` | Standard cockpit, phone 844×390 Pause | Cockpit hides pilot/tail, but Pause summary gives Tail 22% Critical and Pilot 28% Critical. |
| `13b-cockpit-pause-phone-portrait.png` | Standard cockpit, phone 390×844 Pause | Portrait layout collapses condition grid to two columns and remains readable. |

## Safety warning states (Standard)

| File | Triggers | Warning shown |
| --- | --- | --- |
| `05-warning-fuel-leak.png` | Fuel 60%, leaking | `Fuel leak` |
| `06-warning-fire.png` | Fuel 42%, leaking + onFire | `Fire` only (leak suppressed as duplicate) |
| `07-warning-engine-failed.png` | Engine 0% | `Engine failed` |
| `08-warning-pilot-wounded.png` | Pilot 52% | `Pilot wounded` |
| `09-warning-pilot-critical.png` | Pilot 28% | `Pilot critical` |
| `10-warning-guns-disabled.png` | Guns 0% | `Guns disabled` |
| `11-gun-damage-ready-pause.png` | Guns 60% damaged, heat cool | Summary `Guns 60% Damaged` + `Gun heat Ready` |
| `12-gun-damage-overheat-pause.png` | Same damaged guns after sustained fire | Summary `Guns 60% Damaged` + `Gun heat Overheat`; gun badge `Overheat`; no `Guns disabled` |

## Preset × camera × size matrix

18 captures named `matrix-{arcade|standard|immersive}-{chase|cockpit}-{phone|ipad|xbox}.png`. All use the same damaged snapshot: Structure 67%, Engine 66%, Left wing 55%, Right wing 86% intact, Tail 22% critical, Fuel 62% leaking, Guns 90%, Pilot 28% critical. Each frame exercises the corresponding preset (optional Arcade panel only in Arcade; compass/dials/reticle only in Arcade and Standard; warning stack in all three; cockpit hides the pilot model and tail). The test also verifies warning rectangles stay clear of Pause/Tools and do not move HUD elements.

## Service, low detail and controls

| File | Scenario |
| --- | --- |
| `14-service-before-repair-pause.png` | Airfield Drill: structure damaged + pilot wounded before service. |
| `15-service-after-repair-pause.png` | After real Repair service: structure 100% intact; pilot still wounded and warning remains. |
| `16-service-after-transfer-pause.png` | After Treat + re-wound + Switch to B6289: same 52% wounded pilot transferred to the new airframe; summary follows. |
| `17-low-detail-reduced-injury.png` | Low detail + Injury effects Reduced: marks hidden, posture retained, warnings still present. |
| `18-low-detail-injury-off-pause.png` | Low detail + Injury effects Off: pause summary still reports Pilot 52% Wounded and Tail damage. |
| `19-low-detail-injury-off-warning-retained.png` | Low detail + Injury effects Off chase: pilot upright/no marks, but `Pilot wounded` warning still warns. |
| `20-2v2-orders-and-aids-preserved.png` | 2v2 patrol: orders button, compass, reticle, tools popover and Landing aid toggle remain intact with Standard panel retired. |

Historical D02–D05 screenshot folders remain unchanged; their specs now opt into Arcade only where they intentionally capture the old panel.
