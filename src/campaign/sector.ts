import type { Campaign, MissionResult } from './campaign'
import type { Mission, Objective } from './orders'

export const sectorRules = {
  patrol: { completed: 1, failed: -1, withdrawn: -1 },
  intercept: { completed: 5, failed: -4, withdrawn: -1 },
  defence: { completed: 15, failed: -15, withdrawn: -1 },
  recon: { completed: 3, failed: -2, withdrawn: -1 },
  escort: { completed: 8, failed: -6, withdrawn: -1 },
  metresPerStage: 75,
  maxStage: 2,
} as const

export interface SectorTurn {
  readonly missionId: string
  readonly mission: Mission
  readonly objective: Objective
  readonly failureReason?: string
  readonly startControl: number
  readonly endControl: number
  readonly controlChangeRequested: number
  readonly enemySupply: 'delivered' | 'denied' | 'unchanged'
  readonly startStage: number
  readonly endStage: number
  readonly emergencySerial?: string
}

export function sectorSummary(c: Campaign) {
  const last = c.sectorTurns?.[c.sectorTurns.length - 1]
  const control = c.battlefield.control
  return {
    control, last,
    balance: control < 35 ? 'central' : control > 65 ? 'allied' : 'contested',
    enemyAdvanceMetres: (last?.endStage ?? 0) * sectorRules.metresPerStage,
  } as const
}

export function enemyRecovery(startStage: number, objective: Objective) {
  const step = objective === 'failed' ? 1 : objective === 'completed' ? -1 : 0
  return {
    enemySupply: step > 0 ? 'delivered' : step < 0 ? 'denied' : 'unchanged',
    endStage: Math.max(0, Math.min(sectorRules.maxStage, startStage + step)),
  } as const
}

export function sectorTurn(c: Campaign, { id, mission, objective, failureReason }: MissionResult, emergencySerial?: string): SectorTurn {
  const { control, last } = sectorSummary(c)
  const startStage = last?.endStage ?? 0
  const change = sectorRules[mission][objective]
  return {
    missionId: id, mission, objective, failureReason, startControl: control, controlChangeRequested: change,
    endControl: Math.max(0, Math.min(100, control + change)),
    startStage, ...enemyRecovery(startStage, objective),
    emergencySerial,
  }
}
