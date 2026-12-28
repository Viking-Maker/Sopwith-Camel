import { describe, expect, test } from 'vitest'
import { STEP_SECONDS } from '../physics/flight'
import type { StorageLike } from '../settings/preferences'
import type { AircraftDamageSnapshot } from './damage'
import {
  DOGFIGHT_DIFFICULTY_STORAGE_KEY,
  DOGFIGHT_OBSERVATION_SECONDS,
  DogfightController,
  buildDogfightReport,
  HeldInputGuard,
  formatDuration,
  loadSavedDogfightDifficulty,
  resolveInitialDogfightDifficulty,
  saveDogfightDifficulty,
} from './dogfight'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

function makeDamageSnap(overrides: Partial<AircraftDamageSnapshot> = {}): AircraftDamageSnapshot {
  return {
    aircraftId: 'camel-1',
    condition: {
      structure: 1,
      engine: 1,
      leftWing: 1,
      rightWing: 1,
      tail: 1,
      fuel: 1,
      guns: 1,
      pilot: 1,
    },
    leakingFuel: false,
    onFire: false,
    fireIntensity: 0,
    smokeLevel: 'none',
    destroyed: false,
    outcome: 'none',
    engineFailed: false,
    wingDetached: null,
    propellerFactor: 1,
    canFireGuns: true,
    hitCount: 0,
    detachedPartsCount: 0,
    lastComponentHit: null,
    recentHitFlash: 0,
    repairAvailable: false,
    ...overrides,
  }
}

describe('Quick Dogfight difficulty persistence', () => {
  test('defaults to Regular and saves/loads valid difficulty selections', () => {
    const storage = memoryStorage()
    expect(loadSavedDogfightDifficulty(storage)).toBe('Regular')
    expect(saveDogfightDifficulty('Veteran', storage)).toBe(true)
    expect(storage.data.get(DOGFIGHT_DIFFICULTY_STORAGE_KEY)).toBe('Veteran')
    expect(loadSavedDogfightDifficulty(storage)).toBe('Veteran')
  })

  test('URL parameter overrides saved difficulty and persists it', () => {
    const storage = memoryStorage({ [DOGFIGHT_DIFFICULTY_STORAGE_KEY]: 'Recruit' })
    expect(resolveInitialDogfightDifficulty('Veteran', storage)).toBe('Veteran')
    expect(loadSavedDogfightDifficulty(storage)).toBe('Veteran')
    expect(resolveInitialDogfightDifficulty('Invalid', storage)).toBe('Veteran')
  })

  test('handles throwing or missing storage gracefully', () => {
    const broken: StorageLike = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('quota') },
    }
    expect(loadSavedDogfightDifficulty(broken)).toBe('Regular')
    expect(saveDogfightDifficulty('Recruit', broken)).toBe(false)
    expect(loadSavedDogfightDifficulty(undefined)).toBe('Regular')
  })
})

