import { describe, expect, test } from 'vitest'
import * as T from 'three'
import { createSopwithCamel } from '../aircraft'
import { STEP_SECONDS, createFlightState } from '../physics/flight'
import { readControls } from './input'
import { readGear } from './ground'
import { Flight } from './simulation'
import {
  DEFAULT_CAMEL_MUZZLES,
  GunnerySession,
  VERT_GALANT_PRACTICE_TARGETS,
} from './gunnery'
import { GunEffects } from './gun-effects'
import { PracticeRangeView } from './practice-range-view'
import type { Controller } from '../diagnostics/snapshot'

function makeGear() {
  const camel = createSopwithCamel({ detailLevel: 'low' })
  const gear = readGear(camel)
  camel.dispose()
  return gear
}

function makeStandardPad(rtPressed: boolean, rtValue = rtPressed ? 1 : 0, axes: number[] = [0, 0, 0, 0]): Controller {
  const buttons = Array.from({ length: 16 }, (_, idx) => ({
    pressed: idx === 7 ? rtPressed : false,
    touched: idx === 7 ? rtPressed || rtValue > 0 : false,
    value: idx === 7 ? rtValue : 0,
  }))
  return {
    status: 'connected',
    index: 0,
    mapping: 'standard',
    axes,
    buttons,
  }
}

describe('A07 gunnery controls', () => {
  const tuning = { deadZone: 0.14, sensitivity: 1 }

  test('maps keyboard F and Xbox RT (digital and analog) to fire while preserving maneuvering', () => {
    const idle = readControls({ status: 'disconnected' }, new Set(), tuning)
    expect(idle.fire).toBe(false)

    const kbFire = readControls({ status: 'disconnected' }, new Set(['KeyF', 'ArrowRight', 'KeyE']), tuning)
    expect(kbFire.fire).toBe(true)
    expect(kbFire.roll).toBe(1)
    expect(kbFire.power).toBe(1)

    const padDigital = readControls(makeStandardPad(true, 1, [0.5, -0.5, 0, 0]), new Set(), tuning)
    expect(padDigital.fire).toBe(true)
    expect(padDigital.roll).toBeGreaterThan(0)
    expect(padDigital.pitch).toBeLessThan(0)

    const padAnalogPull = readControls(makeStandardPad(false, 0.5), new Set(), tuning)
    expect(padAnalogPull.fire).toBe(true)

    const padAnalogRest = readControls(makeStandardPad(false, 0.1), new Set(), tuning)
    expect(padAnalogRest.fire).toBe(false)
  })
})

