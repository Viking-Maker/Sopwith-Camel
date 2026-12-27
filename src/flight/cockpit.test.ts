import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { Combat } from '../combat'
import {
  CAMERA_STORAGE_KEY,
  Chase,
  resolveInitialCameraMode,
  saveCameraMode,
  type CameraStorageLike,
} from './camera'
import { readControls } from './input'

function createMemoryStorage(initial?: Record<string, string>): CameraStorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    getItem(key: string) {
      return map.get(key) ?? null
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

describe('A11 · Cockpit camera, persistence, controls and physical gunsight alignment', () => {
  it('defaults to chase view, persists valid choices locally, and handles blocked/corrupt storage safely', () => {
    const storage = createMemoryStorage()
    expect(resolveInitialCameraMode(null, storage)).toBe('chase')

    saveCameraMode('cockpit', storage)
    expect(storage.getItem(CAMERA_STORAGE_KEY)).toBe('cockpit')
    expect(resolveInitialCameraMode(null, storage)).toBe('cockpit')

    // URL parameter overrides persisted preference without corrupting storage
    expect(resolveInitialCameraMode('chase', storage)).toBe('chase')
    expect(resolveInitialCameraMode('cockpit', createMemoryStorage())).toBe('cockpit')

    // Corrupt storage value falls back safely to chase
    const corrupt = createMemoryStorage({ [CAMERA_STORAGE_KEY]: 'orbital-invalid' })
    expect(resolveInitialCameraMode(null, corrupt)).toBe('chase')

    // Throwing storage (private browsing / restricted iframe) never throws
    const broken: CameraStorageLike = {
      getItem() { throw new Error('SecurityError') },
      setItem() { throw new Error('QuotaExceededError') },
    }
    expect(resolveInitialCameraMode(null, broken)).toBe('chase')
    expect(() => saveCameraMode('cockpit', broken)).not.toThrow()
  })

  it('maps Xbox Y (button 3) and keyboard V (KeyV) to camera toggle while preserving existing bindings', () => {
    const tuning = { deadZone: 0.14, sensitivity: 1 }
    const keyToggle = readControls({ status: 'disconnected' }, new Set(['KeyV']), tuning)
    expect(keyToggle.camera).toBe(true)

    const padToggle = readControls({
      status: 'connected',
      index: 0,
      mapping: 'standard',
      axes: [0, 0, 0.5, -0.5],
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: i === 3 || i === 6 || i === 11,
        touched: false,
        value: i === 6 ? 1 : 0,
      })),
    }, new Set(), tuning)

    expect(padToggle.camera).toBe(true)
    expect(padToggle.focus).toBe(true)
    expect(padToggle.brake).toBe(true)
    expect(padToggle.rear).toBe(true)
    expect(padToggle.lookX).toBeGreaterThan(0.3)
    expect(padToggle.lookY).toBeLessThan(-0.3)
  })

  it('aligns the physical ring-and-bead gunsight accurately with real twin-Vickers projectile trajectories', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const eye = camel.attachments.cameras.cockpit.position
    const sight = camel.attachments.gunsight
    expect(sight).toBeDefined()

    const rear = sight!.rear.position
    const front = sight!.front.position

    // Verify rear ring, front bead, and cockpit eye are collinear along the aiming ray
    const dirToFront = front.clone().sub(eye).normalize()
    const tRear = (rear.z - eye.z) / dirToFront.z
    const expectedRear = eye.clone().addScaledVector(dirToFront, tRear)
    expect(expectedRear.distanceTo(rear)).toBeLessThan(0.001)

    // Fire zero-dispersion twin-Vickers rounds from the exact Camel muzzles at cruise speed (40 m/s)
    const combat = new Combat('camel-1', 'RFC', { dispersionRadians: 0 }, 42)
    const muzzles = {
      left: {
        x: camel.attachments.gunMuzzles.left.position.x,
        y: camel.attachments.gunMuzzles.left.position.y,
        z: camel.attachments.gunMuzzles.left.position.z,
      },
      right: {
        x: camel.attachments.gunMuzzles.right.position.x,
        y: camel.attachments.gunMuzzles.right.position.y,
        z: camel.attachments.gunMuzzles.right.position.z,
      },
    }
    const orientation = { x: 0, y: 0, z: 0, w: 1 }
    const origin = { x: 0, y: 300, z: 0 }
    const velocity = { x: 0, y: 0, z: -40 }

    // Fire 1 volley and step projectiles forward
    combat.step({ position: origin, orientation, velocity, muzzles, trigger: true }, [])
    expect(combat.projectiles.length).toBe(2)

    // Compare actual midpoint of left & right rounds against the physical sight line at ~100 m, ~200 m, and ~280 m
    const checkpoints = [
      { targetDist: 100, maxErrMeters: 0.12 },
      { targetDist: 200, maxErrMeters: 0.08 },
      { targetDist: 280, maxErrMeters: 0.14 },
    ]
    let nextCheckpoint = 0

    for (let tick = 0; tick < 30 && nextCheckpoint < checkpoints.length; tick++) {
      combat.step({ position: origin, orientation, velocity, muzzles, trigger: false }, [])
      const leftRound = combat.projectiles[0]!
      const rightRound = combat.projectiles[1]!
      const midZ = (leftRound.position.z + rightRound.position.z) * 0.5
      const midY = (leftRound.position.y + rightRound.position.y) * 0.5 - origin.y
      const distAhead = -midZ

      const cp = checkpoints[nextCheckpoint]!
      if (distAhead >= cp.targetDist) {
        const tRay = (midZ - eye.z) / dirToFront.z
        const sightY = eye.y + dirToFront.y * tRay
        expect(Math.abs(sightY - midY)).toBeLessThan(cp.maxErrMeters)
        nextCheckpoint += 1
      }
    }
    expect(nextCheckpoint).toBe(checkpoints.length)

    camel.dispose()
  })

  it('positions cockpit camera at eye level with subtle vibration, banking, free look, rear view, and enemy focus', () => {
    const chase = new Chase()
    chase.camera.aspect = 16 / 9
    const pos = new Vector3(0, 300, 0)
    const eyeLocal = new Vector3(0, 0.68, 0.18)
    const level = new Quaternion()

    // 1. Level cockpit flight: camera sits at eye anchor with near=0.08 and subtle vibration
    chase.updateCockpit({
      position: pos,
      attitude: level,
      eyeLocal,
      speed: 40,
      throttle: 0.64,
      rollRate: 0,
      pitchRate: 0,
      firing: false,
      engineSputter: 0,
      lookX: 0,
      lookY: 0,
      rear: false,
      dt: 1 / 60,
      snap: true,
    })
    expect(chase.camera.near).toBe(0.08)
    expect(chase.camera.position.distanceTo(pos.clone().add(eyeLocal))).toBeLessThan(0.005)

    // Even under heavy firing + engine sputter + banking, vibration/sway remains subtle (< 0.025 m)
    for (let i = 0; i < 30; i++) {
      chase.updateCockpit({
        position: pos,
        attitude: level,
        eyeLocal,
        speed: 45,
        throttle: 1,
        rollRate: 2.5,
        pitchRate: 1.2,
        firing: true,
        engineSputter: 1,
        lookX: 0,
        lookY: 0,
        rear: false,
        dt: 1 / 60,
      })
      expect(chase.camera.position.distanceTo(pos.clone().add(eyeLocal))).toBeLessThan(0.025)
    }

    // 2. Natural banking follows aircraft roll
    const banked = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.7)
    chase.updateCockpit({
      position: pos,
      attitude: banked,
      eyeLocal,
      speed: 40,
      throttle: 0.64,
      rollRate: 0,
      pitchRate: 0,
      firing: false,
      engineSputter: 0,
      lookX: 0,
      lookY: 0,
      rear: false,
      dt: 1 / 60,
      snap: true,
    })
    const camRight = new Vector3(1, 0, 0).applyQuaternion(chase.camera.quaternion)
    expect(camRight.y).toBeGreaterThan(0.5)

    // 3. Free look turns camera left/right smoothly
    chase.updateCockpit({
      position: pos,
      attitude: level,
      eyeLocal,
      speed: 40,
      throttle: 0.64,
      rollRate: 0,
      pitchRate: 0,
      firing: false,
      engineSputter: 0,
      lookX: 0.8,
      lookY: 0,
      rear: false,
      dt: 1 / 60,
      snap: true,
    })
    const lookRightFwd = new Vector3(0, 0, -1).applyQuaternion(chase.camera.quaternion)
    expect(lookRightFwd.x).toBeGreaterThan(0.7)

    // 4. Rear view looks aft (+Z) with slight shoulder lean
    chase.updateCockpit({
      position: pos,
      attitude: level,
      eyeLocal,
      speed: 40,
      throttle: 0.64,
      rollRate: 0,
      pitchRate: 0,
      firing: false,
      engineSputter: 0,
      lookX: 0,
      lookY: 0,
      rear: true,
      dt: 1 / 60,
      snap: true,
    })
    const rearFwd = new Vector3(0, 0, -1).applyQuaternion(chase.camera.quaternion)
    expect(rearFwd.z).toBeGreaterThan(0.8)

    // 5. LT enemy tracking turns pilot's head toward target
    const enemyPos = new Vector3(-60, 315, -70)
    chase.updateCockpit({
      position: pos,
      attitude: level,
      eyeLocal,
      speed: 40,
      throttle: 0.64,
      rollRate: 0,
      pitchRate: 0,
      firing: false,
      engineSputter: 0,
      lookX: 0,
      lookY: 0,
      rear: false,
      dt: 1 / 60,
      snap: true,
      focusTarget: enemyPos,
    })
    const focusFwd = new Vector3(0, 0, -1).applyQuaternion(chase.camera.quaternion)
    expect(focusFwd.x).toBeLessThan(-0.5)
    expect(focusFwd.y).toBeGreaterThan(0.1)

    // 6. Switching back to chase restores near=0.15
    chase.update(pos, level, 40, 0, 0, false, 1 / 60, true)
    expect(chase.camera.near).toBe(0.15)
  })

  it('updates live analog cockpit instruments cleanly on Sopwith Camel without error', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    expect(typeof camel.setCockpitInstruments).toBe('function')
    expect(() => {
      camel.setCockpitInstruments?.({
        airspeedMps: 44,
        altitudeMeters: 310,
        rpm: 1280,
        headingDeg: 135,
        oilPressure: 0.85,
      })
      camel.setCockpitInstruments?.({
        airspeedMps: 0,
        altitudeMeters: 0,
        rpm: 0,
        headingDeg: 359.5,
        oilPressure: 0.05,
      })
    }).not.toThrow()
    camel.dispose()
  })
})