describe('DogfightController outcomes and observation window', () => {
  test('allows damaged aircraft with engine failure to keep gliding without ending sortie', () => {
    const ctrl = new DogfightController(4)
    ctrl.startSortie()

    const glidingPlayer = makeDamageSnap({
      engineFailed: true,
      smokeLevel: 'heavy',
      destroyed: false,
      outcome: 'none',
      condition: {
        structure: 0.62,
        engine: 0,
        leftWing: 0.8,
        rightWing: 0.9,
        tail: 0.95,
        fuel: 0.75,
        guns: 1,
        pilot: 0.8,
      },
    })
    const intactEnemy = makeDamageSnap({ aircraftId: 'dr1-1' })

    const phase = ctrl.evaluate({
      dt: 5,
      difficulty: 'Regular',
      playerDamage: glidingPlayer,
      enemyDamage: intactEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 40,
      hitsLanded: 4,
      hitsReceived: 6,
    })

    expect(phase).toBe('active')
    expect(ctrl.outcome).toBeNull()
    expect(ctrl.report).toBeNull()
  })

  test('resolves Victory after 4-second observation window with real simulation stats', () => {
    const ctrl = new DogfightController(DOGFIGHT_OBSERVATION_SECONDS)
    ctrl.startSortie()

    const damagedPlayer = makeDamageSnap({
      condition: {
        structure: 0.74,
        engine: 0.65,
        leftWing: 0.82,
        rightWing: 0.9,
        tail: 0.88,
        fuel: 0.7,
        guns: 0.9,
        pilot: 0.76,
      },
    })
    const downedEnemy = makeDamageSnap({
      aircraftId: 'dr1-1',
      destroyed: true,
      outcome: 'structural-failure',
      wingDetached: 'left',
    })

    // Trigger enemy destruction
    expect(ctrl.evaluate({
      dt: 12,
      difficulty: 'Veteran',
      playerDamage: damagedPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 80,
      hitsLanded: 20,
      hitsReceived: 5,
    })).toBe('observing')
    expect(ctrl.outcome).toBe('victory')
    expect(ctrl.report).toBeNull()

    // Halfway through observation window: still observing
    expect(ctrl.evaluate({
      dt: 2,
      difficulty: 'Veteran',
      playerDamage: damagedPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 80,
      hitsLanded: 20,
      hitsReceived: 5,
    })).toBe('observing')

    // Finish observation window
    expect(ctrl.evaluate({
      dt: 2.1,
      difficulty: 'Veteran',
      playerDamage: damagedPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 80,
      hitsLanded: 20,
      hitsReceived: 5,
    })).toBe('report')

    const report = ctrl.report!
    expect(report.outcome).toBe('victory')
    expect(report.difficulty).toBe('Veteran')
    expect(report.durationFormatted).toBe('00:12')
    expect(report.roundsFired).toBe(80)
    expect(report.hitsLanded).toBe(20)
    expect(report.accuracyPercent).toBe(25)
    expect(report.hitsReceived).toBe(5)
    expect(report.confirmedAerialVictory).toBe(true)
    expect(report.stampText).toBe('CONFIRMED VICTORY')
    expect(report.playerAircraft.pilotStatus).toBe('Lightly Injured')

    // Duplicate evaluation never mutates or re-fires the finalized report
    expect(ctrl.evaluate({
      dt: 5,
      difficulty: 'Recruit',
      playerDamage: makeDamageSnap({ destroyed: true, outcome: 'ground-impact' }),
      enemyDamage: downedEnemy,
      playerCrashed: true,
      enemyCrashed: true,
      roundsFired: 999,
      hitsLanded: 999,
      hitsReceived: 999,
    })).toBe('report')
    expect(ctrl.report).toBe(report)
    expect(ctrl.report?.outcome).toBe('victory')
  })

  test('resolves Defeat on player crash or forced landing', () => {
    const ctrl = new DogfightController(4)
    ctrl.startSortie()

    const forcedPlayer = makeDamageSnap({
      destroyed: true,
      outcome: 'forced-landing',
      engineFailed: true,
    })
    const enemy = makeDamageSnap({ aircraftId: 'dr1-1' })

    ctrl.evaluate({
      dt: 65,
      difficulty: 'Regular',
      playerDamage: forcedPlayer,
      enemyDamage: enemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 0,
      hitsLanded: 0,
      hitsReceived: 9,
    })
    ctrl.evaluate({
      dt: 4,
      difficulty: 'Regular',
      playerDamage: forcedPlayer,
      enemyDamage: enemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 0,
      hitsLanded: 0,
      hitsReceived: 9,
    })

    expect(ctrl.phase).toBe('report')
    expect(ctrl.report?.outcome).toBe('defeat')
    expect(ctrl.report?.durationFormatted).toBe('01:05')
    expect(ctrl.report?.accuracyPercent).toBe(0)
    expect(ctrl.report?.confirmedAerialVictory).toBe(false)
    expect(ctrl.report?.cause).toContain('Forced landing')
  })

  test('resolves Draw on simultaneous destruction or second loss during observation window', () => {
    const ctrl = new DogfightController(4)
    ctrl.startSortie()

    const downedEnemy = makeDamageSnap({ aircraftId: 'dr1-1', destroyed: true, outcome: 'burning' })
    const intactPlayer = makeDamageSnap()
    const downedPlayer = makeDamageSnap({ destroyed: true, outcome: 'burning' })

    // Enemy destroyed first
    expect(ctrl.evaluate({
      dt: 30,
      difficulty: 'Regular',
      playerDamage: intactPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 50,
      hitsLanded: 15,
      hitsReceived: 11,
    })).toBe('observing')
    expect(ctrl.outcome).toBe('victory')

    // Player also destroyed during 4s observation window -> upgrades to Draw
    expect(ctrl.evaluate({
      dt: 1.5,
      difficulty: 'Regular',
      playerDamage: downedPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 50,
      hitsLanded: 15,
      hitsReceived: 11,
    })).toBe('observing')
    expect(ctrl.outcome).toBe('draw')

    ctrl.evaluate({
      dt: 2.6,
      difficulty: 'Regular',
      playerDamage: downedPlayer,
      enemyDamage: downedEnemy,
      playerCrashed: false,
      enemyCrashed: false,
      roundsFired: 50,
      hitsLanded: 15,
      hitsReceived: 11,
    })

    expect(ctrl.phase).toBe('report')
    expect(ctrl.report?.outcome).toBe('draw')
    expect(ctrl.report?.stampText).toBe('MUTUAL LOSS')
    expect(ctrl.report?.confirmedAerialVictory).toBe(false)
  })

  test('resets cleanly between repeated dogfights and tracks abandon confirmation', () => {
    const ctrl = new DogfightController(4)
    ctrl.startSortie()
    ctrl.requestAbandon()
    expect(ctrl.confirmAbandonOpen).toBe(true)
    ctrl.cancelAbandon()
    expect(ctrl.confirmAbandonOpen).toBe(false)

    ctrl.evaluate({
      dt: 10,
      difficulty: 'Recruit',
      playerDamage: makeDamageSnap({ destroyed: true, outcome: 'ground-impact' }),
      enemyDamage: makeDamageSnap({ aircraftId: 'dr1-1' }),
      playerCrashed: true,
      enemyCrashed: false,
      roundsFired: 12,
      hitsLanded: 2,
      hitsReceived: 4,
    })
    ctrl.evaluate({
      dt: 4,
      difficulty: 'Recruit',
      playerDamage: makeDamageSnap({ destroyed: true, outcome: 'ground-impact' }),
      enemyDamage: makeDamageSnap({ aircraftId: 'dr1-1' }),
      playerCrashed: true,
      enemyCrashed: false,
      roundsFired: 12,
      hitsLanded: 2,
      hitsReceived: 4,
    })
    expect(ctrl.report?.serialNumber).toBe('RFC-QD-1918-0001')

    ctrl.reset(false)
    expect(ctrl.phase).toBe('active')
    expect(ctrl.outcome).toBeNull()
    expect(ctrl.report).toBeNull()
    expect(ctrl.elapsedSeconds).toBe(0)
  })
})

