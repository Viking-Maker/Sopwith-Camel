import { afterEach, expect, test, vi } from 'vitest'
import { Music } from './music'

afterEach(() => vi.unstubAllGlobals())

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
