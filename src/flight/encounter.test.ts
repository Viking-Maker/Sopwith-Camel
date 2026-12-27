import { describe, expect, test } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import type { Difficulty } from '../ai/index.ts'
import { createFlightState, flightTelemetry, STEP_SECONDS, stepFlight } from '../physics/flight.ts'
import {
  AIRCRAFT_HIT_RADIUS,
  computeLeadPoint,
  ENEMY_AIRCRAFT_ID,
  FirstContactEncounter,
  isLineOfSightClear,
  PLAYER_AIRCRAFT_ID,
} from './encounter.ts'
import { GunnerySession } from './gunnery.ts'
import { readControls } from './input.ts'
import { Flight } from './simulation.ts'
import { readGear } from './ground.ts'
import { createSopwithCamel } from '../aircraft/sopwith-camel.ts'

const flatTerrain = () => 0

describe('First Contact encounter simulation', () => {
  test('enemy spawns 400–600 m ahead with horizontal/vertical offset and non-head-on heading', () => {
    const player = createFlightState(40)
    player.position.set(0, 300, 210)
    const encounter = new FirstContactEncounter({ enabled: true, playerSpawn: player, terrain: flatTerrain })

    const dist = encounter.enemyState.position.distanceTo(player.position)
    expect(dist).toBeGreaterThanOrEqual(400)
    expect(dist).toBeLessThanOrEqual(600)
    expect(encounter.enemyState.position.z).toBeLessThan(player.position.z - 350)
    expect(Math.abs(encounter.enemyState.position.x - player.position.x)).toBeGreaterThan(20)
    expect(encounter.enemyState.position.y).toBeGreaterThan(player.position.y)

    // Ensure opening heading is not straight head-on toward the player
    const enemyNose = new Vector3(0, 0, -1).applyQuaternion(encounter.enemyState.orientation)
    const toPlayer = new Vector3().subVectors(player.position, encounter.enemyState.position).normalize()
    expect(enemyNose.dot(toPlayer)).toBeLessThan(0.95)
  })

  test('AI advances enemy aircraft via shared 60 Hz stepFlight and respects pause/resume', () => {
    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const flight = new Flight(gear, 'air')
    const encounter = new FirstContactEncounter({
      enabled: true,
      difficulty: 'Recruit',
      playerSpawn: flight.state,
      terrain: flatTerrain,
    })

    const initialPos = encounter.enemyState.position.clone()
    flight.fly()
    const ctrl = { roll: 0, pitch: 0, power: 0, boost: false, fire: false, brake: false }
    flight.advance(STEP_SECONDS * 30, ctrl, f => {
      encounter.stepFromFlight(f, flatTerrain)
    })

    const movedPos = encounter.enemyState.position.clone()
    expect(movedPos.distanceTo(initialPos)).toBeGreaterThan(5)

    // Pause freezes both aircraft
    flight.pause()
    flight.advance(STEP_SECONDS * 30, ctrl, f => {
      encounter.stepFromFlight(f, flatTerrain)
    })
    expect(encounter.enemyState.position.distanceTo(movedPos)).toBe(0)

    // Resume continues smoothly
    flight.fly()
    flight.advance(STEP_SECONDS * 10, ctrl, f => {
      encounter.stepFromFlight(f, flatTerrain)
    })
    expect(encounter.enemyState.position.distanceTo(movedPos)).toBeGreaterThan(2)
  })

  test('player projectiles hit the Fokker Dr.I and emit typed DamageEvents without destroying it', () => {
    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const flight = new Flight(gear, 'air')
    const gunnery = new GunnerySession({ practiceEnabled: false })
    const encounter = new FirstContactEncounter({
      enabled: true,
      playerSpawn: flight.state,
      terrain: flatTerrain,
    })

    // Place Fokker directly in front of player gunsight at 90 m
    const enemy = createFlightState(40)
    enemy.position.set(flight.state.position.x, flight.state.position.y + 0.4, flight.state.position.z - 90)
    encounter.enemyState = encounter.enemyPrevious = enemy

    flight.fly()
    let damageCount = 0
    for (let i = 0; i < 45; i++) {
      flight.advance(STEP_SECONDS, { roll: 0, pitch: 0, power: 0, boost: false, fire: true }, (f, c) => {
        encounter.stepFromFlight(f, flatTerrain)
        gunnery.stepFromFlight(f, !!c.fire, flatTerrain, [encounter.currentEnemyTarget], impact => {
          encounter.recordPlayerHitOnEnemy(impact, f.previous.position)
        })
      })
      const ev = encounter.drainEvents()
      damageCount += ev.damageEvents.filter(d => d.targetId === ENEMY_AIRCRAFT_ID && d.shooterId === PLAYER_AIRCRAFT_ID).length
    }

    expect(encounter.playerHitsOnEnemy).toBeGreaterThan(0)
    expect(damageCount).toBe(encounter.playerHitsOnEnemy)
    expect(encounter.enemyState.position.y).toBeGreaterThan(0)
  })

  test('enemy projectiles hit the player Camel and trigger incoming hit feedback', () => {
    const playerStart = createFlightState(40)
    playerStart.position.set(0, 300, 0)
    const encounter = new FirstContactEncounter({
      enabled: true,
      difficulty: 'Veteran',
      playerSpawn: playerStart,
      terrain: flatTerrain,
    })

    // Place enemy directly behind player aiming straight at Camel
    const enemy = createFlightState(40)
    enemy.position.set(0, 300, 140)
    encounter.enemyState = encounter.enemyPrevious = enemy

    let pState = playerStart
    let sawPlayerHit = false
    for (let i = 0; i < 180; i++) {
      const pPrev = pState
      pState = stepFlight(pState, { roll: 0, pitch: 0, throttle: 0.65 })
      encounter.stepTick(pPrev, pState, flatTerrain)
      const ev = encounter.drainEvents()
      if (ev.damageEvents.some(d => d.targetId === PLAYER_AIRCRAFT_ID && d.shooterId === ENEMY_AIRCRAFT_ID)) {
        sawPlayerHit = true
      }
    }

    expect(sawPlayerHit).toBe(true)
    expect(encounter.hitsOnPlayer).toBeGreaterThan(0)
    const hud = encounter.getHudSnapshot(pState)
    expect(hud.incomingHitFrom).not.toBeNull()
  })

  test('weapon heat is independent between player and enemy', () => {
    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const flight = new Flight(gear, 'air')
    const gunnery = new GunnerySession({ practiceEnabled: false })
    const encounter = new FirstContactEncounter({
      enabled: true,
      playerSpawn: flight.state,
      terrain: flatTerrain,
    })

    flight.fly()
    for (let i = 0; i < 90; i++) {
      flight.advance(STEP_SECONDS, { roll: 0, pitch: 0, power: 0, boost: false, fire: true }, (f, c) => {
        encounter.stepFromFlight(f, flatTerrain)
        gunnery.stepFromFlight(f, !!c.fire, flatTerrain, [encounter.currentEnemyTarget])
      })
    }

    expect(gunnery.heat).toBeGreaterThan(0.2)
    expect(encounter.heat).toBe(0)
  })

  test('terrain obstruction blocks AI line of sight', () => {
    const ridge = (x: number, z: number) => (Math.abs(z) < 40 && Math.abs(x) < 200 ? 450 : 0)
    expect(isLineOfSightClear({ x: 0, y: 300, z: 200 }, { x: 0, y: 300, z: -200 }, ridge)).toBe(false)
    expect(isLineOfSightClear({ x: 0, y: 500, z: 200 }, { x: 0, y: 500, z: -200 }, ridge)).toBe(true)

    const pState = createFlightState(40)
    pState.position.set(0, 300, 200)
    const encounter = new FirstContactEncounter({ enabled: true, playerSpawn: pState, terrain: ridge })
    encounter.enemyState = encounter.enemyPrevious = createFlightState(40)
    encounter.enemyState.position.set(0, 300, -200)

    encounter.stepTick(pState, pState, ridge)
    expect(encounter.visibleToAi).toBe(false)
  })

  test('simultaneous projectile events and catch-up frames consume all events cleanly', () => {
    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const flight = new Flight(gear, 'air')
    const gunnery = new GunnerySession({ practiceEnabled: false })
    const encounter = new FirstContactEncounter({
      enabled: true,
      playerSpawn: flight.state,
      terrain: flatTerrain,
    })

    flight.fly()
    // Simulate a 6-tick catch-up frame
    flight.advance(STEP_SECONDS * 6, { roll: 0, pitch: 0, power: 0, boost: false, fire: true }, (f, c) => {
      encounter.stepFromFlight(f, flatTerrain)
      gunnery.stepFromFlight(f, !!c.fire, flatTerrain, [encounter.currentEnemyTarget])
    })

    const drained = gunnery.drainEvents()
    expect(drained.shots.length).toBeGreaterThanOrEqual(2)
    expect(drained.shots.every(s => s.shooterId === PLAYER_AIRCRAFT_ID)).toBe(true)
    expect(gunnery.drainEvents().shots.length).toBe(0)
  })

  test('restart cleanly resets both aircraft, projectiles, heat, and hit counters', () => {
    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const flight = new Flight(gear, 'air')
    const gunnery = new GunnerySession({ practiceEnabled: false })
    const encounter = new FirstContactEncounter({
      enabled: true,
      playerSpawn: flight.state,
      terrain: flatTerrain,
    })

    flight.fly()
    for (let i = 0; i < 60; i++) {
      flight.advance(STEP_SECONDS, { roll: 0, pitch: 0, power: 0, boost: false, fire: true }, (f, c) => {
        encounter.stepFromFlight(f, flatTerrain)
        gunnery.stepFromFlight(f, !!c.fire, flatTerrain, [encounter.currentEnemyTarget])
      })
    }

    flight.restart()
    gunnery.reset()
    encounter.reset(flight.state, flatTerrain)

    expect(gunnery.projectiles.length).toBe(0)
    expect(encounter.projectiles.length).toBe(0)
    expect(gunnery.heat).toBe(0)
    expect(encounter.heat).toBe(0)
    expect(encounter.shotsFired).toBe(0)
    expect(encounter.hitsOnPlayer).toBe(0)
    expect(encounter.playerHitsOnEnemy).toBe(0)
  })

  test('controller LT maps to focus while airborne and preserves brake on ground', () => {
    const pad = {
      status: 'connected' as const,
      id: 'Xbox Wireless Controller',
      index: 0,
      mapping: 'standard' as const,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed: i === 6,
        touched: i === 6,
        value: i === 6 ? 1 : 0,
      })),
    }
    const ctrl = readControls(pad, new Set(), { deadZone: 0.14, sensitivity: 1 })
    expect(ctrl.brake).toBe(true)
    expect(ctrl.focus).toBe(true)

    const gear = readGear(createSopwithCamel({ detailLevel: 'low' }))
    const groundFlight = new Flight(gear, 'ground')
    groundFlight.fly()
    groundFlight.advance(STEP_SECONDS, { roll: 0, pitch: 0, power: 0, boost: false, brake: ctrl.brake })
    expect(groundFlight.braking).toBe(true)

    const airFlight = new Flight(gear, 'air')
    airFlight.fly()
    airFlight.advance(STEP_SECONDS, { roll: 0, pitch: 0, power: 0, boost: false, brake: ctrl.brake })
    expect(airFlight.braking).toBe(false)
  })

  test('predictive lead indicator accounts for relative motion and gravity drop', () => {
    const lead = computeLeadPoint(
      { x: 0, y: 300, z: 0 },
      { x: 0, y: 0, z: -40 },
      { x: 0, y: 300, z: -370 },
      { x: 40, y: 0, z: 0 },
      740,
      5,
    )
    // Target moves right (+X) during ~0.5s flight time, and projectile drops so lead aims slightly higher (+Y)
    expect(lead.x).toBeGreaterThan(15)
    expect(lead.y).toBeGreaterThan(300.4)
    expect(lead.z).toBeLessThan(-350)
  })
})

