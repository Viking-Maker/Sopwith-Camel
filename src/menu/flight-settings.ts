import type { PreferencesStore } from '../settings/preferences'

/** Button pairs keep each adjustment reachable with D-pad and A. */
export function addFlightSettings(list: HTMLElement, preferences: PreferencesStore) {
  const refresh: (() => void)[] = []
  function row(label: string) {
    const row = document.createElement('div')
    row.className = 'setting-row'
    const title = document.createElement('span')
    title.className = 'setting-label'
    title.textContent = label
    row.append(title)
    list.append(row)
    return row
  }

  function choice(
    key: 'difficulty' | 'contactDifficulty' | 'cameraMode' | 'chaseDistance' | 'leveling' | 'landingAid' | 'showFps' | 'injuryEffects',
    label: string, values: readonly (string | number | boolean)[], names = values.map(String),
  ) {
    const button = document.createElement('button')
    button.className = 'setting-toggle'
    button.dataset.setting = key
    const index = () => values.indexOf(preferences.get()[key])
    button.onclick = () => preferences.update({ [key]: values[(index() + 1) % values.length] })
    refresh.push(() => {
      button.textContent = names[index()]!
      button.setAttribute('aria-label', label + ' ' + button.textContent)
    })
    row(label).append(button)
  }

  function scale(key: 'effectsVolume' | 'deadZone' | 'sensitivity', label: string, min: number, max: number, step: number) {
    const controls = document.createElement('div')
    controls.className = 'volume-row'
    const value = document.createElement('span')
    value.className = 'volume-value'
    function adjust(delta: number) {
      const button = document.createElement('button')
      button.className = 'volume-step'
      button.textContent = delta > 0 ? '+' : '−'
      button.setAttribute('aria-label', (delta > 0 ? 'Increase ' : 'Decrease ') + label)
      button.onclick = () => preferences.update({ [key]: Math.max(min, Math.min(max, preferences.get()[key] + delta)) })
      return button
    }
    controls.append(adjust(-step), value, adjust(step))
    refresh.push(() => { value.textContent = Math.round(preferences.get()[key] * 100) + '%' })
    row(label).append(controls)
  }

  scale('effectsVolume', 'Effects volume', 0, 1, 0.05)
  choice('cameraMode', 'Camera', ['chase', 'cockpit'])
  choice('chaseDistance', 'Chase distance', [0, 1, 2], ['Normal', 'Far', 'Near'])
  choice('injuryEffects', 'Injury effects', ['Full', 'Reduced', 'Off'])
  const pilots = ['Recruit', 'Regular', 'Veteran']
  choice('difficulty', 'Quick Dogfight pilot', pilots)
  choice('contactDifficulty', 'First Contact pilot', pilots)
  scale('deadZone', 'Dead zone', 0, 0.4, 0.02)
  scale('sensitivity', 'Sensitivity', 0.5, 2, 0.1)
  choice('leveling', 'Leveling', [true, false], ['On', 'Off'])
  choice('landingAid', 'Landing aid', [true, false], ['On', 'Off'])
  choice('showFps', 'Show FPS', [true, false], ['On', 'Off'])
  return () => refresh.forEach(update => update())
}
