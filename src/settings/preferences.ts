import type { Difficulty } from '../ai'
import type { InjuryEffects } from '../aircraft/pilot-posture'
import type { CameraMode } from '../flight/camera'
import { hudPresets, sanitizeHud, type HudOptions } from './hud'

/** Explicit rendering tiers shared by all player screens. */
export type GraphicsQuality = 'high' | 'medium' | 'low'
export const CAMERA_STORAGE_KEY = 'sopwith-camel.camera.v1'
export const DOGFIGHT_DIFFICULTY_STORAGE_KEY = 'sopwith-camel.dogfight-difficulty.v1'

/**
 * Device-local player preferences persisted in browser localStorage.
 * Campaign saves and live input state never belong in this record.
 */
export interface GamePreferences extends HudOptions {
  readonly version: 1
  /** Whether background music playback is allowed when activated by the player. */
  musicEnabled: boolean
  /** Independent music gain in [0, 1]. */
  musicVolume: number
  /** Auto preserves each screen’s original rendering budget. */
  graphicsQuality: GraphicsQuality | 'auto'
  cameraMode: CameraMode
  chaseDistance: number
  difficulty: Difficulty
  contactDifficulty: Difficulty
  effectsVolume: number
  /** Music is opt-in even when playback is allowed. */
  musicRequested: boolean
  deadZone: number
  sensitivity: number
  leveling: boolean
  landingAid: boolean
  showFps: boolean
  /** Reduce cinematic camera drift and background flyovers in menus. */
  reducedMenuAnimation: boolean
  /** Allow the left analog stick to navigate menu focus alongside the D-pad. */
  controllerStickNavigation: boolean
  /** D05 pilot injury presentation: Full (pose + subtle marks), Reduced (pose only) or Off. */
  injuryEffects: InjuryEffects
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface PreferencesStore {
  get(): Readonly<GamePreferences>
  update(partial: Partial<Omit<GamePreferences, 'version'>>): Readonly<GamePreferences>
  refresh(): void
  reset(): Readonly<GamePreferences>
  subscribe(listener: (prefs: Readonly<GamePreferences>) => void): () => void
  readonly storageAvailable: boolean
}

export const PREFERENCES_STORAGE_KEY = 'sopwith-camel.preferences.v1'

export function createDefaultPreferences(prefersReducedMotion = false): GamePreferences {
  return {
    version: 1,
    ...hudPresets.Standard,
    musicEnabled: true,
    musicVolume: 0.35,
    graphicsQuality: 'auto',
    cameraMode: 'chase',
    chaseDistance: 0,
    difficulty: 'Regular',
    contactDifficulty: 'Recruit',
    effectsVolume: 0.35,
    musicRequested: false,
    deadZone: 0.14,
    sensitivity: 1,
    leveling: true,
    landingAid: false,
    showFps: false,
    reducedMenuAnimation: prefersReducedMotion,
    controllerStickNavigation: true,
    injuryEffects: 'Full',
  }
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.35
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100))
}

function isGraphicsQuality(value: unknown): value is GraphicsQuality {
  return value === 'high' || value === 'medium' || value === 'low'
}

