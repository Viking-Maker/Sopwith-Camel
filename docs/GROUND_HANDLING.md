# C07 · Ground handling at Vert Galant

Free Flight now accepts three entry URLs. The default `/flight/` and `/flight/?start=air` retain C06 cruise. Choose `/flight/?start=ground` for a parked Camel facing north at the takeoff spawn. Activate with A, Enter or a tap. Restart restores the selected start, even after a crash.

## Flying a circuit

| Action | Controller | Keyboard | Touch |
| --- | --- | --- | --- |
| Steer or bank | Left stick sideways | Left / Right | Drag sideways |
| Raise nose | Pull left stick back | Down | Drag down |
| Add / reduce throttle | RB / LB | E / Q | Hold + / − Throttle |
| Brake on the ground | LT | Either Shift | Hold Brake |
| Toggle landing aid | D-pad Down | G | Tap Aid |

For taxi, start around 20–25% throttle. Release the throttle button to keep the setting. Reduce to idle and brake to stop. Steer west from the runway near its midpoint to reach the apron in front of the hangars. At a complete stop the HUD shows **Aircraft ready for service**. The typed `Flight.serviceEligible` flag only applies to a parked aircraft inside the friendly zone. No service actions run.

For takeoff, hold full power and steer gently. The tail rises as the Camel accelerates. At about 47 mph pull back gently and release as the nose rises. On touchscreens you can hold a throttle button with one thumb and drag the open canvas with the other.

Approach north or south along the strip at about 56 mph. The aid displays bearing and distance to the nearest point on the runway centerline, approach speed, descent advice and alignment feedback. Within 1 km it adds a small bank correction when horizontal input is neutral. Aim for a shallow descent around 1–2 m/s. Ease off the power and brake after touchdown. To take off again after landing, use at least 80% throttle.

## Simulation and tuning

The 60 Hz simulation keeps pause and restart separate from the aircraft phase. Ground movement follows heading and terrain grade. The existing gear anchors set contact height, with the rest height as a minimum. Wheel rotation uses distance traveled and the specified tire diameter. Airborne integration still uses C06 stepFlight.

The thresholds in `src/flight/ground.ts` are gameplay values. The first row satisfying every limit determines the landing result.

| Result | Max sink (m/s) | Max ground speed (m/s) | Max absolute bank | Max absolute pitch |
| --- | ---: | ---: | ---: | ---: |
| Smooth | 1.5 | 28 | 5° | 5° |
| Acceptable | 3 | 34 | 10° | 10° |
| Hard | 5 | 42 | 18° | 16° |

Exceeding the hard limits, missing wheel contact, water, steep ground, forest or village terrain causes a crash. Gentle open farmland can support emergency landings. The simulation uses surface classes and terrain heights. Individual scenery objects have no collision model. The landing result is available for future damage rules.

## Visual verification

Chromium with software WebGL and emulated touch. Parked, roll and climb use the runway start. Controlled approach and apron positions allow repeatable touchdown and stop captures. Physical Android and controller testing remains pending.

| Parked | Takeoff roll |
| --- | --- |
| ![Parked](screenshots/c07/parked.jpg) | ![Takeoff roll](screenshots/c07/roll.jpg) |
| Initial climb | Final approach |
| ![Climb](screenshots/c07/climb.jpg) | ![Approach](screenshots/c07/approach.jpg) |
| Successful landing | Service zone |
| ![Landing](screenshots/c07/landing.jpg) | ![Service](screenshots/c07/service.jpg) |
