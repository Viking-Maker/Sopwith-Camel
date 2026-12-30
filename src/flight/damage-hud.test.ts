import { describe, expect, test } from 'vitest'
import { Quaternion } from 'three'
import { AircraftDamage } from './damage'
import {
  DAMAGE_PART_ORDER,
  damagePartSummaries,
  damagePartTier,
  damageStatusLabel,
  damageWarnings,
  formatConditionPercent,
  gunHeatSummary,
  neutralDamageSnapshot,
} from './damage-hud'
import type { DamageEvent } from './encounter'

const origin = { x: 0, y: 300, z: 0 }
const identity = new Quaternion()

function hit(
  damage: AircraftDamage,
  projectileId: number,
  component: Parameters<AircraftDamage['applyDamageEvent']>[3],
  count = 1,
): void {
  for (let i = 0; i < count; i++) {
    const event: DamageEvent = {
      tick: i,
      timeSeconds: 0,
      shooterId: 'dr1-1',
      shooterTeam: 'DE',
      targetId: damage.aircraftId,
      targetTeam: 'RFC',
      projectileId: projectileId + i,
      gun: 'left',
      tracer: false,
      position: origin,
      shooterPosition: { x: 0, y: 300, z: 50 },
      damage: 10,
      fraction: 0.5,
    }
    damage.applyDamageEvent(event, origin, identity, component)
  }
}

