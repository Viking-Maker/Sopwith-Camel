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
export function createControllerSession(onWindowInactive?: () => void, flightTuning?: { readonly deadZone: number }) {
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

  // During flight a momentary window blur must not disarm a held trigger.
  // Visibility changes and pagehide still suspend the session immediately.
  // iPadOS may identify as a Mac. During a flight, a visible page can
  // continue receiving gamepad samples while browser chrome has focus.
  const ipadFlight = !!onWindowInactive && (/iPad/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  let controllerBlur = false
  let lastFlightInput = -Infinity
  let steering = false
  function clearFlightInput() {
    steering = false
    lastFlightInput = -Infinity
    controllerBlur = false
  }
  function noteInput(controller: Controller) {
    if (controller.status !== 'connected') return
    // A pilot may release the button, keep steering for several seconds,
    // then centre the stick. Timestamp that edge, never a resting axis.
    const deflection = Math.max(Math.abs(controller.axes[0] ?? 0), Math.abs(controller.axes[1] ?? 0))
    const deadZone = flightTuning?.deadZone ?? 0.14
    const centred = steering && deflection <= deadZone
    if (centred) steering = false
    else if (deflection > deadZone + 0.04) steering = true
    if (centred || [4, 5, 7].some(i => controller.buttons[i]?.pressed || (controller.buttons[i]?.value ?? 0) > 0.25)) {
      lastFlightInput = performance.now()
    }
  }
  function samePadVisible() {
    if (!ipadFlight || document.hidden || index === undefined) return false
    const { controller } = pollController(navigator)
    if (controller.status !== 'connected' || controller.mapping !== 'standard' || controller.index !== index) return false
    noteInput(controller)
    return true
  }
  let blurTimer: number | undefined
  function cancelBlur() {
    if (blurTimer !== undefined) window.clearTimeout(blurTimer)
    blurTimer = undefined
  }
  function suspend() {
    cancelBlur()
    clearFlightInput()
    focused = false
    guard.reset()
  }
  function resume() {
    cancelBlur()
    clearFlightInput()
    focused = document.hasFocus()
    guard.reset()
    requestControl()
  }
  function inactive() {
    suspend()
    onWindowInactive?.()
  }
  window.addEventListener('blur', () => {
    if (!onWindowInactive || !focused || document.hidden || index === undefined) {
      inactive()
      return
    }
    // Repeated blur events cannot extend the deadline.
    if (blurTimer !== undefined) return
    // Rendering may stall between the stick release and the blur deadline.
    const blurredAt = performance.now()
    const hadPad = samePadVisible()
    blurTimer = window.setTimeout(() => {
      blurTimer = undefined
      if (!document.hidden && document.hasFocus()) return
      // Accommodate a flight input arriving just before or after blur. Do not
      // reset the release guard while the pilot is holding a flight control.
      if (hadPad && samePadVisible() && (controllerBlur || blurredAt - lastFlightInput <= 200)) {
        controllerBlur = true
        return
      }
      inactive()
    }, 150)
  })
  window.addEventListener('focus', () => {
    // A delayed focus event may follow a timer that already saw focus.
    // Preserve the release guard for the same active iPad session only.
    if (focused && samePadVisible()) {
      controllerBlur = false
      cancelBlur()
      return
    }
    if (blurTimer !== undefined && !document.hidden && document.hasFocus()) {
      cancelBlur()
      return
    }
    resume()
  })
  window.addEventListener('pageshow', resume)
  window.addEventListener('pagehide', suspend)
  window.addEventListener('gamepaddisconnected', event => {
    if (event.gamepad.index === index) guard.reset()
  })
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume())
  window.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') remember(false)
    else requestControl()
  })
  window.addEventListener('keydown', () => remember(false))
  requestControl()

  let sampleState = 'waiting'
  function sample() {
    // If focus arrived before hasFocus() changed, recover via the normal
    // release guard even if the browser never sends another focus event.
    if (ipadFlight && !focused && !document.hidden && document.hasFocus()) resume()
    if (!focused || document.hidden) {
      sampleState = 'suspended'
      return disconnected
    }
    const { controller } = pollController(navigator)
    const available = controller.status === 'connected' && controller.mapping === 'standard'
    if (ipadFlight) {
      if (!available || index !== controller.index) {
        clearFlightInput()
      }
      if (available) noteInput(controller)
    }
    if (available && index !== controller.index) {
      remember(true)
      requestControl()
    }
    index = available ? controller.index : undefined
    const pad = guard.sample(controller)
    sampleState = !available ? 'unavailable' : pad.status === 'connected' ? 'live' : 'release guard'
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
  function recoverFromTap(canvas: HTMLCanvasElement) {
    if (!ipadFlight || document.hidden) return
    remember(true)
    canvas.tabIndex = -1
    canvas.focus({ preventScroll: true })
    // Use the same release guard as a fresh connection. If the browser
    // still owns focus, sample() will retry when the document gets it back.
    resume()
    sample()
  }

  return {
    sample, transition, recoverFromTap,
    get needsFocus() { return ipadFlight && index !== undefined && !document.hidden && !document.hasFocus() },
    get sampleState() { return sampleState },
    get index() { return index },
  }
}