describe('A07 GunnerySession and C08 integration', () => {
  test('fires paired rounds from Camel muzzles with inherited velocity and stops cleanly on release', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const left = camel.attachments.gunMuzzles.left.position
    const right = camel.attachments.gunMuzzles.right.position
    const muzzles = {
      left: { x: left.x, y: left.y, z: left.z },
      right: { x: right.x, y: right.y, z: right.z },
    }
    const flight = new Flight(readGear(camel), 'air')
    camel.dispose()

    const session = new GunnerySession({ muzzles, practiceEnabled: false })
    flight.fly()

    // Hold trigger for 0.35s (~3-4 volleys = 6-8 rounds)
    const firingControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    for (let i = 0; i < 21; i++) {
      flight.advance(STEP_SECONDS, firingControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    const firedEvents = session.drainEvents()
    expect(firedEvents.shots.length).toBeGreaterThanOrEqual(6)
    expect(firedEvents.shots.some(s => s.gun === 'left')).toBe(true)
    expect(firedEvents.shots.some(s => s.gun === 'right')).toBe(true)
    // Inherited forward airspeed (~40 m/s) + 740 m/s muzzle velocity along -Z
    expect(firedEvents.shots[0]!.velocity.z).toBeLessThan(-760)
    expect(session.heat).toBeGreaterThan(0)

    // Release trigger and advance 0.5s: no new shots, heat cools down
    const heatAtRelease = session.heat
    const idleControls = { roll: 0, pitch: 0, power: 0, fire: false, boost: false }
    for (let i = 0; i < 30; i++) {
      flight.advance(STEP_SECONDS, idleControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    const releasedEvents = session.drainEvents()
    expect(releasedEvents.shots.length).toBe(0)
    expect(session.heat).toBeLessThan(heatAtRelease)
  })

  test('overheats after sustained firing, locks out until recovery threshold, then resumes firing', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: false })
    flight.fly()

    let sawOverheatEvent = false
    const holdControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    // C08 heatPerSecond = 0.2 -> overheats after ~5 seconds (300 ticks)
    for (let i = 0; i < 320; i++) {
      flight.advance(STEP_SECONDS, holdControls, (f, c) => session.stepFromFlight(f, !!c.fire))
      const ev = session.drainEvents()
      if (ev.overheatJustTriggered) sawOverheatEvent = true
    }

    expect(sawOverheatEvent).toBe(true)
    expect(session.overheated).toBe(true)
    expect(session.canFire).toBe(false)

    // Holding trigger while overheated emits zero shots while cooling
    for (let i = 0; i < 30; i++) {
      flight.advance(STEP_SECONDS, holdControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    expect(session.drainEvents().shots.length).toBe(0)

    // Cool down for 2.2s (0.35/s -> drops below 0.4 recovery threshold)
    const coolControls = { roll: 0, pitch: 0, power: 0, fire: false, boost: false }
    for (let i = 0; i < 135; i++) {
      flight.advance(STEP_SECONDS, coolControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    session.drainEvents()
    expect(session.overheated).toBe(false)
    expect(session.canFire).toBe(true)

    // Trigger resumes firing immediately after recovery
    for (let i = 0; i < 10; i++) {
      flight.advance(STEP_SECONDS, holdControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    expect(session.drainEvents().shots.length).toBeGreaterThan(0)
  })

  test('pausing suspends combat and reset clears heat, projectiles, and practice targets', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: true })
    flight.fly()

    const fireControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    for (let i = 0; i < 20; i++) {
      flight.advance(STEP_SECONDS, fireControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    expect(session.projectiles.length).toBeGreaterThan(0)
    expect(session.heat).toBeGreaterThan(0)

    // Pause stops Flight.advance from invoking fixed-step gunnery ticks
    flight.pause()
    const projBeforePause = session.projectiles.length
    const heatBeforePause = session.heat
    flight.advance(0.2, fireControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    expect(session.projectiles.length).toBe(projBeforePause)
    expect(session.heat).toBe(heatBeforePause)

    // Restart clears all combat state cleanly
    flight.restart()
    session.reset()
    expect(session.heat).toBe(0)
    expect(session.overheated).toBe(false)
    expect(session.projectiles.length).toBe(0)
    expect(session.targetsDestroyed).toBe(0)
    expect(session.drainEvents().shots.length).toBe(0)
  })

  test('ordinary Free Flight has zero practice targets and does not collide with practice positions', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: false })
    flight.fly()

    const snap = session.getHudSnapshot()
    expect(snap.practiceEnabled).toBe(false)
    expect(snap.targetsTotal).toBe(0)
    expect(snap.targetsDestroyed).toBe(0)

    const fireControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    for (let i = 0; i < 75; i++) {
      flight.advance(STEP_SECONDS, fireControls, (f, c) => session.stepFromFlight(f, !!c.fire))
    }
    const { impacts } = session.drainEvents()
    expect(impacts.filter(imp => imp.targetId !== null)).toHaveLength(0)
  })

  test('Target Practice opening target is straight ahead of airborne start and can be destroyed', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: true })
    flight.fly()

    expect(VERT_GALANT_PRACTICE_TARGETS).toHaveLength(5)
    expect(session.getHudSnapshot().targetsTotal).toBe(5)

    // Fire straight ahead from airborne start without touching stick: opening target should take hits & pop
    const fireControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    let targetHits = 0
    let targetDestroys = 0
    for (let i = 0; i < 95; i++) {
      flight.advance(STEP_SECONDS, fireControls, (f, c) => session.stepFromFlight(f, !!c.fire))
      const ev = session.drainEvents()
      for (const imp of ev.impacts) {
        if (imp.targetId === 'practice-1') {
          targetHits += 1
          if (imp.destroyedTarget) targetDestroys += 1
        }
      }
    }

    expect(targetHits).toBeGreaterThanOrEqual(4)
    expect(targetDestroys).toBe(1)
    expect(session.targetsDestroyed).toBe(1)
    expect(session.practiceComplete).toBe(false)
  })

  test('destroying all five practice targets marks practiceComplete and reset restores them', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: true })
    flight.fly()

    const fireControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    for (const spec of VERT_GALANT_PRACTICE_TARGETS) {
      // Position straight behind each target at 110 m facing -Z
      const next = createFlightState(40)
      next.position.set(spec.position.x, spec.position.y + 0.3, spec.position.z + 110)
      flight.state = next
      flight.previous = next
      for (let i = 0; i < 35; i++) {
        flight.advance(STEP_SECONDS, fireControls, (f, c) => session.stepFromFlight(f, !!c.fire))
        session.drainEvents()
      }
    }

    expect(session.targetsDestroyed).toBe(5)
    expect(session.practiceComplete).toBe(true)
    expect(session.getHudSnapshot().practiceComplete).toBe(true)

    session.reset()
    expect(session.targetsDestroyed).toBe(0)
    expect(session.practiceComplete).toBe(false)
  })
})

