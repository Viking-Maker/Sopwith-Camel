import { createControllerSession } from './ui/controller-session'
import { createScreenMusicController } from './audio/tracks.ts'
import { createPadNavigation } from './diagnostics/gamepad-nav.ts'
import type { MenuAirfieldController } from './menu/airfield-scene.ts'
import { createMenuUi } from './menu/menu-ui.ts'
import { createDevicePreferences } from './settings/preferences.ts'

declare const __BUILD_ID__: string

const statusEl = document.querySelector<HTMLElement>('[role="status"]')
const backdropEl = document.getElementById('menu-backdrop')
const fallbackEl = document.querySelector<HTMLElement>('.fallback-painting')
const primaryNav = document.getElementById('menu-primary-nav')
const secondaryNav = document.getElementById('menu-secondary-nav')
const panelLayer = document.getElementById('menu-panel-layer')
const musicButton = document.getElementById('music-toggle-btn') as HTMLButtonElement | null
const musicLabel = document.getElementById('music-toggle-label')
const sceneBadge = document.getElementById('scene-badge')

if (!statusEl || !backdropEl || !primaryNav || !secondaryNav || !panelLayer || !musicButton || !musicLabel) {
  throw new Error('Missing main menu DOM mount elements')
}

const preferences = createDevicePreferences()
const music = createScreenMusicController('menu', preferences, { fadeInMs: 650 })

let sceneCtrl: MenuAirfieldController | undefined
let disposed = false

const menuUi = createMenuUi({
  primaryNav,
  secondaryNav,
  panelLayer,
  musicButton,
  musicLabel,
  preferences,
  music,
  buildId: __BUILD_ID__,
  onPanelChange: open => sceneCtrl?.setPanelOpen(open),
  onPreferencesChanged: () => {
    const prefs = preferences.get()
    sceneCtrl?.setQuality(prefs.graphicsQuality === 'auto' ? 'high' : prefs.graphicsQuality)
    sceneCtrl?.setReducedMotion(prefs.reducedMenuAnimation)
  },
})

if (new URLSearchParams(location.search).has('slot')) menuUi.openPanel('campaign', true)

// Show ready status immediately before 3D scene construction completes.
let threeRevision = ''
const updateStatus = () => {
  const revSuffix = threeRevision ? ` · Three.js r${threeRevision}` : ''
  statusEl.textContent = `Ready · Build ${__BUILD_ID__}${revSuffix}`
}
updateStatus()

// Lazy-load Three.js, Sopwith Camel, and Western Front countryside after UI paints.
async function initAirfieldBackdrop(): Promise<void> {
  try {
    const [threeMod, sceneMod] = await Promise.all([
      import('three'),
      import('./menu/airfield-scene.ts'),
    ])
    threeRevision = threeMod.REVISION
    updateStatus()
    if (disposed) return

    const prefs = preferences.get()
    sceneCtrl = sceneMod.createMenuAirfieldScene(backdropEl!, {
      quality: prefs.graphicsQuality === 'auto' ? 'high' : prefs.graphicsQuality,
      reducedMotion: prefs.reducedMenuAnimation,
    })
    sceneCtrl.setPanelOpen(menuUi.getActivePanel() !== 'root')
    fallbackEl?.classList.add('is-hidden')
    if (sceneBadge) {
      sceneBadge.textContent = 'Vert Galant · Morning'
    }
  } catch {
    // WebGL unavailable or blocked: keep the illustrated WWI airfield fallback visible.
    fallbackEl?.classList.remove('is-hidden')
    if (!threeRevision) {
      try {
        const threeMod = await import('three')
        threeRevision = threeMod.REVISION
        updateStatus()
      } catch {
        updateStatus()
      }
    }
    if (sceneBadge) {
      sceneBadge.textContent = 'Illustrated Backdrop'
    }
  }
}

void initAirfieldBackdrop()

// Keyboard shortcuts (Escape returns from submenus, M toggles music).
window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.target instanceof HTMLInputElement && event.target.type === 'text' &&
      !['Escape', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
  if (event.repeat && ['Enter', 'Space', 'KeyM'].includes(event.code)) {
    event.preventDefault()
    return
  }
  const key = event.key.toLowerCase()
  if (key === 'escape') {
    if (menuUi.goBack()) event.preventDefault()
  } else if (key === 'm') {
    music.toggleMute()
    event.preventDefault()
  } else if (key === 'arrowdown' || key === 'arrowup') {
    const items = menuUi.getFocusableElements()
    if (items.length === 0) return
    const active = document.activeElement as HTMLElement | null
    const current = active ? items.indexOf(active) : -1
    const delta = key === 'arrowdown' ? 1 : -1
    const next = (current + delta + items.length) % items.length
    items[next]?.focus()
    event.preventDefault()
  }
})

// Music activates on explicit user action (music pill button, M key, or Settings toggle)
// so jumping straight into Free Flight avoids downloading the menu MP3 unnecessarily.

// Xbox controller navigation (D-pad / optional left stick, A confirm, B back).
const padSession = createControllerSession()
const padNav = createPadNavigation()
let rafId = 0

function focusedIndex(items: HTMLElement[]): number {
  const active = document.activeElement as HTMLElement | null
  const idx = active ? items.indexOf(active) : -1
  return idx >= 0 ? idx : 0
}

function pollGamepad(): void {
  if (disposed) return
  const controller = padSession.sample()
  const items = menuUi.getFocusableElements()

  if (controller.status === 'connected' && document.activeElement === document.body && items[0]) {
    items[0].focus()
  }

  const effectivePad = preferences.get().controllerStickNavigation
    ? controller
    : { ...controller, axes: [0, 0, 0, 0] }

  const action = padNav.sample(effectivePad, performance.now())
  if (action && music.state === 'idle' && preferences.get().musicRequested && document.activeElement !== musicButton) {
    music.activate()
  }
  if (items.length > 0) {
    if (action === 'left' || action === 'up') {
      const next = (focusedIndex(items) - 1 + items.length) % items.length
      items[next]?.focus()
    } else if (action === 'right' || action === 'down') {
      const next = (focusedIndex(items) + 1) % items.length
      items[next]?.focus()
    } else if (action === 'confirm') {
      const target = items[focusedIndex(items)]
      target?.click()
    } else if (action === 'back') {
      menuUi.goBack()
    }
  }
  rafId = requestAnimationFrame(pollGamepad)
}

window.addEventListener('pageshow', () => {
  if (!rafId) rafId = requestAnimationFrame(pollGamepad)
})
window.addEventListener('pagehide', event => {
  cancelAnimationFrame(rafId)
  rafId = 0
  padNav.reset()
  if (event.persisted) return
  disposed = true
  sceneCtrl?.dispose()
  music.dispose()
  menuUi.dispose()
})
window.addEventListener('blur', padNav.reset)
rafId = requestAnimationFrame(pollGamepad)
