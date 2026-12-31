import { hudPresets, type HudOptions } from './hud'
import type { PreferencesStore } from './preferences'
import './hud.css'

const labels = {
  targetingAssistance: 'Targeting assistance · chase sight',
  leadIndicator: 'Lead indicator',
  enemyIdentification: 'Enemy identification',
  directionalArrows: 'Directional arrows',
  flightInstruments: 'Flight instruments',
  damagePanel: 'Damage panel',
} satisfies Record<keyof HudOptions, string>

export function createHudControls(store: PreferencesStore) {
  const group = document.createElement('fieldset')
  group.className = 'hud-options'
  group.innerHTML = '<legend>Flight HUD</legend><div class="hud-presets"></div>'
  const presets = group.querySelector('div')!
  const keys = Object.keys(labels) as (keyof HudOptions)[]
  const refresh: ((settings: HudOptions) => void)[] = []

  function sync() {
    const settings = store.get()
    for (const update of refresh) update(settings)
    group.querySelector('legend')!.textContent = presets.querySelector('[aria-pressed=true]')
      ? 'Flight HUD' : 'Flight HUD · Custom'
  }

  function button(container: HTMLElement, change: () => Partial<HudOptions>) {
    const control = document.createElement('button')
    control.type = 'button'
    control.onclick = () => {
      store.update(change())
      sync()
    }
    container.append(control)
    return control
  }

  for (const [name, options] of Object.entries(hudPresets)) {
    const preset = button(presets, () => options)
    preset.textContent = name
    refresh.push(settings => {
      preset.setAttribute('aria-pressed', String(keys.every(key => settings[key] === options[key])))
    })
  }

  for (const key of keys) {
    const row = button(group, () => {
      const value = store.get()[key]
      if (typeof value === 'boolean') return { [key]: !value }
      return { enemyIdentification: value === 'Fade' ? 'Full' : value === 'Full' ? 'Off' : 'Fade' }
    })
    row.textContent = labels[key]
    const indicator = document.createElement('strong')
    row.append(indicator)
    refresh.push(settings => {
      const value = settings[key]
      indicator.textContent = typeof value === 'boolean' ? (value ? 'On' : 'Off') : value
    })
  }
  sync()
  return { group, sync }
}
