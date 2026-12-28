import type { Controller } from '../diagnostics/snapshot'
import { pollController } from '../diagnostics/live/devices'
import './controller-session.css'

const disconnected: Controller = { status: 'disconnected' }

/** Treat a controller arriving with held controls as unarmed until released. */
export function createReleaseGuard() {
  let index: number | undefined
  let ready = false
  function reset() {
    index = undefined
    ready = false
  }
  function sample(pad: Controller): Controller {
    if (pad.status !== 'connected' || pad.mapping !== 'standard') {
      reset()
      return disconnected
    }
    if (index !== pad.index) {
      index = pad.index
      ready = false
    }
    if (!ready) {
      if (pad.buttons.some(button => button.pressed || button.value > 0.25)
        || pad.axes.some(axis => Math.abs(axis) > 0.35)) return disconnected
      ready = true
    }
    return pad
  }
  return { reset, sample }
}

// Only a tab-local hint crosses navigation. Never serialize live inputs or device IDs.
const key = 'sopwith-camel.controller-session'
export function createControllerSession() {
  const guard = createReleaseGuard()
  let expected = false
  let focused = document.hasFocus()
  let index: number | undefined
  try { expected = sessionStorage.getItem(key) === 'pad' } catch { /* optional */ }
  const cue = document.createElement('div')
  cue.className = 'controller-recovery'
  cue.setAttribute('role', 'status')
  cue.hidden = true
  document.body.append(cue)

  function remember(active: boolean) {
    if (expected === active) return
    expected = active
    try { sessionStorage.setItem(key, active ? 'pad' : 'other') } catch { /* optional */ }
  }

  function requestControl() {
    if (!expected) return
    // Older Xbox hosts expose this optional hint. Modern Edge may own the mode.
    try {
      if ('gamepadInputEmulation' in navigator) navigator.gamepadInputEmulation = 'gamepad'
    } catch { /* Browser-owned input mode. */ }
  }

  function suspend() {
    focused = false
    guard.reset()
  }
  function resume() {
    focused = document.hasFocus()
    guard.reset()
    requestControl()
  }
  window.addEventListener('blur', suspend)
  window.addEventListener('focus', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('pagehide', suspend)
  window.addEventListener('gamepaddisconnected', guard.reset)
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume())
  window.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') remember(false)
    else requestControl()
  })
  window.addEventListener('keydown', () => remember(false))
  requestControl()

  function sample() {
    if (!focused || document.hidden) return disconnected
    const { controller } = pollController(navigator)
    const available = controller.status === 'connected' && controller.mapping === 'standard'
    if (available && index !== controller.index) {
      remember(true)
      requestControl()
    }
    index = available ? controller.index : undefined
    const pad = guard.sample(controller)
    if (pad.status === 'connected' && !expected && pad.buttons.some(button => button.pressed)) remember(true)
    const message = !expected || pad.status === 'connected' ? ''
      : available ? 'Release buttons and centre sticks to continue.'
        : 'Press a controller button. In Xbox Edge, switch to game controls if needed.'
    if (cue.textContent !== message) {
      cue.textContent = message
      cue.hidden = !message
    }
    if (message) {
      const host = document.querySelector('dialog[open]') ?? document.body
      if (cue.parentElement !== host) host.append(cue)
    }
    return pad
  }

  function transition() {
    guard.reset()
    // Sample immediately so a deliberate new press on the next frame is accepted.
    sample()
  }
  return { sample, transition, get index() { return index } }
}
