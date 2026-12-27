import { afterEach, expect, test, vi } from 'vitest'
import { createPreferencesStore } from '../settings/preferences'
import { Music } from './music'
import { MUSIC_TRACK_CATALOG, createScreenMusicController } from './tracks'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('music is lazy and pause, resume and restart reuse one track', () => {
  const play = vi.fn().mockResolvedValue(undefined)
  const pause = vi.fn()
  const tracks: HTMLAudioElement[] = []
  vi.stubGlobal('Audio', class {
    play = play
    pause = pause
    constructor() { tracks.push(this as unknown as HTMLAudioElement) }
  })
  const music = new Music('test.mp3', vi.fn())
  music.setVolume(0.2)
  expect(tracks).toHaveLength(0)
  music.play()
  music.play()
  expect(play).toHaveBeenCalledTimes(1)
  music.pause()
  expect(pause).toHaveBeenCalledOnce()
  music.play()
  expect(play).toHaveBeenCalledTimes(2)
  expect(tracks).toHaveLength(1)
  expect(tracks[0]).toMatchObject({ volume: 0.2, loop: true })
  music.setVolume(0)
  expect(tracks[0]?.volume).toBe(0)
})

test('blocked playback reports failure without stopping flight', async () => {
  vi.stubGlobal('Audio', class {
    play = vi.fn().mockRejectedValue(new Error('blocked'))
    pause = vi.fn()
  })
  const failed = vi.fn()
  new Music('test.mp3', failed).play()
  await Promise.resolve()
  expect(failed).toHaveBeenCalledOnce()
})

test('music supports mute, smooth fade, stop rewind, and dispose', async () => {
  vi.useFakeTimers()
  const play = vi.fn().mockResolvedValue(undefined)
  const pause = vi.fn()
  const instances: Array<{ volume: number; currentTime: number }> = []
  vi.stubGlobal('Audio', class {
    play = play
    pause = pause
    volume = 0
    currentTime = 12
    loop = false
    onerror: (() => void) | null = null
    constructor() { instances.push(this) }
  })
  const instance = () => instances[0]
  const music = new Music('theme.mp3', vi.fn())
  music.setVolume(0.6)
  music.play(300)
  await Promise.resolve()
  expect(instance()?.volume).toBe(0)
  vi.advanceTimersByTime(350)
  expect(instance()?.volume).toBeCloseTo(0.6, 2)

  music.setMuted(true)
  expect(instance()?.volume).toBe(0)
  music.setMuted(false)
  expect(instance()?.volume).toBeCloseTo(0.6, 2)

  music.stop()
  expect(pause).toHaveBeenCalledOnce()
  expect(instance()?.currentTime).toBe(0)
  expect(music.isPlaying()).toBe(false)

  music.dispose()
  expect(music.isPlaying()).toBe(false)
})

test('screen music controller stays lazy until activated and respects preferences', async () => {
  const play = vi.fn().mockResolvedValue(undefined)
  const pause = vi.fn()
  const created: string[] = []
  vi.stubGlobal('Audio', class {
    play = play
    pause = pause
    volume = 0
    currentTime = 0
    loop = false
    constructor(url: string) { created.push(url) }
  })

  const prefs = createPreferencesStore(undefined, false)
  const controller = createScreenMusicController('menu', prefs, {
    url: '/Sopwith Camel.mp3',
    fadeInMs: 0,
    bindLifecycle: false,
  })

  expect(created).toHaveLength(0)
  expect(controller.state).toBe('idle')

  controller.activate(0)
  expect(created).toEqual(['/Sopwith Camel.mp3'])
  expect(play).toHaveBeenCalledTimes(1)
  expect(controller.state).toBe('playing')

  // Duplicate activate must not start duplicate playback
  controller.activate(0)
  expect(play).toHaveBeenCalledTimes(1)

  // Toggling mute pauses playback and persists in preferences
  expect(controller.toggleMute()).toBe(false)
  expect(prefs.get().musicEnabled).toBe(false)
  expect(pause).toHaveBeenCalledOnce()
  expect(controller.state).toBe('muted')

  // Toggling back resumes the single track
  expect(controller.toggleMute()).toBe(true)
  expect(play).toHaveBeenCalledTimes(2)
  expect(controller.state).toBe('playing')

  controller.dispose()
})

test('track catalog assigns active and reserved original MP3 tracks accurately', () => {
  expect(MUSIC_TRACK_CATALOG.menu.filename).toBe('Sopwith Camel.mp3')
  expect(MUSIC_TRACK_CATALOG.hangar.filename).toBe("Officers' Mess.mp3")
  expect(MUSIC_TRACK_CATALOG.flight.filename).toBe('Wings Over France.mp3')
  expect(MUSIC_TRACK_CATALOG.briefing.status).toBe('reserved')
  expect(MUSIC_TRACK_CATALOG.threat.status).toBe('reserved')
})
