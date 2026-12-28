# Controller and HUD

See [device settings and Xbox Edge recovery](SETTINGS.md) for saved controls, defaults and reconnect behavior.

## Playable Free Flight controls

| Action | Standard Xbox mapping | Keyboard |
| --- | --- | --- |
| Start, resume or restart after impact | A | Enter or Space |
| Bank and turn | Left stick horizontal | Left / Right |
| Nose down / up | Left stick forward / back | Up / Down |
| Free look | Right stick | WASD |
| Less / more throttle | LB / RB | Q / E |
| Wheel brakes (on ground) | LT | Shift |
| Focus enemy camera (airborne, First Contact) | Hold LT | Hold Shift or T |
| Fire machine guns | Hold RT (button 7) | Hold F |
| Boost while held, up to 3 seconds | A after release | Space |
| Toggle leveling | Left stick click | L |
| Hold rear view | Right stick click | R |
| Cycle chase distance | D-pad up | C |
| Toggle cockpit / chase view | Y (button 3) | V |
| Toggle landing aid | D-pad down | G |
| Restart Target Practice (when complete) | X (button 2) | Enter |
| Pause | Menu, View or B | Escape or P |
| Music on / off | Pause settings | M |

Tap to start, drag to steer, hold the right-thumb **FIRE** button while steering on touch screens, tap **Cockpit** / **Chase** to toggle views, and use the pause button for settings. In pause, use up/down to move, left/right to change values, A to activate and B to return. Use Tab and native keyboard controls as alternatives. Release boost to refill it over six seconds. See [Free Flight](FREE_FLIGHT.md), [First Shots](FIRST_SHOTS.md) and [Cockpit View](COCKPIT_VIEW.md) for quality settings, gunnery integration, cockpit camera and screenshots.

## Planned game controls

**Binding conflicts to resolve before formations.** A11 proposes Y for cockpit toggle, V on keyboard and a touch button. The earlier Y target/order proposal below conflicts. Keep the camera accessible and agree a distinct mapping before A14. B currently pauses in flight and D-pad up changes chase distance. Resolve these overlaps before adding aerobatics or more camera controls. Never bind two simultaneous actions to one gesture.

Use a shared action map. Support every screen from startup through restart with an Xbox controller. Detect reserved buttons and provide an alternate pause binding. Pause on disconnect and require deliberate resume.

| Input | Flight action |
| --- | --- |
| Left stick | Pitch and coordinated bank. Default forward pitches down |
| Right stick | Free look |
| RT / LT | Fire guns / focus selected enemy |
| RB / LB | Increase / decrease throttle |
| A | Temporary boost |
| B | Evasive break |
| B + left / right | Barrel roll in that direction |
| B + up / down | Split-S / Immelmann |
| X tap / hold | Release secondary / weapon wheel |
| Y tap / hold | Cycle target / wingman wheel |
| Left / right stick click | Toggle leveling / rear view |
| D-pad up / down | Cycle camera / landing aid |
| D-pad left / right | Tactical map / cycle secondary |
| Menu | Pause when available |
| Hold A while stopped at friendly field | Interact with service menu |

Require safe speed, altitude and cooldown for assisted maneuvers. Consume a hold without firing the tap action on release. Clear held input on focus loss and transitions. In menus use stick or D-pad to focus, A to select and B to return. Prevent a held selection from boosting on takeoff.

Wingman wheel orders include cover me, attack target, form up, engage freely, protect bombers, return to base, disengage and help. Acknowledge with visual signals.

## Camera and accessibility

Default chase view follows smoothly with partial banking and speed-sensitive field of view. Offer level horizon or full roll, rear view, target tracking, adjustable distance and eventual cockpit, gun sight and cinematic views. Expose pitch inversion, dead zones, sensitivity, assist strength, vibration where supported, hold/toggle focus, remapping and left-handed presets.

## Display

Place objectives, compass and selected target across the top. Center the sight and optional lead cue. Put radar, weapon heat and flight instruments across the bottom. Use edge arrows for offscreen threats and a damage silhouette. Pair colors with shapes for enemy, friendly, wingman, objective, threat and waypoint markers.

Standard is the planned default with compact instruments, subtle distance cues and configurable lead. A12 removes the visible red enemy box and retains the off-screen arrow. Arcade expands cues. Immersive minimizes them. Offer individual toggles, scaling and safe margins. The tactical map shows known contacts, objectives, damaged wingmen, friendly field condition and a route to the nearest operational base. Support waypoints and optional single-player map pause.
