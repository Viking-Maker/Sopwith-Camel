import { hudPresets } from './hud'
import { describe, expect, test, vi } from 'vitest'
import {
  PREFERENCES_STORAGE_KEY,
  clampVolume,
  createDefaultPreferences,
  createPreferencesStore,
  sanitizePreferences,
  type StorageLike,
} from './preferences'

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value) },
  }
}

describe('preferences store', () => {
  test('clamps and normalizes volume values', () => {
    expect(clampVolume(-0.4)).toBe(0)
    expect(clampVolume(1.9)).toBe(1)
    expect(clampVolume(0.456)).toBe(0.46)
    expect(clampVolume(Number.NaN)).toBe(0.35)
  })

  test('persists updates and notifies subscribers', () => {
    const storage = createMemoryStorage()
    const store = createPreferencesStore(storage, false)
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    expect(store.get()).toEqual(createDefaultPreferences(false))
    expect(store.storageAvailable).toBe(true)

    const updated = store.update({
      musicEnabled: false,
      musicVolume: 0.72,
      graphicsQuality: 'medium',
      reducedMenuAnimation: true,
      controllerStickNavigation: false,
    })

    expect(updated).toEqual({
      ...createDefaultPreferences(),
      musicEnabled: false,
      musicVolume: 0.72,
      graphicsQuality: 'medium',
      reducedMenuAnimation: true,
      controllerStickNavigation: false,
    })
    expect(listener).toHaveBeenCalledTimes(1)

    const reloaded = createPreferencesStore(storage, false)
    expect(reloaded.get()).toEqual(updated)

    unsubscribe()
    store.reset()
    expect(store.get()).toEqual(createDefaultPreferences(false))
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test('sanitizes corrupt JSON and invalid field types gracefully', () => {
    const badStorage = createMemoryStorage({ [PREFERENCES_STORAGE_KEY]: '{not-valid-json' })
    const store = createPreferencesStore(badStorage, true)
    expect(store.storageAvailable).toBe(false)
    expect(store.get()).toEqual(createDefaultPreferences(true))

    const sanitized = sanitizePreferences({
      musicEnabled: 'yes',
      musicVolume: 4,
      graphicsQuality: 'ultra-mega',
      reducedMenuAnimation: 1,
      controllerStickNavigation: false,
    })
    expect(sanitized.musicEnabled).toBe(true)
    expect(sanitized.musicVolume).toBe(1)
    expect(sanitized.graphicsQuality).toBe('auto')
    expect(sanitized.reducedMenuAnimation).toBe(false)
    expect(sanitized.controllerStickNavigation).toBe(false)
  })

  test('falls back to memory when storage throws', () => {
    const throwingStorage: StorageLike = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('quota exceeded') },
    }
    const store = createPreferencesStore(throwingStorage, false)
    expect(store.storageAvailable).toBe(false)
    expect(store.update({ musicVolume: 0.5 }).musicVolume).toBe(0.5)
    expect(store.get().musicVolume).toBe(0.5)
  })
})

test('HUD defaults migrate v1 saves, validate overrides and reset without storing a stale preset', () => {
  const storage = createMemoryStorage({
    [PREFERENCES_STORAGE_KEY]: JSON.stringify({ version: 1, musicEnabled: false }),
  })
  const store = createPreferencesStore(storage)
  expect(store.get()).toMatchObject(hudPresets.Standard)
  store.update(hudPresets.Immersive)
  store.update({ leadIndicator: true })
  const saved = createPreferencesStore(storage)
  expect(saved.get()).toMatchObject({ ...hudPresets.Immersive, leadIndicator: true, musicEnabled: false })
  expect(saved.reset()).toMatchObject(hudPresets.Standard)
  expect(sanitizePreferences({ enemyIdentification: 'yes', directionalArrows: 0 })).toMatchObject(hudPresets.Standard)
})

test('optional damage panel is off in Standard and Immersive and on only in Arcade', () => {
  expect(hudPresets.Standard.damagePanel).toBe(false)
  expect(hudPresets.Immersive.damagePanel).toBe(false)
  expect(hudPresets.Arcade.damagePanel).toBe(true)
  expect(createDefaultPreferences().damagePanel).toBe(false)
  expect(sanitizePreferences({}).damagePanel).toBe(false)
  expect(sanitizePreferences({ damagePanel: 'yes' }).damagePanel).toBe(false)
  expect(sanitizePreferences({ damagePanel: true }).damagePanel).toBe(true)
  const storage = createMemoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify({ version: 1, musicEnabled: false }) })
  const store = createPreferencesStore(storage)
  expect(store.get().damagePanel).toBe(false)
  store.update({ damagePanel: true })
  expect(createPreferencesStore(storage).get().damagePanel).toBe(true)
  store.reset()
  expect(store.get()).toMatchObject(hudPresets.Standard)
})

test('legacy camera and pilot survive malformed shared data, then reset across stores', () => {
  const storage = createMemoryStorage({
    [PREFERENCES_STORAGE_KEY]: '{bad',
    'sopwith-camel.camera.v1': 'cockpit',
    'sopwith-camel.dogfight-difficulty.v1': 'Veteran',
    campaign: 'untouched',
  })
  const store = createPreferencesStore(storage)
  expect(store.get()).toMatchObject({ cameraMode: 'cockpit', difficulty: 'Veteran', contactDifficulty: 'Recruit' })
  const custom = {
    ...hudPresets.Arcade, deadZone: 0.2, sensitivity: 1.5, chaseDistance: 2,
    effectsVolume: 0, leveling: false, landingAid: true, showFps: true, musicRequested: true,
  }
  store.update(custom)
  expect(store.storageAvailable).toBe(true)
  const other = createPreferencesStore(storage)
  expect(other.get()).toMatchObject(custom)
  other.update({ graphicsQuality: 'low' })
  store.update({ musicVolume: 0.7 })
  expect(store.get().graphicsQuality).toBe('low')
  other.refresh()
  expect(other.get().musicVolume).toBe(0.7)
  other.reset()
  expect(createPreferencesStore(storage).get()).toEqual(createDefaultPreferences())
  expect(storage.getItem('campaign')).toBe('untouched')
})

test('defaults injury effects to Full and sanitizes Reduced and Off', () => {
  expect(createDefaultPreferences().injuryEffects).toBe('Full')
  expect(sanitizePreferences({ injuryEffects: 'Reduced' }).injuryEffects).toBe('Reduced')
  expect(sanitizePreferences({ injuryEffects: 'Off' }).injuryEffects).toBe('Off')
  expect(sanitizePreferences({ injuryEffects: 'gore' }).injuryEffects).toBe('Full')
  const storage = createMemoryStorage()
  const store = createPreferencesStore(storage, false)
  expect(store.update({ injuryEffects: 'Reduced' }).injuryEffects).toBe('Reduced')
  expect(createPreferencesStore(storage, false).get().injuryEffects).toBe('Reduced')
})

test('rejects invalid controller settings and retains changes when writes fail', () => {
  expect(sanitizePreferences({
    deadZone: 1, sensitivity: Number.NaN, chaseDistance: -1, difficulty: 'Ace', effectsVolume: 'loud',
  })).toEqual(createDefaultPreferences())
  const storage = createMemoryStorage()
  storage.setItem = () => { throw new Error('quota') }
  const store = createPreferencesStore(storage)
  store.update({ cameraMode: 'cockpit' })
  store.update({ difficulty: 'Veteran' })
  store.refresh()
  expect(store.get()).toMatchObject({ cameraMode: 'cockpit', difficulty: 'Veteran' })
  expect(store.storageAvailable).toBe(false)
})
