/** A single lazy, reusable looping track. Caller supplies a user activation. */
export class Music {
  private track?: HTMLAudioElement
  private active = false
  private volume = 0.35
  private attempt = 0
  constructor(private url: string, private unavailable: () => void) {}

  setVolume(value: number) {
    this.volume = value
    if (this.track) this.track.volume = value
  }

  play() {
    if (this.active) return
    const id = ++this.attempt
    const fail = () => {
      if (id !== this.attempt || !this.active) return
      this.pause()
      this.unavailable()
    }
    this.active = true
    try {
      const track = this.track ??= new Audio(this.url)
      track.onerror = fail
      track.loop = true
      track.volume = this.volume
      void track.play().catch(fail)
    } catch { fail() }
  }

  pause() {
    this.active = false
    this.track?.pause()
  }
}
