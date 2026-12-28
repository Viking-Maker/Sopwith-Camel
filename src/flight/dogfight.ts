import { DOGFIGHT_DIFFICULTY_STORAGE_KEY } from '../settings/preferences'
import type { Difficulty } from '../ai/index.ts'
import { STEP_SECONDS } from '../physics/flight.ts'
import type { StorageLike } from '../settings/preferences.ts'
import type { AircraftCondition, AircraftDamageSnapshot, DestructionOutcome } from './damage.ts'

export { DOGFIGHT_DIFFICULTY_STORAGE_KEY }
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

type ReportCondition = Readonly<Record<keyof AircraftCondition, number | null>>

export interface DogfightAircraftReport {
  readonly condition: ReportCondition
  readonly status: string
  readonly pilotStatus: string
  readonly outcome: DestructionOutcome
  readonly lossCause: string | null
}

const lossCauses = {
  'burning': 'Fuel fire',
  'structural-failure': 'Structural breakup',
  'uncontrolled-descent': 'Uncontrolled descent after pilot incapacitation',
  'forced-landing': 'Forced landing',
  'ground-impact': 'Terrain impact',
  'engine-failure': 'Engine failure',
} satisfies Record<Exclude<DestructionOutcome, 'none'>, string>

function describePilotCondition(pilotRatio: number | null, outcome: DestructionOutcome): string {
  if (outcome === 'uncontrolled-descent' || pilotRatio === 0) return 'Incapacitated'
  if (pilotRatio === null) return 'Unknown'
  if (pilotRatio < 0.35) return 'Severely Wounded'
  if (pilotRatio < 0.72) return 'Wounded'
  if (pilotRatio < 1) return 'Lightly Injured'
  return 'Uninjured'
}

function summarizeAircraft(snapshot: AircraftDamageSnapshot, crashed: boolean): DogfightAircraftReport {
  const { condition: final, destroyed, engineFailed, onFire, smokeLevel } = snapshot
  const condition = Object.freeze({
    structure: knownCondition(final.structure),
    engine: knownCondition(final.engine),
    leftWing: knownCondition(final.leftWing),
    rightWing: knownCondition(final.rightWing),
    tail: knownCondition(final.tail),
    fuel: knownCondition(final.fuel),
    guns: knownCondition(final.guns),
    pilot: knownCondition(final.pilot),
  })
  const outcome = crashed && (snapshot.outcome === 'none' || snapshot.outcome === 'engine-failure')
    ? 'ground-impact'
    : snapshot.outcome
  const lost = destroyed || crashed
  const recordedCause = outcome === 'none' ? undefined : lossCauses[outcome]
  const lossCause = lost ? (recordedCause ?? 'Unknown') : null
  const { pilot, ...components } = condition
  const componentValues = Object.values(components)
  const status = lost ? 'Lost'
    : onFire ? 'On Fire'
    : engineFailed ? 'Engine Failed (Gliding)'
    : smokeLevel === 'heavy' ? 'Heavily Damaged'
    : componentValues.some(value => value !== null && value < 0.72) ? 'Battle Damaged'
    : componentValues.some(value => value !== null && value < 1) ? 'Lightly Scratched'
    : componentValues.includes(null) ? 'Unknown'
    : 'Serviceable'
  return Object.freeze({
    condition,
    status,
    pilotStatus: describePilotCondition(pilot, outcome),
    outcome,
    lossCause,
  })
}

function knownCondition(value: number): number | null {
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null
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
  readonly playerAircraft: DogfightAircraftReport
  readonly enemyAircraft: DogfightAircraftReport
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

  const playerAircraft = summarizeAircraft(playerDamage, playerCrashed)
  const enemyAircraft = summarizeAircraft(enemyDamage, enemyCrashed)
  const cause = outcome === 'victory'
    ? `Fokker Dr.I lost · ${enemyAircraft.lossCause ?? 'Unknown'}`
    : outcome === 'defeat'
      ? `Sopwith Camel lost · ${playerAircraft.lossCause ?? 'Unknown'}`
      : 'Both aircraft lost during the engagement'

  // Terrain impact alone cannot establish an aerial victory, even if hits were scored.
  const confirmedAerialVictory = outcome === 'victory' && (
    enemyAircraft.outcome === 'structural-failure' || enemyAircraft.outcome === 'burning'
    || enemyAircraft.outcome === 'uncontrolled-descent'
  )

  const accuracyPercent = roundsFired > 0
    ? Math.min(100, Math.round((hitsLanded / roundsFired) * 1000) / 10)
    : 0

  const outcomeLabel =
    outcome === 'victory' ? 'Victory' : outcome === 'defeat' ? 'Defeat' : 'Draw'

  const stampText =
    outcome === 'victory'
      ? (confirmedAerialVictory ? 'CONFIRMED VICTORY' : 'SORTIE WON')
      : outcome === 'defeat'
        ? 'SORTIE LOST'
        : 'MUTUAL LOSS'

  const aerialVictoryText =
    confirmedAerialVictory
      ? '1 Confirmed — Fokker Dr.I (425/17)'
      : outcome === 'draw'
        ? 'Unconfirmed — Both Aircraft Lost'
        : 'None'

  const serialNumber = `RFC-QD-1918-${String(sortieIndex).padStart(4, '0')}`

  return Object.freeze({
    outcome,
    outcomeLabel,
    cause,
    difficulty,
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    roundsFired,
    hitsLanded,
    accuracyPercent,
    hitsReceived,
    playerAircraft,
    enemyAircraft,
    confirmedAerialVictory,
    aerialVictoryText,
    stampText,
    serialNumber,
  })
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

  showTeamReport() {
    this.currentPhase = 'report'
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
