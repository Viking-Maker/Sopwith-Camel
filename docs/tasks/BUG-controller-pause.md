# High priority — uncommanded pause during combat and throttle changes

The player reports that firing with an enemy targeted opens Pause. Firing without a target works. LB or RB opens Pause regardless of targeting. Treat these as two independent reproduction cases until verified.

## Investigation

- Compare standard controller samples and pause entry paths in src/flight/input.ts and src/flight/entry.ts. Record only button numbers, focus and visibility state, pause source and flight mode. Check for synthetic keyboard or click events, focus loss, controller changes and browser input interception. Never log hardware IDs.
- Test RT alone, a selected target with RT, LT + RT, each bumper alone and each while firing. Cover held, released and repeated inputs. Check flight, dogfight and campaign after launch and resume.
- Preserve deliberate pause, real controller disconnect, visibility loss, background suspension, keyboard, mouse and touch controls. Avoid suppressing genuine pause events globally.
- Add a regression test for the confirmed cause. Check gunfire and actual throttle changes as well as the closed menu. Report physical hardware results separately from simulated input.
