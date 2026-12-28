import type { PreferencesStore } from '../settings/preferences.ts'
import { Music } from './music.ts'

export type MusicTrackId = 'menu' | 'hangar' | 'flight' | 'briefing' | 'threat'

export interface MusicTrackDefinition {
  readonly id: MusicTrackId
  readonly title: string
  readonly filename: string
  readonly status: 'active' | 'reserved'
  readonly usage: string
}

/**
 * Registry of all original user-provided MP3 themes in the repository root.
 * URLs are resolved lazily via factory functions so screens only bundle and fetch
 * the specific track they play.
 */
export const MUSIC_TRACK_CATALOG: Readonly<Record<MusicTrackId, MusicTrackDefinition>> = {
  menu: {
    id: 'menu',
    title: 'Sopwith Camel',
    filename: 'Sopwith Camel.mp3',
    status: 'active',
    usage: 'Main menu theme',
  },
  hangar: {
    id: 'hangar',
    title: "Officers' Mess",
    filename: "Officers' Mess.mp3",
    status: 'active',
    usage: 'Aircraft hangar theme',
  },
  flight: {
    id: 'flight',
    title: 'Wings Over France',
    filename: 'Wings Over France.mp3',
    status: 'active',
    usage: 'Free Flight theme (managed by src/flight/)',
  },
  briefing: {
    id: 'briefing',
    title: 'Morning Briefing',
    filename: 'Morning Briefing.mp3',
    status: 'reserved',
    usage: 'Reserved for future campaign briefing screen',
  },
  threat: {
    id: 'threat',
    title: 'Approaching Threat',
    filename: 'Approaching Threat.mp3',
    status: 'reserved',
    usage: 'Reserved for future combat/interception encounters',
  },
}

/** Lazily resolve only the URL for a given screen so unused MP3s are never fetched. */
export function resolveTrackUrl(trackId: MusicTrackId): string {
  switch (trackId) {
    case 'menu':
      return new URL('../../Sopwith Camel.mp3', import.meta.url).href
    case 'hangar':
      return new URL("../../Officers' Mess.mp3", import.meta.url).href
    case 'flight':
      return new URL('../../Wings Over France.mp3', import.meta.url).href
    case 'briefing':
      return new URL('../../Morning Briefing.mp3', import.meta.url).href
    case 'threat':
      return new URL('../../Approaching Threat.mp3', import.meta.url).href
  }
}

export type ScreenMusicState = 'idle' | 'playing' | 'muted' | 'blocked'

export interface ScreenMusicController {
  readonly trackId: MusicTrackId
  readonly state: ScreenMusicState
  activate(fadeInMs?: number): void
  pause(): void
  stop(fadeOutMs?: number): void
  toggleMute(): boolean
  setVolume(volume: number): void
  setEnabled(enabled: boolean): void
  onStateChange(listener: (state: ScreenMusicState) => void): () => void
  dispose(): void
}

/**
 * Reusable screen-level music manager tied to GamePreferences.
 * Ensures lazy loading, user-activated playback, smooth fades, no duplicate
 * playback, and automatic pause/stop on visibility loss or navigation.
 */
