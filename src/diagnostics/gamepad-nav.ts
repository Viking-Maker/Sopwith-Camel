import type { Controller } from './snapshot'
import type { NavAction } from '../ui/diagnostics/navigation'

type Direction = 'left' | 'right' | 'up' | 'down'

/** Require neutral input after a pad change or focus loss. Repeat only directions. */
export function createPadNavigation() {
  let index = -1
  let armed = false
  let confirm = false
  let back = false
  let direction: Direction | undefined
  let repeatAt = 0

  function reset() {
    index = -1
    armed = confirm = back = false
    direction = undefined
  }

  function sample(pad: Controller, now: number): NavAction | undefined {
    if (pad.status !== 'connected' || pad.mapping !== 'standard') {
      reset()
      return
    }
    if (pad.index !== index) {
      reset()
      index = pad.index
    }
    const held = (i: number) => !!pad.buttons[i]?.pressed
    const x = pad.axes[0] ?? 0
    const y = pad.axes[1] ?? 0
    let next: Direction | undefined
    if (held(12)) next = 'up'
    else if (held(13)) next = 'down'
    else if (held(14)) next = 'left'
    else if (held(15)) next = 'right'
    else if (Math.max(Math.abs(x), Math.abs(y)) >= 0.55) {
      next = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')
    } else if (Math.max(Math.abs(x), Math.abs(y)) > 0.35) next = direction

    const a = held(0)
    const b = held(1)
    if (!armed) {
      armed = !a && !b && !next
      return
    }
    const action = b && !back ? 'back' : a && !confirm ? 'confirm' : undefined
    confirm = a
    back = b
    if (next !== direction) {
      direction = next
      repeatAt = now + 400
      return action ?? direction
    }
    if (action) return action
    if (direction && now >= repeatAt) {
      repeatAt = now + 140
      return direction
    }
  }
  return { sample, reset }
}
