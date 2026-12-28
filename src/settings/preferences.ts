import { hudPresets, sanitizeHud, type HudOptions } from './hud'

/** Graphics quality tiers shared by menu, airfield, and future flight settings. */
export type GraphicsQuality = 'high' | 'medium' | 'low'

/**
 * Device-local player preferences persisted in browser localStorage.
 * Kept independent of campaign saves per docs/ARCHITECTURE.md so Codex
 * can integrate these values directly into flight settings later.
 */
export interface GamePreferences extends HudOptions {
  readonly version: 1
  /** Whether background music playback is allowed when activated by the player. */
  musicEnabled: boolean
  /** Independent music gain in [0, 1]. */
  musicVolume: number
  /** Rendering quality tier ('high' prioritized for Xbox, Android, iPad mini; 'low' retained). */
  graphicsQuality: GraphicsQuality
  /** Reduce cinematic camera drift and background flyovers in menus. */
  reducedMenuAnimation: boolean
  /** Allow the left analog stick to navigate menu focus alongside the D-pad. */
  controllerStickNavigation: boolean
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface PreferencesStore {
  get(): Readonly<GamePreferences>
  update(partial: Partial<Omit<GamePreferences, 'version'>>): Readonly<GamePreferences>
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
    graphicsQuality: 'high',
    reducedMenuAnimation: prefersReducedMotion,
    controllerStickNavigation: true,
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
  return {
    version: 1,
    ...sanitizeHud(data, fallback),
    musicEnabled: typeof data.musicEnabled === 'boolean' ? data.musicEnabled : fallback.musicEnabled,
    musicVolume: typeof data.musicVolume === 'number' ? clampVolume(data.musicVolume) : fallback.musicVolume,
    graphicsQuality: isGraphicsQuality(data.graphicsQuality) ? data.graphicsQuality : fallback.graphicsQuality,
    reducedMenuAnimation:
      typeof data.reducedMenuAnimation === 'boolean'
        ? data.reducedMenuAnimation
        : fallback.reducedMenuAnimation,
    controllerStickNavigation:
      typeof data.controllerStickNavigation === 'boolean'
        ? data.controllerStickNavigation
        : fallback.controllerStickNavigation,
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

  if (storage) {
    try {
      const saved = storage.getItem(PREFERENCES_STORAGE_KEY)
      if (saved) {
        current = sanitizePreferences(JSON.parse(saved), defaults)
      }
    } catch {
      storageAvailable = false
      current = { ...defaults }
    }
  }

  const listeners = new Set<(prefs: Readonly<GamePreferences>) => void>()

  function persist(next: GamePreferences): void {
    if (!storage) return
    try {
      storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next))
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
    update(partial) {
      current = sanitizePreferences({ ...current, ...partial }, current)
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
