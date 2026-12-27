# Free Flight

Choose **Free Flight** on the home screen or open `/flight/`. Press and release A, press Enter or tap the prompt. If the browser only just detected a controller, release the buttons and press A again. The Camel starts level facing north at the Vert Galant runway spawn, 300 m above terrain at 40 m/s and 64% throttle. Expect about 89 mph and 984 ft on the HUD.

Use [the flight controls](CONTROLS.md) to bank east toward the river. Release roll to level out. Watch the compass for heading and the altitude display for clearance. The warning appears below 35 m. Surface contact ends the flight. Press A, Enter or the restart prompt to try again. There is no ground handling or collision with individual trees and buildings yet.

The 4 km square has an edge warning 550 m from the boundary. At 400 m the assist guides the nose toward the center and temporarily takes over roll. Pitch and throttle stay available. Manual banking returns inside the central 2.8 km square.

## Settings and performance

Open pause to adjust chase distance, input tuning, quality, FPS and music. Medium uses medium scenery and high aircraft detail up to 720 rendering pixels tall. Low uses both low models at up to 540p. High uses both high models at up to 1080p. Geometry changes only when switching presets. Changing quality may briefly interrupt the view.

Music is off initially. Enabling it and resuming requests the supplied Wings Over France track. Use M or disable Music to mute. Some browsers require a tap on Resume and some mobile devices control volume at the system level.

The simulation advances at 60 Hz with up to 12 ticks per frame. Under sustained overload extra time is dropped. Rendering interpolates the previous and current poses. The chase camera damps the orbital rotation and relative position, follows part of the bank and stays at least two meters above the sampled surface. Hiding the page suspends flight and rendering. Disconnecting the controller pauses the flight until deliberately resumed.

## Visual checks

These are Chromium screenshots with software WebGL. Controlled starting poses were used for repeatable views of the bank, airfield and river. The landscape phone capture uses an 844 × 390 viewport. Device testing remains pending.

| Initial chase | Level flight |
| --- | --- |
| ![Start above Vert Galant](screenshots/c06/initial.jpg) | ![Cruise](screenshots/c06/level.jpg) |
| Banking turn | Low airfield pass |
| ![Banking](screenshots/c06/bank.jpg) | ![Airfield](screenshots/c06/airfield.jpg) |
| River | Landscape phone |
| ![River](screenshots/c06/river.jpg) | ![Phone](screenshots/c06/phone.jpg) |
