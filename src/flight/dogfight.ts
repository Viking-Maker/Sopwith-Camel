import type { Difficulty } from '../ai/index.ts'
import { STEP_SECONDS } from '../physics/flight.ts'
import type { StorageLike } from '../settings/preferences.ts'
import type { AircraftCondition, AircraftDamageSnapshot, DestructionOutcome } from './damage.ts'

export const DOGFIGHT_DIFFICULTY_STORAGE_KEY = 'sopwith-camel.dogfight-difficulty.v1'
export const DOGFIGHT_OBSERVATION_SECONDS = 4.0
export const DOGFIGHT_INPUT_GUARD_MS = 650

export const DOGFIGHT_DIFFICULTIES: readonly Difficulty[] = ['Recruit', 'Regular', 'Veteran'] as const

export type DogfightPhase = 'preflight' | 'active' | 'observing' | 'report'
export type DogfightOutcome = 'victory' | 'defeat' | 'draw'

export interface DifficultyBrief {
  readonly id: Difficulty
  readonly label: string
  readonly pilotRank: string
  readonly summary: string
}

export const DIFFICULTY_BRIEFS: Readonly<Record<Difficulty, DifficultyBrief>> = {
  Recruit: {
    id: 'Recruit',
    label: 'Recruit',
    pilotRank: 'Novice Flyer',
    summary: 'Slow reactions and wide turns. Ideal for your first sortie.',
  },
  Regular: {
    id: 'Regular',
    label: 'Regular',
    pilotRank: 'Squadron Pilot',
    summary: 'Steady pursuit, evasive banking and disciplined gunnery.',
  },
  Veteran: {
    id: 'Veteran',
    label: 'Veteran',
    pilotRank: 'Staffel Ace',
    summary: 'Aggressive lead shooting and sharp energy management.',
  },
}

export function isValidDifficulty(value: unknown): value is Difficulty {
  return value === 'Recruit' || value === 'Regular' || value === 'Veteran'
}

function resolveStorage(): StorageLike | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    // Blocked or private browsing storage falls back cleanly.
  }
  return undefined
}

export function loadSavedDogfightDifficulty(storage: StorageLike | undefined = resolveStorage()): Difficulty {
  if (!storage) return 'Regular'
  try {
    const saved = storage.getItem(DOGFIGHT_DIFFICULTY_STORAGE_KEY)
    if (isValidDifficulty(saved)) return saved
  } catch {
    // Fall back to default difficulty.
  }
  return 'Regular'
}

export function saveDogfightDifficulty(
  difficulty: Difficulty,
  storage: StorageLike | undefined = resolveStorage(),
): boolean {
  if (!storage) return false
  try {
    storage.setItem(DOGFIGHT_DIFFICULTY_STORAGE_KEY, difficulty)
    return true
  } catch {
    return false
  }
}