describe('Reproducible headless First Contact balance encounters', () => {
  const difficulties: Difficulty[] = ['Recruit', 'Regular', 'Veteran']

  for (const difficulty of difficulties) {
    test(`headless 90s encounter report (${difficulty})`, () => {
      const durationSeconds = 90
      const ticks = durationSeconds * 60
      let playerState = createFlightState(40)
      playerState.position.set(0, 300, 210)
      const encounter = new FirstContactEncounter({
        enabled: true,
        difficulty,
        pilotSeed: 91,
        combatSeed: 1918,
        playerSpawn: playerState,
        terrain: flatTerrain,
      })
      const playerGunnery = new GunnerySession({
        shooterId: PLAYER_AIRCRAFT_ID,
        team: 'RFC',
        seed: 1917,
        practiceEnabled: false,
      })

      let playerCollisions = 0
      let enemyCollisions = 0
      let playerShots = 0
      let playerHits = 0
      const q = new Quaternion()
      const nose = new Vector3()
      const toEnemy = new Vector3()

      for (let t = 0; t < ticks; t++) {
        const pPrev = playerState
        // Scripted gently banking Camel target flying a broad figure loop
        const bankTarget = Math.sin(t / 300) * 0.45
        playerState = stepFlight(pPrev, { roll: bankTarget * 0.15, pitch: 0, throttle: 0.7 })
        if (playerState.position.y <= 1.5) {
          playerCollisions += 1
          playerState.position.y = 1.5
        }

        const metrics = encounter.stepTick(pPrev, playerState, flatTerrain)
        if (metrics.enemyTerrainClearance <= 1.5) enemyCollisions += 1

        // Scripted player fires short bursts when enemy happens to pass near the nose cone
        nose.set(0, 0, -1).applyQuaternion(q.copy(pPrev.orientation))
        toEnemy.subVectors(encounter.enemyState.position, pPrev.position)
        const dist = toEnemy.length()
        const aligned = dist < 450 && dist > 40 && nose.angleTo(toEnemy) < 0.08
        const pVel = flightTelemetry(pPrev).velocity
        playerGunnery.combat.step(
          {
            position: pPrev.position,
            orientation: pPrev.orientation,
            velocity: pVel,
            muzzles: { left: { x: -0.125, y: 0.515, z: -1.51 }, right: { x: 0.125, y: 0.515, z: -1.51 } },
            trigger: aligned,
          },
          [
            {
              id: ENEMY_AIRCRAFT_ID,
              team: 'DE',
              start: encounter.enemyPrevious.position,
              end: encounter.enemyState.position,
              radius: AIRCRAFT_HIT_RADIUS,
            },
          ],
          flatTerrain,
        )
        playerShots += playerGunnery.combat.shots.length
        for (const imp of playerGunnery.combat.impacts) {
          if (imp.targetId === ENEMY_AIRCRAFT_ID) playerHits += 1
        }
        encounter.drainEvents()
      }

      const enemyHitPct = encounter.shotsFired > 0
        ? ((encounter.hitsOnPlayer / encounter.shotsFired) * 100).toFixed(2)
        : '0.00'
      const playerHitPct = playerShots > 0
        ? ((playerHits / playerShots) * 100).toFixed(2)
        : '0.00'

      console.info(
        `[A08 BALANCE · ${difficulty}] duration=${durationSeconds}s ` +
        `enemyShots=${encounter.shotsFired} enemyHits=${encounter.hitsOnPlayer} (${enemyHitPct}%) ` +
        `playerShots=${playerShots} playerHits=${playerHits} (${playerHitPct}%) ` +
        `minSep=${encounter.minSeparationMeters.toFixed(1)}m ` +
        `enemyTerrainHits=${enemyCollisions} playerTerrainHits=${playerCollisions} ` +
        `attackTime=${encounter.attackSeconds.toFixed(2)}s`,
      )

      expect(encounter.minSeparationMeters).toBeGreaterThan(0)
      expect(enemyCollisions).toBe(0)
    })
  }
})
