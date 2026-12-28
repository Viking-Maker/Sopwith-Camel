import { campaignPanel } from '../campaign/panel'
import { addFlightSettings } from './flight-settings'
import { createHudControls } from '../settings/hud-controls'
import type { ScreenMusicController, ScreenMusicState } from '../audio/tracks.ts'
import type { GraphicsQuality, PreferencesStore } from '../settings/preferences.ts'
import {
  FREE_FLIGHT_SUBMENU_ITEMS,
  MAIN_MENU_PRIMARY_ITEMS,
  MAIN_MENU_SECONDARY_ITEMS,
  type MenuItemSpec,
  type MenuPanelId,
} from './menu-data.ts'

export interface MenuUiOptions {
  readonly primaryNav: HTMLElement
  readonly secondaryNav: HTMLElement
  readonly panelLayer: HTMLElement
  readonly musicButton: HTMLButtonElement
  readonly musicLabel: HTMLElement
  readonly preferences: PreferencesStore
  readonly music: ScreenMusicController
  readonly buildId: string
  readonly onPanelChange?: (open: boolean) => void
  readonly onPreferencesChanged?: () => void
}

export interface MenuUiController {
  openPanel(panel: MenuPanelId, focusFirst?: boolean): void
  getActivePanel(): MenuPanelId
  getFocusableElements(): HTMLElement[]
  goBack(): boolean
  syncMusicLabel(state?: ScreenMusicState): void
  dispose(): void
}

function createMenuControl(
  item: MenuItemSpec,
  onOpenPanel: (panel: MenuPanelId) => void,
  onUserActivate: () => void,
): HTMLAnchorElement | HTMLButtonElement {
  const isSecondary = item.tier === 'secondary'
  const className = isSecondary ? 'menu-item-secondary' : 'menu-item'

  if (item.action.kind === 'route') {
    const link = document.createElement('a')
    link.className = className
    link.href = item.action.href
    link.dataset.menuId = item.id
    if (isSecondary) {
      link.textContent = item.label
    } else {
      link.innerHTML = `
        <span class="menu-item-label">${item.label}</span>
        ${item.subtitle ? `<span class="menu-item-sub">${item.subtitle}</span>` : ''}
      `
    }
    link.addEventListener('click', () => {
      onUserActivate()
    })
    return link
  }

  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.dataset.menuId = item.id
  if (isSecondary) {
    button.textContent = item.label
  } else {
    button.innerHTML = `
      <span class="menu-item-label">${item.label}</span>
      ${item.subtitle ? `<span class="menu-item-sub">${item.subtitle}</span>` : ''}
    `
  }
  const targetPanel = item.action.panel
  button.addEventListener('click', () => {
    onUserActivate()
    onOpenPanel(targetPanel)
  })
  return button
}