export function resolveInitialDogfightDifficulty(
  urlParam: string | null,
  storage: StorageLike | undefined = resolveStorage(),
): Difficulty {
  if (isValidDifficulty(urlParam)) {
    saveDogfightDifficulty(urlParam, storage)
    return urlParam
  }
  return loadSavedDogfightDifficulty(storage)
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function formatPercent(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0
  return Math.max(0, Math.min(100, Math.round(ratio * 100)))
}

export function describePilotCondition(pilotRatio: number, outcome: DestructionOutcome): string {
  if (outcome === 'uncontrolled-descent' || pilotRatio <= 0) return 'Incapacitated'
  if (pilotRatio < 0.35) return 'Severely Wounded'
  if (pilotRatio < 0.72) return 'Wounded'
  if (pilotRatio < 1) return 'Lightly Injured'
  return 'Uninjured'
}

export function describeAircraftCondition(snap: AircraftDamageSnapshot): string {
  if (snap.outcome === 'forced-landing') return 'Forced Landing (Damaged)'
  if (snap.outcome === 'burning') return 'Lost in Flames'
  if (snap.outcome === 'structural-failure') return 'Structural Breakup'
  if (snap.outcome === 'ground-impact') return 'Destroyed on Impact'
  if (snap.outcome === 'uncontrolled-descent') return 'Lost (Pilot Down)'
  if (snap.onFire) return 'On Fire'
  if (snap.engineFailed) return 'Engine Failed (Gliding)'
  if (snap.smokeLevel === 'heavy') return 'Heavily Damaged'
  const c = snap.condition
  const minPart = Math.min(c.structure, c.engine, c.leftWing, c.rightWing, c.tail, c.fuel, c.guns)
  if (minPart < 0.72) return 'Battle Damaged'
  if (minPart < 1) return 'Lightly Scratched'
  return 'Serviceable'
}

export function describeOutcomeCause(
  outcome: DogfightOutcome,
  playerOutcome: DestructionOutcome,
  enemyOutcome: DestructionOutcome,
): string {
  if (outcome === 'draw') {
    if (enemyOutcome === 'ground-impact' && playerOutcome === 'ground-impact') {
      return 'Both aircraft lost in terrain impact'
    }
    if (enemyOutcome === 'burning' && playerOutcome === 'burning') {
      return 'Both aircraft lost to fuel fires'
    }
    return 'Mutual destruction during engagement'
  }

  if (outcome === 'victory') {
    switch (enemyOutcome) {
      case 'burning':
        return 'Fokker Dr.I destroyed in flames'
      case 'structural-failure':
        return 'Fokker Dr.I suffered structural breakup'
      case 'uncontrolled-descent':
        return 'Enemy pilot incapacitated — uncontrolled descent'
      case 'forced-landing':
        return 'Fokker Dr.I forced down behind lines'
      case 'ground-impact':
      case 'engine-failure':
      case 'none':
        return 'Fokker Dr.I driven down to terrain impact'
    }
  }

  switch (playerOutcome) {
    case 'forced-landing':
      return 'Forced landing following engine failure'
    case 'burning':
      return 'Camel lost to fuel fire'
    case 'structural-failure':
      return 'Camel suffered structural breakup'
    case 'uncontrolled-descent':
      return 'Pilot incapacitated — aircraft lost control'
    case 'ground-impact':
    case 'engine-failure':
    case 'none':
      return 'Camel crashed on terrain impact'
  }
}

export interface DogfightConditionBreakdown {
  readonly structure: number
  readonly engine: number
  readonly wings: number
  readonly tail: number
  readonly fuel: number
  readonly guns: number
  readonly pilot: number
}

export interface DogfightReport {
  readonly outcome: DogfightOutcome
  readonly outcomeLabel: string
  readonly cause: string
  readonly difficulty: Difficulty
  readonly durationSeconds: number
  readonly durationFormatted: string
  readonly roundsFired: number
  readonly hitsLanded: number
  readonly accuracyPercent: number
  readonly hitsReceived: number
  readonly playerAircraftStatus: string
  readonly playerPilotStatus: string
  readonly enemyAircraftStatus: string
  readonly playerOutcome: DestructionOutcome
  readonly enemyOutcome: DestructionOutcome
  readonly playerCondition: DogfightConditionBreakdown
  readonly confirmedAerialVictory: boolean
  readonly aerialVictoryText: string
  readonly stampText: string
  readonly serialNumber: string
}

export interface DogfightEvaluationInput {
  readonly dt: number
  readonly difficulty: Difficulty
  readonly playerDamage: AircraftDamageSnapshot
  readonly enemyDamage: AircraftDamageSnapshot
  readonly playerCrashed: boolean
  readonly enemyCrashed: boolean
  readonly roundsFired: number
  readonly hitsLanded: number
  readonly hitsReceived: number
}

function summarizeCondition(condition: Readonly<AircraftCondition>): DogfightConditionBreakdown {
  return {
    structure: formatPercent(condition.structure),
    engine: formatPercent(condition.engine),
    wings: formatPercent((condition.leftWing + condition.rightWing) * 0.5),
    tail: formatPercent(condition.tail),
    fuel: formatPercent(condition.fuel),
    guns: formatPercent(condition.guns),
    pilot: formatPercent(condition.pilot),
  }
}

export function buildDogfightReport(params: {
  outcome: DogfightOutcome
  difficulty: Difficulty
  durationSeconds: number
  roundsFired: number
  hitsLanded: number
  hitsReceived: number
  playerDamage: AircraftDamageSnapshot
  enemyDamage: AircraftDamageSnapshot
  playerCrashed: boolean
  enemyCrashed: boolean
  sortieIndex: number
}): DogfightReport {
  const {
    outcome,
    difficulty,
    durationSeconds,
    roundsFired,
    hitsLanded,
    hitsReceived,
    playerDamage,
    enemyDamage,
    playerCrashed,
    enemyCrashed,
    sortieIndex,
  } = params

  const effectivePlayerOutcome: DestructionOutcome =
    playerDamage.outcome !== 'none' ? playerDamage.outcome : playerCrashed ? 'ground-impact' : 'none'
  const effectiveEnemyOutcome: DestructionOutcome =
    enemyDamage.outcome !== 'none' ? enemyDamage.outcome : enemyCrashed ? 'ground-impact' : 'none'

  const accuracyPercent = roundsFired > 0
    ? Math.min(100, Math.round((hitsLanded / roundsFired) * 1000) / 10)
    : 0

  const outcomeLabel =
    outcome === 'victory' ? 'Victory' : outcome === 'defeat' ? 'Defeat' : 'Draw'

  const stampText =
    outcome === 'victory'
      ? 'CONFIRMED VICTORY'
      : outcome === 'defeat'
        ? 'SORTIE LOST'
        : 'MUTUAL LOSS'

  const confirmedAerialVictory = outcome === 'victory'
  const aerialVictoryText =
    outcome === 'victory'
      ? '1 Confirmed — Fokker Dr.I (425/17)'
      : outcome === 'draw'
        ? 'Unconfirmed — Both Aircraft Lost'
        : 'None'

  const serialNumber = `RFC-QD-1918-${String(sortieIndex).padStart(4, '0')}`

  return {
    outcome,
    outcomeLabel,
    cause: describeOutcomeCause(outcome, effectivePlayerOutcome, effectiveEnemyOutcome),
    difficulty,
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    roundsFired,
    hitsLanded,
    accuracyPercent,
    hitsReceived,
    playerAircraftStatus: describeAircraftCondition(
      effectivePlayerOutcome !== playerDamage.outcome
        ? { ...playerDamage, outcome: effectivePlayerOutcome, destroyed: true }
        : playerDamage,
    ),
    playerPilotStatus: describePilotCondition(playerDamage.condition.pilot, effectivePlayerOutcome),
    enemyAircraftStatus: describeAircraftCondition(
      effectiveEnemyOutcome !== enemyDamage.outcome
        ? { ...enemyDamage, outcome: effectiveEnemyOutcome, destroyed: true }
        : enemyDamage,
    ),
    playerOutcome: effectivePlayerOutcome,
    enemyOutcome: effectiveEnemyOutcome,
    playerCondition: summarizeCondition(playerDamage.condition),
    confirmedAerialVictory,
    aerialVictoryText,
    stampText,
    serialNumber,
  }
}

/**
 * Pure TypeScript controller for Quick Dogfight mission lifecycle,
 * authoritative outcome detection, simultaneous destruction resolution,
 * 3–5 second post-destruction observation window, and immutable Combat Report generation.
 */
export class DogfightController {
  readonly observationDuration: number
  private currentPhase: DogfightPhase = 'preflight'
  private pendingOutcome: DogfightOutcome | null = null
  private observationElapsed = 0
  private observationAccumulator = 0
  private combatElapsed = 0
  private finalizedReport: DogfightReport | null = null
  private abandonConfirmation = false
  private sortieCounter = 0

  constructor(observationDuration = DOGFIGHT_OBSERVATION_SECONDS) {
    this.observationDuration = Math.max(3, Math.min(5, observationDuration))
  }

  get phase(): DogfightPhase {
    return this.currentPhase
  }

  get outcome(): DogfightOutcome | null {
    return this.finalizedReport?.outcome ?? this.pendingOutcome
  }

  get elapsedSeconds(): number {
    return this.combatElapsed
  }

  get observationProgress(): number {
    if (this.currentPhase !== 'observing') return this.currentPhase === 'report' ? 1 : 0
    return Math.max(0, Math.min(1, this.observationElapsed / this.observationDuration))
  }

  get observationRemaining(): number {
    if (this.currentPhase !== 'observing') return 0
    return Math.max(0, this.observationDuration - this.observationElapsed)
  }

  get report(): DogfightReport | null {
    return this.finalizedReport
  }

  get confirmAbandonOpen(): boolean {
    return this.abandonConfirmation
  }

  startSortie(): void {
    this.sortieCounter += 1
    this.currentPhase = 'active'
    this.pendingOutcome = null
    this.observationElapsed = 0
    this.observationAccumulator = 0
    this.combatElapsed = 0
    this.finalizedReport = null
    this.abandonConfirmation = false
  }

  reset(toPreflight = false): void {
    this.currentPhase = toPreflight ? 'preflight' : 'active'
    if (!toPreflight) this.sortieCounter += 1
    this.pendingOutcome = null
    this.observationElapsed = 0
    this.observationAccumulator = 0
    this.combatElapsed = 0
    this.finalizedReport = null
    this.abandonConfirmation = false
  }

  requestAbandon(): void {
    this.abandonConfirmation = true
  }

  cancelAbandon(): void {
    this.abandonConfirmation = false
  }

  /**
   * Accumulate frame delta time and invoke `onStep` at fixed 60 Hz (`STEP_SECONDS`)
   * while in the post-destruction observation phase. Matches `Flight.advance()` clamping
   * so 30, 60, and 120 FPS execute the exact same discrete simulation steps.
   */
  advanceObservation(dt: number, onStep: () => void): number {
    if (this.currentPhase !== 'observing') {
      this.observationAccumulator = 0
      return 0
    }
    const clamped = Number.isFinite(dt) ? Math.max(0, Math.min(0.2, dt)) : 0
    this.observationAccumulator += clamped
    let steps = 0
    while (this.observationAccumulator + 1e-12 >= STEP_SECONDS) {
      this.observationAccumulator = Math.max(0, this.observationAccumulator - STEP_SECONDS)
      onStep()
      steps += 1
      if (this.currentPhase !== 'observing') {
        this.observationAccumulator = 0
        break
      }
    }
    return steps
  }

  /**
   * Evaluate authoritative damage and flight states once per fixed step or frame.
   * Engine failure alone never ends the dogfight — damaged aircraft may glide and recover.
   * Once an outcome triggers, a 4-second observation window runs; simultaneous destruction
   * within that window resolves to a Draw. Report is generated strictly once.
   */
  evaluate(input: DogfightEvaluationInput): DogfightPhase {
    if (this.currentPhase === 'preflight' || this.currentPhase === 'report') {
      return this.currentPhase
    }

    const dt = Math.max(0, input.dt)
    const playerDown = input.playerDamage.destroyed || input.playerCrashed
    const enemyDown = input.enemyDamage.destroyed || input.enemyCrashed

    if (this.currentPhase === 'active') {
      this.combatElapsed += dt
      if (playerDown && enemyDown) {
        this.pendingOutcome = 'draw'
        this.currentPhase = 'observing'
        this.observationElapsed = 0
      } else if (enemyDown) {
        this.pendingOutcome = 'victory'
        this.currentPhase = 'observing'
        this.observationElapsed = 0
      } else if (playerDown) {
        this.pendingOutcome = 'defeat'
        this.currentPhase = 'observing'
        this.observationElapsed = 0
      }
      return this.currentPhase
    }

    // phase === 'observing'
    if (playerDown && enemyDown) {
      this.pendingOutcome = 'draw'
    } else if (this.pendingOutcome === 'victory' && playerDown) {
      this.pendingOutcome = 'draw'
    } else if (this.pendingOutcome === 'defeat' && enemyDown) {
      this.pendingOutcome = 'draw'
    }

    this.observationElapsed += dt
    if (this.observationElapsed + 1e-9 >= this.observationDuration) {
      this.finalizedReport = buildDogfightReport({
        outcome: this.pendingOutcome ?? 'draw',
        difficulty: input.difficulty,
        durationSeconds: this.combatElapsed,
        roundsFired: input.roundsFired,
        hitsLanded: input.hitsLanded,
        hitsReceived: input.hitsReceived,
        playerDamage: input.playerDamage,
        enemyDamage: input.enemyDamage,
        playerCrashed: input.playerCrashed,
        enemyCrashed: input.enemyCrashed,
        sortieIndex: Math.max(1, this.sortieCounter),
      })
      this.currentPhase = 'report'
    }
    return this.currentPhase
  }
}

/**
 * Prevents held buttons or keys from accidentally confirming preflight launch or
 * replaying immediately when a screen opens. Requires both `guardMs` to elapse AND
 * all confirm inputs to be released at least once after `arm()`.
 */
export class HeldInputGuard {
  private armedAtMs = 0
  private released = false

  constructor(private readonly guardMs = DOGFIGHT_INPUT_GUARD_MS) {}

  arm(nowMs: number, currentlyHeld: boolean): void {
    this.armedAtMs = nowMs
    this.released = !currentlyHeld
  }

  allow(nowMs: number, currentlyHeld: boolean): boolean {
    if (!currentlyHeld) {
      this.released = true
      return false
    }
    if (!this.released) return false
    return nowMs - this.armedAtMs >= this.guardMs
  }
}