export function createScreenMusicController(
  trackId: MusicTrackId,
  preferences: PreferencesStore,
  options: {
    readonly url?: string
    readonly fadeInMs?: number
    readonly bindLifecycle?: boolean
  } = {},
): ScreenMusicController {
  const url = options.url ?? resolveTrackUrl(trackId)
  const fadeInMs = options.fadeInMs ?? 500
  const listeners = new Set<(state: ScreenMusicState) => void>()

  let state: ScreenMusicState = preferences.get().musicEnabled ? 'idle' : 'muted'
  let userActivated = false
  let disposed = false

  const emit = () => {
    for (const listener of listeners) listener(state)
  }

  const setState = (next: ScreenMusicState) => {
    if (state === next) return
    state = next
    emit()
  }

  const music = new Music(url, () => {
    if (!disposed) setState('blocked')
  })

  const applyPreferences = () => {
    const prefs = preferences.get()
    music.setVolume(prefs.musicVolume)
    music.setMuted(!prefs.musicEnabled)
    if (!prefs.musicEnabled) {
      if (music.isPlaying()) music.pause()
      setState('muted')
    } else if (!prefs.musicRequested) {
      if (music.isPlaying()) music.pause()
      userActivated = false
      setState('idle')
    } else if (userActivated && !documentHidden()) {
      if (!music.isPlaying()) music.play(fadeInMs)
      setState('playing')
    } else if (state === 'muted') {
      setState('idle')
    }
  }

  const documentHidden = () => {
    try {
      return typeof document !== 'undefined' && document.hidden
    } catch {
      return false
    }
  }

  const unsubscribePrefs = preferences.subscribe(applyPreferences)
  music.setVolume(preferences.get().musicVolume)
  music.setMuted(!preferences.get().musicEnabled)

  const handleVisibility = () => {
    if (disposed) return
    if (documentHidden()) {
      music.pause()
      if (preferences.get().musicEnabled && state === 'playing') {
        setState('idle')
      }
    } else if (userActivated && preferences.get().musicEnabled) {
      music.play(350)
      setState('playing')
    }
  }

  const handlePageHide = () => {
    if (disposed) return
    music.stop(0)
    if (state === 'playing') setState('idle')
  }

  const bindLifecycle = options.bindLifecycle !== false && typeof window !== 'undefined'
  function resumeRequested(event: Event) {
    // The music button handles its own gesture, including retries.
    if (event.target instanceof Element && event.target.closest('#music-toggle-btn, [data-control="hangar-music"], [data-setting="music-enabled"]')) return
    const prefs = preferences.get()
    if (!disposed && prefs.musicRequested && prefs.musicEnabled && !music.isPlaying()) {
      userActivated = true
      applyPreferences()
    }
  }
  if (bindLifecycle) {
    window.addEventListener('pointerup', resumeRequested)
    window.addEventListener('keydown', resumeRequested)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pagehide', handlePageHide)
  }

  return {
    trackId,
    get state() {
      return state
    },
    activate(customFadeInMs = fadeInMs) {
      if (disposed) return
      if (preferences.get().musicEnabled && !preferences.get().musicRequested) preferences.update({ musicRequested: true })
      userActivated = true
      const prefs = preferences.get()
      music.setVolume(prefs.musicVolume)
      music.setMuted(!prefs.musicEnabled)
      if (!prefs.musicEnabled) {
        setState('muted')
        return
      }
      if (!music.isPlaying()) {
        music.play(customFadeInMs)
        setState('playing')
      }
    },
    pause() {
      music.pause()
      if (preferences.get().musicEnabled && state === 'playing') setState('idle')
    },
    stop(fadeOutMs = 0) {
      userActivated = false
      music.stop(fadeOutMs)
      if (preferences.get().musicEnabled) setState('idle')
    },
    toggleMute() {
      const nextEnabled = !preferences.get().musicEnabled
      preferences.update({ musicEnabled: nextEnabled, musicRequested: nextEnabled })
      if (nextEnabled) {
        userActivated = true
        music.setMuted(false)
        music.play(fadeInMs)
        setState('playing')
      }
      return nextEnabled
    },
    setVolume(volume: number) {
      preferences.update({ musicVolume: volume })
    },
    setEnabled(enabled: boolean) {
      preferences.update({ musicEnabled: enabled, musicRequested: enabled })
      if (enabled && userActivated) {
        music.setMuted(false)
        music.play(fadeInMs)
        setState('playing')
      }
    },
    onStateChange(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dispose() {
      if (disposed) return
      disposed = true
      unsubscribePrefs()
      if (bindLifecycle) {
        window.removeEventListener('pointerup', resumeRequested)
        window.removeEventListener('keydown', resumeRequested)
        document.removeEventListener('visibilitychange', handleVisibility)
        window.removeEventListener('pagehide', handlePageHide)
      }
      music.dispose()
    },
  }
}