/** Validate and normalize untrusted serialized preferences onto safe defaults. */
export function sanitizePreferences(
  raw: unknown,
  fallback: GamePreferences = createDefaultPreferences(),
): GamePreferences {
  if (!raw || typeof raw !== 'object') return { ...fallback }
  const data = raw as Record<string, unknown>
  if (data.version !== undefined && data.version !== 1) return { ...fallback }
  const flag = (key: 'musicRequested' | 'leveling' | 'landingAid' | 'showFps') =>
    typeof data[key] === 'boolean' ? data[key] : fallback[key]
  const range = (key: 'deadZone' | 'sensitivity' | 'chaseDistance', min: number, max: number, step: number) => {
    const n = data[key]
    return typeof n === 'number' && n >= min && n <= max
      ? Number((Math.round(n / step) * step).toFixed(2)) : fallback[key]
  }
  const difficulty = (key: 'difficulty' | 'contactDifficulty') => {
    const value = data[key]
    return value === 'Regular' || value === 'Recruit' || value === 'Veteran' ? value : fallback[key]
  }
  return {
    version: 1,
    ...sanitizeHud(data, fallback),
    musicEnabled: typeof data.musicEnabled === 'boolean' ? data.musicEnabled : fallback.musicEnabled,
    musicVolume: typeof data.musicVolume === 'number' ? clampVolume(data.musicVolume) : fallback.musicVolume,
    cameraMode: data.cameraMode === 'cockpit' || data.cameraMode === 'chase' ? data.cameraMode : fallback.cameraMode,
    difficulty: difficulty('difficulty'),
    contactDifficulty: difficulty('contactDifficulty'),
    effectsVolume: typeof data.effectsVolume === 'number' ? clampVolume(data.effectsVolume) : fallback.effectsVolume,
    musicRequested: flag('musicRequested'),
    chaseDistance: range('chaseDistance', 0, 2, 1),
    deadZone: range('deadZone', 0, 0.4, 0.02),
    sensitivity: range('sensitivity', 0.5, 2, 0.1),
    leveling: flag('leveling'),
    landingAid: flag('landingAid'),
    showFps: flag('showFps'),
    graphicsQuality: data.graphicsQuality === 'auto' || isGraphicsQuality(data.graphicsQuality) ? data.graphicsQuality : fallback.graphicsQuality,
    reducedMenuAnimation:
      typeof data.reducedMenuAnimation === 'boolean'
        ? data.reducedMenuAnimation
        : fallback.reducedMenuAnimation,
    controllerStickNavigation:
      typeof data.controllerStickNavigation === 'boolean'
        ? data.controllerStickNavigation
        : fallback.controllerStickNavigation,
    injuryEffects:
      data.injuryEffects === 'Full' || data.injuryEffects === 'Reduced' || data.injuryEffects === 'Off'
        ? data.injuryEffects
        : fallback.injuryEffects,
  }
}

function detectReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function resolveDefaultStorage(): StorageLike | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    // Private browsing or blocked storage policies fall back to in-memory preferences.
  }
  return undefined
}

/**
 * Create a resilient preferences store backed by localStorage when available,
 * falling back silently to memory if storage is blocked or full.
 */
export function createPreferencesStore(
  storage: StorageLike | undefined = resolveDefaultStorage(),
  prefersReducedMotion = detectReducedMotion(),
): PreferencesStore {
  const defaults = createDefaultPreferences(prefersReducedMotion)
  let storageAvailable = Boolean(storage)
  let current: GamePreferences = { ...defaults }

  let unsaved = false
  function read(): GamePreferences {
    if (!storage || unsaved) return current
    try {
      // Import the standalone A10/A11 choices only when absent from the shared record.
      const legacy = sanitizePreferences({
        cameraMode: storage.getItem(CAMERA_STORAGE_KEY),
        difficulty: storage.getItem(DOGFIGHT_DIFFICULTY_STORAGE_KEY),
      }, defaults)
      const saved = storage.getItem(PREFERENCES_STORAGE_KEY)
      if (!saved) return legacy
      try {
        return sanitizePreferences(JSON.parse(saved), legacy)
      } catch {
        storageAvailable = false
        return legacy
      }
    } catch {
      storageAvailable = false
      return current
    }
  }
  current = read()

  const listeners = new Set<(prefs: Readonly<GamePreferences>) => void>()

  function persist(next: GamePreferences): void {
    if (!storage) return
    try {
      storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next))
      unsaved = false
      storageAvailable = true
    } catch {
      unsaved = true
      storageAvailable = false
      return
    }
    try {
      storage.setItem(CAMERA_STORAGE_KEY, next.cameraMode)
      storage.setItem(DOGFIGHT_DIFFICULTY_STORAGE_KEY, next.difficulty)
    } catch {
      storageAvailable = false
    }
  }

  function emit(): void {
    const snapshot = { ...current }
    for (const listener of listeners) {
      listener(snapshot)
    }
  }

  return {
    get() {
      return { ...current }
    },
    refresh() {
      const latest = read()
      if (JSON.stringify(latest) === JSON.stringify(current)) return
      current = latest
      emit()
    },
    update(partial) {
      const latest = read()
      current = sanitizePreferences({ ...latest, ...partial }, latest)
      persist(current)
      emit()
      return { ...current }
    },
    reset() {
      current = { ...defaults }
      persist(current)
      emit()
      return { ...current }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    get storageAvailable() {
      return storageAvailable
    },
  }
}

/** Reconcile cached pages and other tabs without writing back from a listener. */
export function createDevicePreferences() {
  const store = createPreferencesStore()
  window.addEventListener('pageshow', store.refresh)
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === PREFERENCES_STORAGE_KEY) store.refresh()
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) store.refresh()
  })
  return store
}