describe('Final combat report condition', () => {
  test('preserves full and empty readings, distinct wings and unknown condition', () => {
    const player = makeDamageSnap()
    const enemy = makeDamageSnap({ destroyed: true, outcome: 'ground-impact' })
    const enemyCondition = {
      ...enemy.condition,
      structure: 0,
      leftWing: 0.44,
      rightWing: 1,
      fuel: Number.NaN,
      pilot: Number.NaN,
    }
    const report = buildDogfightReport({
      outcome: 'victory',
      difficulty: 'Regular',
      durationSeconds: 75,
      roundsFired: 0,
      hitsLanded: 0,
      hitsReceived: 0,
      playerDamage: player,
      enemyDamage: { ...enemy, condition: enemyCondition },
      playerCrashed: false,
      enemyCrashed: true,
      sortieIndex: 1,
    })

    enemyCondition.leftWing = 0
    expect(report.playerAircraft.condition).toEqual(player.condition)
    expect(report.playerAircraft.lossCause).toBeNull()
    expect(report.playerAircraft.pilotStatus).toBe('Uninjured')
    expect(report.enemyAircraft.condition).toMatchObject({
      structure: 0, leftWing: 0.44, rightWing: 1, fuel: null, pilot: null,
    })
    expect(report.enemyAircraft.pilotStatus).toBe('Unknown')
    expect(report.enemyAircraft.lossCause).toBe('Terrain impact')
    expect(report.confirmedAerialVictory).toBe(false)
    expect(report.aerialVictoryText).toBe('None')
  })
})

