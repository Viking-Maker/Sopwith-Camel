import type { AircraftDamageSnapshot } from './damage'

export type DamagePartKey = keyof AircraftDamageSnapshot['condition']
export type DamageTier = 'intact' | 'damaged' | 'critical' | 'lost'
export type DamageWarningKey =
  | 'fire'
  | 'engine-failed'
  | 'pilot-incapacitated'
  | 'pilot-critical'
  | 'pilot-wounded'
  | 'fuel-leak'
  | 'guns-disabled'

export const DAMAGE_PART_ORDER: readonly DamagePartKey[] = [
  'structure', 'engine', 'leftWing', 'rightWing', 'tail', 'fuel', 'guns', 'pilot',
]

export const DAMAGE_PART_LABELS: Readonly<Record<DamagePartKey, string>> = {
  structure: 'Structure',
  engine: 'Engine',
  leftWing: 'Left wing',
  rightWing: 'Right wing',
  tail: 'Tail',
  fuel: 'Fuel',
  guns: 'Guns',
  pilot: 'Pilot',
}

export interface DamageWarning {
  readonly key: DamageWarningKey
  readonly label: string
  readonly severity: 'warning' | 'critical'
}

export interface DamageWarningOptions {
  /** Overall status already shown by an optional Arcade damage panel; avoids matching text twice. */
  readonly panelStatus?: string
}

export interface GunHeatSummary {
  readonly state: 'cool' | 'warm' | 'hot' | 'overheated' | 'cooling'
  readonly label: string
}

export interface ConditionPartSummary {
  readonly key: DamagePartKey
  readonly label: string
  readonly tier: DamageTier
  readonly stateLabel: string
  readonly percent: number
  readonly percentText: string
}

export const DAMAGE_PART_THRESHOLDS = Object.freeze({ critical: 0.35, damaged: 0.72 })

export function damagePartTier(condition: number, lost = false): DamageTier {
  if (lost) return 'lost'
  if (condition < DAMAGE_PART_THRESHOLDS.critical) return 'critical'
  if (condition < DAMAGE_PART_THRESHOLDS.damaged) return 'damaged'
  return 'intact'
}

export function formatConditionPercent(condition: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(condition) ? condition : 1))
  if (clamped < 1 && Math.round(clamped * 100) === 100) return '<100%'
  return `${Math.round(clamped * 100)}%`
}

export function isDamageSnapshotDamaged(snapshot: AircraftDamageSnapshot): boolean {
  if (snapshot.destroyed || snapshot.onFire || snapshot.leakingFuel || snapshot.engineFailed) {
    return true
  }
  return DAMAGE_PART_ORDER.some(part => snapshot.condition[part] < 1)
}

/** Same priority order as the original permanent panel status label. */
export function damageStatusLabel(snapshot: AircraftDamageSnapshot): string {
  if (snapshot.destroyed) return 'Down'
  if (snapshot.onFire) return 'On fire'
  if (snapshot.engineFailed) return 'Engine out'
  if (snapshot.smokeLevel === 'heavy') return 'Critical'
  return isDamageSnapshotDamaged(snapshot) ? 'Damaged' : 'Intact'
}

/**
 * Concise safety warnings, separate from gun overheating. Leak and fire never duplicate.
 * When the optional Arcade panel is visible, matching status text is not repeated.
 */
export function damageWarnings(snapshot: AircraftDamageSnapshot, options: DamageWarningOptions = {}): DamageWarning[] {
  const warnings: DamageWarning[] = []
  const panel = options.panelStatus
  if (snapshot.onFire && panel !== 'On fire') {
    warnings.push({ key: 'fire', label: 'Fire', severity: 'critical' })
  }
  if (snapshot.engineFailed && !snapshot.destroyed && panel !== 'Engine out') {
    warnings.push({ key: 'engine-failed', label: 'Engine failed', severity: 'critical' })
  }
  const pilot = snapshot.condition.pilot
  if (pilot <= 0) {
    warnings.push({ key: 'pilot-incapacitated', label: 'Pilot incapacitated', severity: 'critical' })
  } else if (pilot < DAMAGE_PART_THRESHOLDS.critical) {
    warnings.push({ key: 'pilot-critical', label: 'Pilot critical', severity: 'critical' })
  } else if (pilot < DAMAGE_PART_THRESHOLDS.damaged) {
    warnings.push({ key: 'pilot-wounded', label: 'Pilot wounded', severity: 'warning' })
  }
  if (snapshot.leakingFuel && !snapshot.onFire && !snapshot.destroyed) {
    warnings.push({ key: 'fuel-leak', label: 'Fuel leak', severity: 'warning' })
  }
  if (!snapshot.destroyed && snapshot.condition.guns <= 0) {
    warnings.push({ key: 'guns-disabled', label: 'Guns disabled', severity: 'critical' })
  }
  return warnings
}

export function damagePartSummaries(snapshot: AircraftDamageSnapshot): ConditionPartSummary[] {
  return DAMAGE_PART_ORDER.map(key => {
    const condition = snapshot.condition[key]
    const lost = (key === 'leftWing' && snapshot.wingDetached === 'left')
      || (key === 'rightWing' && snapshot.wingDetached === 'right')
    const tier = damagePartTier(condition, lost)
    const stateLabel = key === 'pilot'
      ? condition <= 0 ? 'Incapacitated'
        : tier === 'critical' ? 'Critical'
          : tier === 'damaged' ? 'Wounded'
            : 'Uninjured'
      : tier === 'intact' ? 'Intact'
        : tier === 'damaged' ? 'Damaged'
          : tier === 'critical' ? 'Critical'
            : 'Lost'
    return {
      key,
      label: DAMAGE_PART_LABELS[key],
      tier,
      stateLabel,
      percent: Math.round(Math.max(0, Math.min(1, condition)) * 100),
      percentText: formatConditionPercent(condition),
    }
  })
}

/** Gun heat is a firing-cycle state, deliberately separate from gun damage condition. */
export function gunHeatSummary(heat: number, overheated: boolean): GunHeatSummary {
  const clamped = Math.max(0, Math.min(1, heat))
  if (overheated) {
    return clamped < 0.72
      ? { state: 'cooling', label: 'Cooling' }
      : { state: 'overheated', label: 'Overheat' }
  }
  if (clamped >= 0.75) return { state: 'hot', label: 'Hot' }
  if (clamped >= 0.4) return { state: 'warm', label: 'Warm' }
  return { state: 'cool', label: 'Ready' }
}

export function neutralDamageSnapshot(aircraftId = 'player'): AircraftDamageSnapshot {
  return {
    aircraftId,
    condition: {
      structure: 1, engine: 1, leftWing: 1, rightWing: 1, tail: 1, fuel: 1, guns: 1, pilot: 1,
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
  }
}
