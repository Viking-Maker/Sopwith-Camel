export interface HudOptions {
  targetingAssistance: boolean
  leadIndicator: boolean
  enemyIdentification: 'Full' | 'Fade' | 'Off'
  directionalArrows: boolean
  flightInstruments: boolean
}

const standard: HudOptions = {
  targetingAssistance: true,
  leadIndicator: true,
  enemyIdentification: 'Fade',
  directionalArrows: true,
  flightInstruments: true,
}

export const hudPresets = {
  Arcade: { ...standard, enemyIdentification: 'Full' },
  Standard: standard,
  Immersive: {
    targetingAssistance: false,
    leadIndicator: false,
    enemyIdentification: 'Off',
    directionalArrows: false,
    flightInstruments: false,
  },
} as const satisfies Record<string, HudOptions>

export function sanitizeHud(data: Record<string, unknown>, fallback: HudOptions): HudOptions {
  const flag = (key: Exclude<keyof HudOptions, 'enemyIdentification'>) =>
    typeof data[key] === 'boolean' ? data[key] : fallback[key]
  const id = data.enemyIdentification
  return {
    targetingAssistance: flag('targetingAssistance'),
    leadIndicator: flag('leadIndicator'),
    enemyIdentification: id === 'Full' || id === 'Fade' || id === 'Off' ? id : fallback.enemyIdentification,
    directionalArrows: flag('directionalArrows'),
    flightInstruments: flag('flightInstruments'),
  }
}