describe('D06 damage HUD presentation', () => {
  test('uses the existing 0.35 / 0.72 tiers and handles lost wings', () => {
    expect(damagePartTier(1)).toBe('intact')
    expect(damagePartTier(0.72)).toBe('intact')
    expect(damagePartTier(0.719)).toBe('damaged')
    expect(damagePartTier(0.35)).toBe('damaged')
    expect(damagePartTier(0.349)).toBe('critical')
    expect(damagePartTier(0.8, true)).toBe('lost')
    expect(formatConditionPercent(0.999)).toBe('<100%')
    expect(formatConditionPercent(0.52)).toBe('52%')
    expect(formatConditionPercent(0)).toBe('0%')
  })

  test('overall status keeps Down > On fire > Engine out > Critical > Damaged > Intact', () => {
    const intact = neutralDamageSnapshot()
    expect(damageStatusLabel(intact)).toBe('Intact')

    const damaged = { ...intact, condition: { ...intact.condition, leftWing: 0.55 } }
    expect(damageStatusLabel(damaged)).toBe('Damaged')

    const heavy = { ...damaged, smokeLevel: 'heavy' as const }
    expect(damageStatusLabel(heavy)).toBe('Critical')

    const engineOut = { ...heavy, engineFailed: true }
    expect(damageStatusLabel(engineOut)).toBe('Engine out')

    const fire = { ...engineOut, onFire: true }
    expect(damageStatusLabel(fire)).toBe('On fire')

    const down = { ...fire, destroyed: true }
    expect(damageStatusLabel(down)).toBe('Down')
  })

  test('reports concise safety warnings without duplicate leak/fire text', () => {
    const intact = neutralDamageSnapshot()
    expect(damageWarnings(intact)).toEqual([])

    const leak = {
      ...intact,
      leakingFuel: true,
      condition: { ...intact.condition, fuel: 0.6 },
      hitCount: 1,
    }
    expect(damageWarnings(leak).map(w => w.key)).toEqual(['fuel-leak'])

    const fire = { ...leak, onFire: true }
    expect(damageWarnings(fire).map(w => w.key)).toEqual(['fire'])

    const engineFailure = {
      ...intact,
      engineFailed: true,
      condition: { ...intact.condition, engine: 0 },
      hitCount: 1,
    }
    expect(damageWarnings(engineFailure).map(w => w.key)).toEqual(['engine-failed'])

    const gunsDisabled = {
      ...intact,
      canFireGuns: false,
      condition: { ...intact.condition, guns: 0 },
      hitCount: 1,
    }
    expect(damageWarnings(gunsDisabled).map(w => w.key)).toEqual(['guns-disabled'])
    // Gun damage/disabled state is distinct from gun heat (see next test).
    expect(gunHeatSummary(0.1, false).label).toBe('Ready')
  })

  test('pilot injury warnings follow the four posture bands', () => {
    const intact = neutralDamageSnapshot()
    const at = (pilot: number) => ({
      ...intact,
      condition: { ...intact.condition, pilot },
      hitCount: 1,
    })
    expect(damageWarnings(at(0.72))).toEqual([])
    expect(damageWarnings(at(0.52))).toMatchObject([{ key: 'pilot-wounded', label: 'Pilot wounded' }])
    expect(damageWarnings(at(0.28))).toMatchObject([{ key: 'pilot-critical', label: 'Pilot critical' }])
    expect(damageWarnings(at(0))).toMatchObject([{ key: 'pilot-incapacitated', label: 'Pilot incapacitated' }])

    const summary = damagePartSummaries(at(0.52))
    const pilot = summary.find(part => part.key === 'pilot')!
    expect(pilot).toMatchObject({ tier: 'damaged', stateLabel: 'Wounded', percentText: '52%' })
  })

  test('suppresses matching status text only when the optional Arcade panel already shows it', () => {
    const burning = {
      ...neutralDamageSnapshot(),
      onFire: true,
      leakingFuel: true,
      condition: { ...neutralDamageSnapshot().condition, fuel: 0.42 },
      hitCount: 2,
    }
    expect(damageWarnings(burning, { panelStatus: 'On fire' })).toEqual([])
    expect(damageWarnings(burning, { panelStatus: 'Damaged' }).map(w => w.key)).toEqual(['fire'])

    const engineOut = {
      ...neutralDamageSnapshot(),
      engineFailed: true,
      condition: { ...neutralDamageSnapshot().condition, engine: 0 },
      hitCount: 2,
    }
    expect(damageWarnings(engineOut, { panelStatus: 'Engine out' })).toEqual([])
    expect(damageWarnings(engineOut, { panelStatus: 'Damaged' }).map(w => w.key)).toEqual(['engine-failed'])
  })

  test('condition summary lists every original section and distinguishes gun heat from damage', () => {
    const snapshot = {
      ...neutralDamageSnapshot(),
      condition: {
        structure: 0.67, engine: 0.34, leftWing: 0.22, rightWing: 0.86,
        tail: 0.5, fuel: 0.6, guns: 0, pilot: 0.28,
      },
      leakingFuel: true,
      onFire: false,
      smokeLevel: 'heavy' as const,
      canFireGuns: false,
      hitCount: 8,
      wingDetached: null,
    }
    const parts = damagePartSummaries(snapshot)
    expect(parts.map(part => part.key)).toEqual([...DAMAGE_PART_ORDER])
    expect(parts.find(part => part.key === 'structure')).toMatchObject({ tier: 'damaged', stateLabel: 'Damaged' })
    expect(parts.find(part => part.key === 'leftWing')).toMatchObject({ tier: 'critical', stateLabel: 'Critical' })
    expect(parts.find(part => part.key === 'tail')).toMatchObject({ tier: 'damaged', stateLabel: 'Damaged' })
    expect(parts.find(part => part.key === 'pilot')).toMatchObject({ tier: 'critical', stateLabel: 'Critical', percentText: '28%' })
    expect(parts.find(part => part.key === 'guns')).toMatchObject({
      tier: 'critical', stateLabel: 'Critical', percentText: '0%',
    })
    expect(gunHeatSummary(0.9, true)).toEqual({ state: 'overheated', label: 'Overheat' })
    expect(gunHeatSummary(0.5, true)).toEqual({ state: 'cooling', label: 'Cooling' })
    expect(gunHeatSummary(0.8, false)).toEqual({ state: 'hot', label: 'Hot' })
    expect(gunHeatSummary(0.5, false)).toEqual({ state: 'warm', label: 'Warm' })
    expect(gunHeatSummary(0.2, false)).toEqual({ state: 'cool', label: 'Ready' })
  })

  test('repair, pilot treatment, transfer and replacement clear stale warnings and summary data', () => {
    const damage = new AircraftDamage('camel-1', 17, { fuelFireChancePerHit: 0 })
    hit(damage, 1, 'engine', 6)
    hit(damage, 10, 'fuel', 2)
    hit(damage, 20, 'pilot', 2)
    let snapshot = damage.getSnapshot()
    expect(snapshot.engineFailed).toBe(true)
    expect(snapshot.leakingFuel).toBe(true)
    expect(damageWarnings(snapshot).map(w => w.key)).toEqual([
      'engine-failed', 'pilot-wounded', 'fuel-leak',
    ])

    // Airframe repair keeps the same wounded pilot; treating the pilot clears the last warning.
    damage.repairAirframe()
    snapshot = damage.getSnapshot()
    expect(snapshot.engineFailed).toBe(false)
    expect(snapshot.leakingFuel).toBe(false)
    expect(damageWarnings(snapshot).map(w => w.key)).toEqual(['pilot-wounded'])
    expect(damagePartSummaries(snapshot).find(part => part.key === 'pilot')).toMatchObject({
      stateLabel: 'Wounded', percentText: '52%',
    })

    // Transferring the pilot carries the injury with the same aircraft-independent condition.
    const replacement = new AircraftDamage('camel-2', 18)
    damage.transferPilotTo(replacement)
    expect(damageWarnings(damage.getSnapshot())).toEqual([])
    expect(damagePartSummaries(damage.getSnapshot()).every(part => part.tier === 'intact')).toBe(true)
    expect(damageWarnings(replacement.getSnapshot()).map(w => w.key)).toEqual(['pilot-wounded'])

    // A healthy replacement/new pilot starts with no stale summary state.
    const newPilotAircraft = new AircraftDamage('camel-3', 19)
    expect(damageWarnings(newPilotAircraft.getSnapshot())).toEqual([])
    expect(damageStatusLabel(newPilotAircraft.getSnapshot())).toBe('Intact')

    // Full service repair resets both airframe and pilot.
    replacement.treatPilot()
    expect(damageWarnings(replacement.getSnapshot())).toEqual([])
    hit(replacement, 40, 'structure', 2)
    expect(damageWarnings(replacement.getSnapshot()).map(w => w.key)).toEqual([])
    expect(damageStatusLabel(replacement.getSnapshot())).toBe('Damaged')
    expect(replacement.serviceRepair(false)).toBe(false)
    expect(replacement.serviceRepair(true)).toBe(true)
    expect(damageStatusLabel(replacement.getSnapshot())).toBe('Intact')
    expect(damageWarnings(replacement.getSnapshot())).toEqual([])
  })
})
