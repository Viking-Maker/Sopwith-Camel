import { sopwithCamel, type AircraftConfig } from '../physics/flight'

export const fokkerDrI: AircraftConfig = {
  ...sopwithCamel, drag: 0.0031, stallSpeed: 15, rollRate: 2.9,
  pitchRate: 1.5, turnAssist: 1.12, turnDrag: 0.16,
}

const common = {
  attackCos: 0.92, exitCos: 0.8, exitRangeFactor: 1.15, threatCos: -0.4,
  maxBreak: 5, extraClearance: 25, extraSpeed: 6, lookAhead: 3,
  turnThrottle: 0.28, turnAngle: 0.4, maxLead: 3, headingGain: 4,
  bankGain: 1.6, rollDamping: 0.18, pitchGain: 2.6,
  minimum: 0.6, clearance: 55, speedMargin: 6, boundaryMargin: 300,
  separation: 230, breakRange: 65, threatRange: 320, evadeSeconds: 2,
  heatLimit: 0.78, cone: 0.045, slew: 3, maxBank: 1.12,
}

export const presets = {
  Recruit: {
    ...common, reaction: 0.65, interval: 0.3, aimError: 0.055, sight: 950,
    memory: 4, aggression: 0.48, evasion: 0.12, range: 320, burst: 0.38, rest: 1.5,
  },
  Regular: {
    ...common, reaction: 0.35, interval: 0.18, aimError: 0.024, sight: 1250,
    memory: 6, aggression: 0.75, evasion: 0.32, range: 430, burst: 0.58, rest: 1,
  },
  Veteran: {
    ...common, reaction: 0.16, interval: 0.1, aimError: 0.009, sight: 1550,
    memory: 8, aggression: 0.95, evasion: 0.55, range: 500, burst: 0.72, rest: 0.8,
  },
}

export type Difficulty = keyof typeof presets
export type PilotTuning = typeof presets.Regular