describe('HeldInputGuard and formatting', () => {
  test('blocks held confirm until released and guard delay passes', () => {
    const guard = new HeldInputGuard(600)
    guard.arm(1000, true)

    // Still held even after delay -> blocked
    expect(guard.allow(1100, true)).toBe(false)
    expect(guard.allow(2000, true)).toBe(false)

    // Released
    expect(guard.allow(2050, false)).toBe(false)

    // Pressed again after release and delay -> allowed
    expect(guard.allow(2100, true)).toBe(true)
  })

  test('blocks fresh press before guard delay elapses', () => {
    const guard = new HeldInputGuard(600)
    guard.arm(1000, false)
    expect(guard.allow(1300, true)).toBe(false)
    expect(guard.allow(1600, true)).toBe(true)
  })

  test('formats durations cleanly as MM:SS', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(9.9)).toBe('00:09')
    expect(formatDuration(75)).toBe('01:15')
    expect(formatDuration(-4)).toBe('00:00')
  })
})

describe('Fixed 60 Hz post-crash observation consistency', () => {
  test.each([30, 60, 120])('produces identical 240 ticks and Draw outcome at %i FPS', fps => {
    const ctrl = new DogfightController(4.0)
    ctrl.startSortie()

    const crashedPlayer = makeDamageSnap({ destroyed: true, outcome: 'ground-impact' })
    let enemy = makeDamageSnap({ aircraftId: 'dr1-1' })

    // Trigger post-crash observation on player terrain impact
    expect(ctrl.evaluate({
      dt: 0,
      difficulty: 'Regular',
      playerDamage: crashedPlayer,
      enemyDamage: enemy,
      playerCrashed: true,
      enemyCrashed: false,
      roundsFired: 25,
      hitsLanded: 8,
      hitsReceived: 6,
    })).toBe('observing')

    let simTicks = 0
    const frameDt = 1 / fps
    let frames = 0
    while (ctrl.phase === 'observing' && frames < fps * 10) {
      frames += 1
      ctrl.advanceObservation(frameDt, () => {
        simTicks += 1
        // Simulate enemy succumbing to fire at exactly 2.5s (tick 150) into observation
        if (simTicks === 150) {
          enemy = makeDamageSnap({ aircraftId: 'dr1-1', destroyed: true, outcome: 'burning' })
        }
        ctrl.evaluate({
          dt: STEP_SECONDS,
          difficulty: 'Regular',
          playerDamage: crashedPlayer,
          enemyDamage: enemy,
          playerCrashed: true,
          enemyCrashed: false,
          roundsFired: 25,
          hitsLanded: 8,
          hitsReceived: 6,
        })
      })
    }

    expect(simTicks).toBe(240)
    expect(ctrl.phase).toBe('report')
    expect(ctrl.report?.outcome).toBe('draw')
    expect(ctrl.report?.confirmedAerialVictory).toBe(false)
    expect(ctrl.report?.enemyAircraft.outcome).toBe('burning')
  })

  test('clamps large frame spikes to 0.2s and clears accumulator outside observation', () => {
    const ctrl = new DogfightController(4.0)
    ctrl.startSortie()
    let steps = 0
    expect(ctrl.advanceObservation(1.0, () => { steps += 1 })).toBe(0)
    expect(steps).toBe(0)

    ctrl.evaluate({
      dt: 0,
      difficulty: 'Recruit',
      playerDamage: makeDamageSnap({ destroyed: true, outcome: 'ground-impact' }),
      enemyDamage: makeDamageSnap({ aircraftId: 'dr1-1' }),
      playerCrashed: true,
      enemyCrashed: false,
      roundsFired: 0,
      hitsLanded: 0,
      hitsReceived: 0,
    })

    // 5s frame spike clamps to 0.2s = 12 fixed 60 Hz ticks
    const ran = ctrl.advanceObservation(5.0, () => {
      steps += 1
      ctrl.evaluate({
        dt: STEP_SECONDS,
        difficulty: 'Recruit',
        playerDamage: makeDamageSnap({ destroyed: true, outcome: 'ground-impact' }),
        enemyDamage: makeDamageSnap({ aircraftId: 'dr1-1' }),
        playerCrashed: true,
        enemyCrashed: false,
        roundsFired: 0,
        hitsLanded: 0,
        hitsReceived: 0,
      })
    })
    expect(ran).toBe(12)
    expect(steps).toBe(12)
    expect(ctrl.phase).toBe('observing')
  })
})