export function createMenuUi(options: MenuUiOptions): MenuUiController {
  const {
    primaryNav,
    secondaryNav,
    panelLayer,
    musicButton,
    musicLabel,
    preferences,
    music,
    buildId,
    onPreferencesChanged,
  } = options

  let campaign: ReturnType<typeof campaignPanel> | undefined
  let activePanel: MenuPanelId = 'root'
  let syncSettings: (() => void) | undefined
  let lastTriggerId: string | undefined

  // Audio activation stays explicit (music pill, M key, or Settings Music toggle)
  // so clicking straight into Free Flight / Hangar / World never downloads unused MP3s.
  const triggerActivate = () => {}

  const syncMusicLabel = (state: ScreenMusicState = music.state) => {
    const prefs = preferences.get()
    musicButton.setAttribute('aria-pressed', String(prefs.musicEnabled))
    if (!prefs.musicEnabled || state === 'muted') {
      musicLabel.textContent = 'Music Muted'
    } else if (state === 'blocked') {
      musicLabel.textContent = 'Music Unavailable · Retry'
    } else if (state === 'playing') {
      musicLabel.textContent = 'Music On · Mute (M)'
    } else {
      musicLabel.textContent = 'Press A / Tap · Enable Music'
    }
  }

  const unsubMusic = music.onStateChange(syncMusicLabel)
  const unsubPrefs = preferences.subscribe(() => {
    syncMusicLabel()
    syncSettings?.()
    onPreferencesChanged?.()
  })

  const handleMusicClick = () => {
    if (!preferences.get().musicEnabled) {
      music.setEnabled(true)
      music.activate()
      syncMusicLabel()
      return
    }
    if (music.state === 'idle' || music.state === 'blocked') {
      music.activate()
    } else {
      music.toggleMute()
    }
    syncMusicLabel()
  }
  musicButton.addEventListener('click', handleMusicClick)

  function renderRootNav(): void {
    primaryNav.innerHTML = ''
    secondaryNav.innerHTML = ''
    for (const item of MAIN_MENU_PRIMARY_ITEMS) {
      const el = createMenuControl(item, panel => openPanel(panel, true), triggerActivate)
      primaryNav.appendChild(el)
    }
    for (const item of MAIN_MENU_SECONDARY_ITEMS) {
      const el = createMenuControl(item, panel => openPanel(panel, true), triggerActivate)
      secondaryNav.appendChild(el)
    }
  }

  function renderFreeFlightPanel(): HTMLElement {
    const panel = document.createElement('div')
    panel.className = 'dispatch-panel'
    panel.setAttribute('role', 'region')
    panel.setAttribute('aria-label', 'Free Flight Launch Options')
    panel.innerHTML = `
      <div class="dispatch-header">
        <h2>Free Flight</h2>
        <span class="dispatch-kicker">Vert Galant</span>
      </div>
    `
    const list = document.createElement('div')
    list.className = 'submenu-list'
    for (const item of FREE_FLIGHT_SUBMENU_ITEMS) {
      const control = createMenuControl(item, target => openPanel(target, true), triggerActivate)
      list.appendChild(control)
    }
    panel.appendChild(list)
    return panel
  }

  function renderSettingsPanel(): HTMLElement {
    const panel = document.createElement('div')
    panel.className = 'dispatch-panel'
    panel.setAttribute('role', 'region')
    panel.setAttribute('aria-label', 'Settings')

    const header = document.createElement('div')
    header.className = 'dispatch-header'
    header.innerHTML = `
      <h2>Settings</h2>
      <span class="dispatch-kicker">${preferences.storageAvailable ? 'Saved Locally' : 'Session Only'}</span>
    `
    panel.appendChild(header)

    const list = document.createElement('div')
    list.className = 'settings-list'

    // 1. Music Enabled
    const musicRow = document.createElement('div')
    musicRow.className = 'setting-row'
    musicRow.innerHTML = `
      <div class="setting-meta">
        <span class="setting-label">Music Enabled</span>
        <span class="setting-desc">Original themes in menus and flight</span>
      </div>
    `
    const musicToggle = document.createElement('button')
    musicToggle.type = 'button'
    musicToggle.className = 'setting-toggle'
    musicToggle.dataset.setting = 'music-enabled'
    const updateMusicToggle = () => {
      const prefs = preferences.get()
      musicToggle.setAttribute('aria-pressed', String(prefs.musicEnabled))
      musicToggle.textContent = !prefs.musicEnabled ? 'Off' : prefs.musicRequested ? 'On' : 'Ready'
    }
    updateMusicToggle()
    musicToggle.addEventListener('click', () => {
      const next = !preferences.get().musicEnabled
      preferences.update({ musicEnabled: next, musicRequested: next })
      if (next) music.activate()
      updateMusicToggle()
    })
    musicRow.appendChild(musicToggle)
    list.appendChild(musicRow)

    // 2. Music Volume
    const volRow = document.createElement('div')
    volRow.className = 'setting-row setting-row-column'
    volRow.innerHTML = `
      <div class="setting-meta">
        <span class="setting-label">Music Volume</span>
        <span class="setting-desc">Music level across all screens</span>
      </div>
    `
    const volControls = document.createElement('div')
    volControls.className = 'volume-row'
    const volDown = document.createElement('button')
    volDown.type = 'button'
    volDown.className = 'volume-step'
    volDown.setAttribute('aria-label', 'Decrease music volume')
    volDown.textContent = '−'
    const volSlider = document.createElement('input')
    volSlider.type = 'range'
    volSlider.className = 'volume-slider'
    volSlider.min = '0'
    volSlider.max = '100'
    volSlider.step = '5'
    volSlider.setAttribute('aria-label', 'Music volume')
    const volUp = document.createElement('button')
    volUp.type = 'button'
    volUp.className = 'volume-step'
    volUp.setAttribute('aria-label', 'Increase music volume')
    volUp.textContent = '+'
    const volValue = document.createElement('span')
    volValue.className = 'volume-value'

    const syncVolumeUi = () => {
      const pct = Math.round(preferences.get().musicVolume * 100)
      volSlider.value = String(pct)
      volValue.textContent = `${pct}%`
    }
    syncVolumeUi()

    volDown.addEventListener('click', () => {
      preferences.update({ musicVolume: preferences.get().musicVolume - 0.1 })
      syncVolumeUi()
    })
    volUp.addEventListener('click', () => {
      preferences.update({ musicVolume: preferences.get().musicVolume + 0.1 })
      syncVolumeUi()
    })
    volSlider.addEventListener('input', () => {
      preferences.update({ musicVolume: Number(volSlider.value) / 100 })
      syncVolumeUi()
    })

    volControls.append(volDown, volSlider, volUp, volValue)
    volRow.appendChild(volControls)
    list.appendChild(volRow)

    // 3. Graphics Quality
    const qualityRow = document.createElement('div')
    qualityRow.className = 'setting-row setting-row-column'
    qualityRow.innerHTML = `
      <div class="setting-meta">
        <span class="setting-label">Graphics Quality</span>
        <span class="setting-desc">Auto uses High on the airfield and Medium in flight</span>
      </div>
    `
    const qualityGroup = document.createElement('div')
    qualityGroup.className = 'quality-group'
    const tiers: ReadonlyArray<{ id: GraphicsQuality | 'auto'; label: string }> = [
      { id: 'auto', label: 'Auto' },
      { id: 'high', label: 'High' },
      { id: 'medium', label: 'Medium' },
      { id: 'low', label: 'Low' },
    ]
    const qualityButtons: HTMLButtonElement[] = []
    const syncQualityUi = () => {
      const active = preferences.get().graphicsQuality
      for (const btn of qualityButtons) {
        btn.setAttribute('aria-pressed', String(btn.dataset.quality === active))
      }
    }
    for (const tier of tiers) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'setting-chip'
      btn.dataset.quality = tier.id
      btn.textContent = tier.label
      btn.addEventListener('click', () => {
        preferences.update({ graphicsQuality: tier.id })
        syncQualityUi()
      })
      qualityButtons.push(btn)
      qualityGroup.appendChild(btn)
    }
    syncQualityUi()
    qualityRow.appendChild(qualityGroup)
    list.appendChild(qualityRow)

    // 4. Reduced Menu Animation
    const motionRow = document.createElement('div')
    motionRow.className = 'setting-row'
    motionRow.innerHTML = `
      <div class="setting-meta">
        <span class="setting-label">Reduced Menu Animation</span>
        <span class="setting-desc">Calms camera drift and pauses flyovers</span>
      </div>
    `
    const motionToggle = document.createElement('button')
    motionToggle.type = 'button'
    motionToggle.className = 'setting-toggle'
    motionToggle.dataset.setting = 'reduced-motion'
    const syncMotionUi = () => {
      const reduced = preferences.get().reducedMenuAnimation
      motionToggle.setAttribute('aria-pressed', String(reduced))
      motionToggle.textContent = reduced ? 'On' : 'Off'
    }
    syncMotionUi()
    motionToggle.addEventListener('click', () => {
      preferences.update({ reducedMenuAnimation: !preferences.get().reducedMenuAnimation })
      syncMotionUi()
    })
    motionRow.appendChild(motionToggle)
    list.appendChild(motionRow)

    // 5. Controller Stick Navigation
    const stickRow = document.createElement('div')
    stickRow.className = 'setting-row'
    stickRow.innerHTML = `
      <div class="setting-meta">
        <span class="setting-label">Left Stick Navigation</span>
        <span class="setting-desc">Off restricts menu movement to D-pad only</span>
      </div>
    `
    const stickToggle = document.createElement('button')
    stickToggle.type = 'button'
    stickToggle.className = 'setting-toggle'
    stickToggle.dataset.setting = 'stick-nav'
    const syncStickUi = () => {
      const on = preferences.get().controllerStickNavigation
      stickToggle.setAttribute('aria-pressed', String(on))
      stickToggle.textContent = on ? 'On' : 'Off'
    }
    syncStickUi()
    stickToggle.addEventListener('click', () => {
      preferences.update({ controllerStickNavigation: !preferences.get().controllerStickNavigation })
      syncStickUi()
    })
    stickRow.appendChild(stickToggle)
    list.appendChild(stickRow)
    const hud = createHudControls(preferences)
    list.append(hud.group)
    const syncFlight = addFlightSettings(list, preferences)

    panel.appendChild(list)

    const actions = document.createElement('div')
    actions.className = 'panel-actions'
    const resetBtn = document.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'menu-item-secondary'
    resetBtn.textContent = 'Reset Defaults'
    resetBtn.addEventListener('click', () => preferences.reset())
    syncSettings = () => {
      header.querySelector('.dispatch-kicker')!.textContent = preferences.storageAvailable ? 'Saved Locally' : 'This page only'
      syncFlight()
      hud.sync()
      updateMusicToggle()
      syncVolumeUi()
      syncQualityUi()
      syncMotionUi()
      syncStickUi()
    }
    syncSettings()
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'menu-item-secondary'
    backBtn.textContent = 'Back'
    backBtn.addEventListener('click', () => openPanel('root', true))
    actions.append(resetBtn, backBtn)
    panel.appendChild(actions)

    return panel
  }

  function renderCreditsPanel(): HTMLElement {
    const panel = document.createElement('div')
    panel.className = 'dispatch-panel'
    panel.setAttribute('role', 'region')
    panel.setAttribute('aria-label', 'Credits')
    panel.innerHTML = `
      <div class="dispatch-header">
        <h2>Credits</h2>
        <span class="dispatch-kicker">Build ${buildId}</span>
      </div>
      <div class="credits-body">
        <div class="credits-section">
          <h3>Sopwith Camel — Knights of the Western Front</h3>
          <p>An original WWI biplane flight game celebrating the RFC, RNAS, and RAF airmen of the Western Front.</p>
        </div>
        <div class="credits-section">
          <h3>Original Music</h3>
          <ul>
            <li><em>Sopwith Camel</em> — Main Menu Theme</li>
            <li><em>Officers' Mess</em> — Aircraft Hangar Theme</li>
            <li><em>Wings Over France</em> — Free Flight Theme</li>
            <li><em>Morning Briefing</em> &amp; <em>Approaching Threat</em> — Reserved</li>
          </ul>
        </div>
        <div class="credits-section">
          <h3>Aircraft, World &amp; Presentation</h3>
          <p>100% original procedural Three.js geometry and HTML Canvas textures. Historical dimensions referenced from J. M. Bruce (<em>Profile No. 31</em>, <em>Windsock Datafile 26</em>), NASM, and RAF Museum London archives.</p>
          <p class="credits-note">No paid runtime AI services required.</p>
        </div>
      </div>
    `
    const actions = document.createElement('div')
    actions.className = 'panel-actions'
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'menu-item-secondary'
    backBtn.textContent = 'Back'
    backBtn.addEventListener('click', () => openPanel('root', true))
    actions.appendChild(backBtn)
    panel.appendChild(actions)
    return panel
  }

  function getFocusableElements(): HTMLElement[] {
    if (activePanel !== 'root') {
      return Array.from(
        panelLayer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])'),
      )
    }
    return [
      ...Array.from(primaryNav.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')),
      ...Array.from(secondaryNav.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')),
      musicButton,
    ]
  }

  function openPanel(panel: MenuPanelId, focusFirst = false): void {
    const previous = activePanel
    if (previous === 'root' && panel !== 'root') {
      const active = document.activeElement as HTMLElement | null
      lastTriggerId = active?.dataset.menuId
    }
    syncSettings = undefined
    campaign = panel === 'campaign' ? campaignPanel(() => openPanel('root', true)) : undefined
    panelLayer.classList.toggle('campaign-layer', !!campaign)
    activePanel = panel
    options.onPanelChange?.(panel !== 'root')
    panelLayer.innerHTML = ''
    panelLayer.parentElement?.classList.toggle('has-panel', panel !== 'root')
    if (panel === 'root') {
      panelLayer.hidden = true
      if (focusFirst && lastTriggerId) {
        const trigger = document.querySelector<HTMLElement>(`[data-menu-id="${lastTriggerId}"]`)
        trigger?.focus()
        return
      }
    } else {
      panelLayer.hidden = false
      if (campaign) panelLayer.appendChild(campaign.panel)
      else if (panel === 'free-flight') panelLayer.appendChild(renderFreeFlightPanel())
      else if (panel === 'settings') panelLayer.appendChild(renderSettingsPanel())
      else panelLayer.appendChild(renderCreditsPanel())
    }
    if (focusFirst) {
      getFocusableElements()[0]?.focus()
    }
  }

  function goBack(): boolean {
    if (activePanel === 'root') return false
    if (campaign) campaign.goBack()
    else openPanel('root', true)
    return true
  }

  renderRootNav()
  syncMusicLabel()

  return {
    openPanel,
    getActivePanel: () => activePanel,
    getFocusableElements,
    goBack,
    syncMusicLabel,
    dispose() {
      unsubMusic()
      unsubPrefs()
      musicButton.removeEventListener('click', handleMusicClick)
    },
  }
}