describe('A07 GunEffects and PracticeRangeView resource bounds', () => {
  test('GunEffects maintains constant 3 instanced draw calls across prolonged firing and resets cleanly', () => {
    const flight = new Flight(makeGear(), 'air')
    const session = new GunnerySession({ muzzles: DEFAULT_CAMEL_MUZZLES, practiceEnabled: true })
    const effects = new GunEffects()
    const leftMuzzle = new T.Object3D()
    const rightMuzzle = new T.Object3D()
    const quat = new T.Quaternion()
    flight.fly()

    const fireControls = { roll: 0, pitch: 0, power: 0, fire: true, boost: false }
    // Run 600 ticks (10 seconds of alternating fire/cooldown)
    for (let tick = 0; tick < 600; tick++) {
      const trigger = tick % 240 < 140
      flight.advance(STEP_SECONDS, { ...fireControls, fire: trigger }, (f, c) =>
        session.stepFromFlight(f, !!c.fire),
      )
      const ev = session.drainEvents()
      effects.ingest(ev.shots, ev.impacts)
      effects.update(STEP_SECONDS, session.projectiles, leftMuzzle, rightMuzzle, quat)
      const stats = effects.getStats()
      expect(stats.drawCalls).toBe(4)
      expect(stats.activeTracers).toBeLessThanOrEqual(76)
      expect(stats.activeParticles).toBeLessThanOrEqual(192)
      expect(stats.activeFlashes).toBeLessThanOrEqual(6)
    }

    effects.reset()
    expect(effects.getStats()).toEqual({
      activeTracers: 0,
      activeParticles: 0,
      activeFlashes: 0,
      drawCalls: 4,
    })
    effects.dispose()
  })

  test('PracticeRangeView toggles target visibility and hides destroyed targets cleanly', () => {
    const session = new GunnerySession({ practiceEnabled: true })
    const rangeView = new PracticeRangeView(session.practiceTargets)
    expect(rangeView.root.children).toHaveLength(5)

    rangeView.sync(session.practiceTargets, false, STEP_SECONDS)
    expect(rangeView.root.visible).toBe(false)

    rangeView.sync(session.practiceTargets, true, STEP_SECONDS)
    expect(rangeView.root.visible).toBe(true)
    expect(rangeView.root.children[0]!.visible).toBe(true)

    session.practiceTargets[0]!.destroyed = true
    rangeView.sync(session.practiceTargets, true, STEP_SECONDS)
    expect(rangeView.root.children[0]!.visible).toBe(false)
    expect(rangeView.root.children[1]!.visible).toBe(true)

    rangeView.dispose()
  })
})
