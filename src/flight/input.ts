import { MathUtils } from 'three'
import type { Controller } from '../diagnostics/snapshot'

export interface Tuning { deadZone: number; sensitivity: number }

export function readControls(pad: Controller, keys: ReadonlySet<string>, tuning: Tuning) {
  const gamepad = pad.status === 'connected' && pad.mapping === 'standard' ? pad : undefined
  const held = (button: number, code: string) => !!gamepad?.buttons[button]?.pressed || keys.has(code)
  function axis(index: number, negative: string, positive: string) {
    const key = Number(keys.has(positive)) - Number(keys.has(negative))
    if (key) return key
    const v = gamepad?.axes[index] ?? 0
    const amount = (Math.abs(v) - tuning.deadZone) / (1 - tuning.deadZone)
    return Math.sign(v) * MathUtils.clamp(amount * tuning.sensitivity, 0, 1)
  }
  return {
    roll: axis(0, 'ArrowLeft', 'ArrowRight'),
    pitch: axis(1, 'ArrowUp', 'ArrowDown'),
    lookX: axis(2, 'KeyA', 'KeyD'),
    lookY: axis(3, 'KeyW', 'KeyS'),
    power: Number(held(5, 'KeyE')) - Number(held(4, 'KeyQ')),
    brake: held(6, 'ShiftLeft') || keys.has('ShiftRight'),
    focus: held(6, 'ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyT'),
    fire: held(7, 'KeyF') || (gamepad?.buttons[7]?.value ?? 0) > 0.25,
    assist: held(13, 'KeyG'),
    boost: held(0, 'Space'),
    rear: held(11, 'KeyR'),
    level: held(10, 'KeyL'),
    distance: held(12, 'KeyC'),
    camera: held(3, 'KeyV'),
    pause: held(9, 'Escape') || held(8, 'KeyP') || held(1, 'Backspace'),
  }
}
