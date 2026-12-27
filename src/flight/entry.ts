import { attitude, guidance, tuning as groundTuning } from './ground'
import { pollController } from '../diagnostics/live/devices'
import { createPadNavigation } from '../diagnostics/gamepad-nav'
import { Music } from '../audio/music'
import { Flight } from './simulation'
import { readControls } from './input'
import { createView } from './view'
import type { WorldQualityPreset } from '../world'

const element = (id: string) => document.getElementById(id)!
const input = (id: string) => element(id) as HTMLInputElement
const dialog = document.querySelector('dialog')!
const canvas = document.querySelector('canvas')!
const keys = new Set<string>()
const nav = createPadNavigation()
const tuning = { deadZone: 0.14, sensitivity: 1 }
const music = new Music(new URL('../../Wings Over France.mp3', import.meta.url).href, () => {
  input('music').checked = false
  element('message').textContent = 'Music unavailable. Enable it again in pause settings.'
})

function start() {
  const view = createView(canvas)
  const game = new Flight(view.gear, new URLSearchParams(location.search).get('start') === 'ground' ? 'ground' : 'air')
  for (const button of document.querySelectorAll<HTMLButtonElement>('#touch [data-key]')) {
    button.onpointerdown = event => {
      button.setPointerCapture(event.pointerId)
      keys.add(button.dataset.key!)
    }
    button.onlostpointercapture = () => keys.delete(button.dataset.key!)
  }
  element('aid').onclick = () => { game.assist = !game.assist }
  const distance = element('distance') as HTMLSelectElement
  const quality = element('quality') as HTMLSelectElement
  const items = Array.from(dialog.querySelectorAll<HTMLElement>('button,select,input,a'))
  let last = performance.now()
  let previous = readControls({ status: 'disconnected' }, keys, tuning)
  let armed = false
  let touch: { id: number; x: number; y: number; pitch: number; roll: number } | undefined
  let request = 0
  let lastHud = 0
  let frames = 0
  let sample = last
  let reason = ''

  function sync() {
    element('touch').hidden = game.mode !== 'flying'
    armed = false
    keys.clear()
    touch = undefined
    nav.reset()
    last = performance.now()
    if (game.mode === 'paused') {
      element('reason').textContent = reason
      if (!dialog.open) dialog.showModal()
      element('resume').focus()
    } else dialog.close()
    element('prompt').hidden = game.mode === 'flying' || game.mode === 'paused'
    if (game.mode === 'crashed') {
      element('pause').hidden = true
      element('launch').textContent = 'Restart flight'
      element('hint').textContent = 'Crashed · A or Enter to restart'
    }
    if (game.mode === 'flying') element('pause').hidden = false
    if (game.mode === 'flying' && input('music').checked) music.play()
    else music.pause()
    lastHud = -Infinity
  }

  function fly(restart = false) {
    if (restart || game.mode === 'crashed') {
      game.restart()
      view.reset()
    }
    game.fly()
    sync()
  }

  function pause(why = '') {
    if (game.mode === 'crashed') return
    reason = why
    game.mode = 'paused'
    sync()
  }

  element('launch').onclick = () => fly()
  element('resume').onclick = () => fly()
  element('restart').onclick = () => fly(true)
  element('pause').onclick = () => pause()
  dialog.oncancel = event => { event.preventDefault(); fly() }
  quality.onchange = () => {
    view.quality(quality.value.toLowerCase() as WorldQualityPreset)
    last = performance.now()
  }
  distance.onchange = () => { view.chase.distance = distance.selectedIndex }
  input('volume').oninput = () => music.setVolume(input('volume').valueAsNumber)
  input('music').onchange = () => { element('message').textContent = '' }
  input('dead').oninput = () => { tuning.deadZone = input('dead').valueAsNumber }
  input('sensitivity').oninput = () => { tuning.sensitivity = input('sensitivity').valueAsNumber }

  function menu(action: ReturnType<typeof nav.sample>) {
    if (!action) return
    const active = document.activeElement as HTMLElement
    if (action === 'confirm') active.click()
    else if (action === 'back') fly()
    else if (action === 'down' || action === 'up') {
      const i = items.indexOf(active)
      items[(i + (action === 'down' ? 1 : -1) + items.length) % items.length]?.focus()
    } else if (action === 'right' || action === 'left') {
      const change = action === 'right' ? 1 : -1
      if (active instanceof HTMLSelectElement) {
        active.selectedIndex = (active.selectedIndex + change + active.length) % active.length
        active.dispatchEvent(new Event('change'))
      } else if (active instanceof HTMLInputElement && active.type === 'range') {
        active.stepUp(change)
        active.dispatchEvent(new Event('input'))
      }
    }
  }

  window.addEventListener('keydown', event => {
    if (dialog.open) {
      if (event.code === 'KeyP' && !event.repeat) fly()
      return
    }
    if (event.code === 'KeyP' || event.code === 'Escape') {
      event.preventDefault()
      if (!event.repeat) pause()
      return
    }
    if (event.code === 'KeyM' && !event.repeat && game.mode === 'flying') {
      const enabled = input('music')
      enabled.checked = !enabled.checked
      element('message').textContent = ''
      if (enabled.checked) music.play()
      else music.pause()
      return
    }
    if (event.code === 'Enter' && game.mode !== 'flying' && !event.repeat) {
      event.preventDefault()
      fly()
      return
    }
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault()
    if (!event.repeat) keys.add(event.code)
  })
  window.addEventListener('keyup', event => keys.delete(event.code))
  canvas.onpointerdown = event => {
    if (game.mode !== 'flying' || touch) return
    canvas.setPointerCapture(event.pointerId)
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, pitch: 0, roll: 0 }
  }
  canvas.onpointermove = event => {
    if (touch?.id !== event.pointerId) return
    const scale = Math.min(100, innerHeight * 0.2)
    touch.roll = Math.max(-1, Math.min(1, (event.clientX - touch.x) / scale))
    touch.pitch = Math.max(-1, Math.min(1, (event.clientY - touch.y) / scale))
  }
  canvas.onlostpointercapture = () => { touch = undefined }

  function hud(now: number) {
    const data = game.telemetry
    element('speedLabel').textContent = game.grounded ? 'Ground' : 'Airspeed'
    const aid = game.assist && !game.grounded ? guidance(game.state, data.climbRate) : undefined
    const heading = (Math.round(-attitude(game.state).y * 180 / Math.PI) + 360) % 360
    const sector = ['N','NE','E','SE','S','SW','W','NW'][Math.round(heading / 45) % 8]
    element('heading').textContent = sector + ' ' + String(heading).padStart(3, '0') + '°'
    element('tape').style.backgroundPositionX = -heading + 'px'
    element('speed').textContent = String(Math.round(data.airspeed * 2.23694))
    element('height').textContent = String(Math.round(Math.max(0, game.grounded ? 0 : game.clearance) * 3.28084))
    element('power').textContent = game.boosting ? '100' : String(Math.round(game.throttle * 100))
    element('level').textContent = game.leveling ? 'On' : 'Off'
    element('warnings').textContent = game.mode === 'crashed' || game.mode === 'ready' ? '' : [
      game.serviceEligible ? 'Aircraft ready for service' : game.grounded && game.phase,
      game.braking && 'BRAKE',
      game.grounded && game.landing && game.landing + ' landing',
      game.phase === 'Takeoff roll' && game.state.speed >= groundTuning.rotate && 'Pull back',
      aid?.text, game.assist && game.grounded && 'Aid on',
      game.boosting && 'BOOST',
      !game.grounded && data.stalled && 'STALL',
      !game.grounded && data.climbRate <= 0 && game.clearance < 35 && (!aid || aid.distance > 500 || data.climbRate < -4) && 'PULL UP',
      game.returning ? 'RETURNING TO SECTOR' : game.range > 1450 && 'SECTOR EDGE',
    ].filter(Boolean).join(' · ')
    if (now - sample >= 500) {
      element('fps').textContent = input('showFps').checked ? Math.round(frames * 1000 / (now - sample)) + ' FPS' : ''
      frames = 0
      sample = now
    }
    lastHud = now
  }

  function frame(now: number) {
    if (document.hidden) return
    request = requestAnimationFrame(frame)
    const dt = Math.max(0, Math.min(0.2, (now - last) / 1000))
    last = now
    const { controller } = pollController(navigator)
    const mode = game.mode
    game.controller(controller.status === 'connected' ? controller.index : undefined)
    if (game.mode !== mode) pause('Controller disconnected. Reconnect or use the keyboard to resume.')
    const controls = readControls(controller, keys, tuning)
    if (touch) Object.assign(controls, { pitch: touch.pitch, roll: touch.roll })
    const action = nav.sample(controller, now)
    if (game.mode === 'paused') menu(action)
    else if (controls.pause && !previous.pause) pause()
    else if (game.mode !== 'flying') {
      if (action === 'confirm' || (keys.has('Space') && !previous.boost)) fly()
    } else {
      if (!controls.boost) armed = true
      if (controls.assist && !previous.assist) game.assist = !game.assist
      if (controls.level && !previous.level) game.leveling = !game.leveling
      if (controls.distance && !previous.distance) {
        distance.selectedIndex = view.chase.distance = (view.chase.distance + 1) % 3
      }
      game.advance(dt, { ...controls, boost: armed && controls.boost })
      if (game.mode !== 'flying') sync()
    }
    previous = controls
    frames++
    if (now - lastHud >= 80) hud(now)
    view.draw(game, controls, game.mode === 'flying' ? dt : 0)
  }
  window.addEventListener('resize', view.resize)
  window.addEventListener('blur', () => {
    keys.clear()
    if (game.mode === 'flying') pause('Window inactive')
  })
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(request)
    if (document.hidden) {
      if (game.mode === 'flying') pause('Flight suspended')
    } else {
      last = performance.now()
      request = requestAnimationFrame(frame)
    }
  })
  window.addEventListener('pagehide', event => {
    music.pause()
    if (!event.persisted) {
      cancelAnimationFrame(request)
      view.dispose()
    }
  })
  request = requestAnimationFrame(frame)
}

try {
  start()
} catch (error) {
  console.error(error)
  element('prompt').innerHTML = '<a href="/">Return home</a>'
  element('message').textContent = 'Unable to start flight. Check WebGL 2 support in diagnostics.'
}
