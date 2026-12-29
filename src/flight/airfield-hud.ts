import './airfield.css'
import { createServicePanel } from '../campaign/presentation/service-panel'
import type { Service } from '../simulation/airfield'
import { AirfieldDrill, approach, type AirfieldRecord, type GroundOperations } from './airfield-drill'
import type { Flight } from './simulation'
import { isPointInServiceZone } from '../world/terrain'

const key = 'sopwith.airfield-drill.v1'
export function loadDrill(game: Flight) {
  try {
    const saved = sessionStorage.getItem(key)
    if (saved) return new AirfieldDrill(game, JSON.parse(saved) as AirfieldRecord)
  } catch { /* Storage can be unavailable or contain a stale record. */ }
  return new AirfieldDrill(game)
}

function percent(value: number) { return Math.floor(value * 100) + '%' }

export function createWorkshop(drill: GroundOperations & { readonly flight: Flight, guidance?(): string }) {
  const flight = drill.flight
  const panel = createServicePanel()
  const root = document.createElement('aside')
  root.className = 'workshop'
  root.hidden = true
  const stock = document.createElement('div')
  const choices = document.createElement('div')
  choices.className = 'workshop-actions'
  const legend = document.createElement('small')
  legend.textContent = '← → Choose · X / Enter · Throttle to depart'
  root.append(stock, panel.element, choices, legend)
  document.body.append(root)
  let selected = 0
  let previous = ''
  let saved = true
  function save() {
    if (!(drill instanceof AirfieldDrill)) return
    try {
      sessionStorage.setItem(key, JSON.stringify({ aircraft: drill.snapshot.aircraft }))
    } catch { saved = false }
  }
  window.addEventListener('pagehide', save)
  let lastSave = 0
  let lastEvent = drill.event

  function items() {
    return Array.from(choices.querySelectorAll<HTMLButtonElement>('button:enabled'))
  }
  function select(delta: number) {
    const list = items()
    if (!list.length) return
    selected = (selected + delta + list.length) % list.length
    list.forEach((b, i) => b.setAttribute('aria-pressed', String(i === selected)))
  }
  function input(command: 'left' | 'right' | 'confirm') {
    if (!drill.ready || flight.mode !== 'flying') return
    if (command === 'confirm') items()[selected]?.click()
    else select(command === 'left' ? -1 : 1)
  }
  function button(label: string, action?: Service) {
    const b = document.createElement('button')
    b.textContent = label
    b.disabled = !!action && !!drill.blocked(action)
    b.onclick = () => {
      if (flight.mode !== 'flying') return
      if (action) drill.request(action)
      else drill.cancel()
      update()
    }
    choices.append(b)
  }

  function telemetry() {
    const { aircraft } = drill.snapshot
    const frame = aircraft.find(a => a.id === drill.aircraftId)
    return frame ? {
      serial: frame.id,
      fuel: frame.fuel,
      stores: frame.stores,
      pilot: frame.damage.condition.pilot,
      guidance: drill.guidance?.(),
    } : null
  }

  function update() {
    const now = performance.now()
    if (drill.event !== lastEvent || now - lastSave > 1000) {
      save()
      lastSave = now
      lastEvent = drill.event
    }
    const { aircraft, jobs, fields } = drill.snapshot
    const frame = aircraft.find(a => a.id === drill.aircraftId)!
    const job = jobs[0]
    const showWorkshop = (flight.mode === 'flying' && (flight.grounded || !!job || !!drill.event))
      || (flight.mode === 'crashed' && !!drill.event)
    root.hidden = !showWorkshop
    if (root.hidden) return
    const spare = drill instanceof AirfieldDrill ? aircraft.find(a => a.id !== drill.aircraftId)
      : aircraft.find(a => a.availability === 'available')
    const ready = drill.ready && flight.mode === 'flying'
    const { x, z } = flight.state.position
    const taxi = isPointInServiceZone(x, z) ? 'Idle throttle · Hold brake'
      : 'Green apron · ' + Math.round(Math.hypot(approach.x - x, z)) + ' m · ' +
        (Math.round(Math.atan2(approach.x - x, z) * 180 / Math.PI) + 360) % 360 + '°'
    let cue = ''
    if (!flight.grounded) cue = 'Gold strip · Green service apron'
    else if (!flight.landing || flight.throttle >= 0.8) cue = 'Full power · Pull back at 47 mph'
    else if (!ready) cue = taxi
    if (drill.guidance && !flight.grounded) cue = ''
    const line = [frame.id, 'Fuel ' + percent(frame.fuel), 'Ammo ' + percent(frame.stores),
      cue, !saved && 'Unsaved'].filter(Boolean).join(' · ')
    if (stock.textContent !== line) stock.textContent = line
    panel.element.hidden = !job && !drill.event
    panel.update(job ? { kind: 'working', job, facility: fields[0]!.facility }
      : drill.event ? { kind: 'finished', event: drill.event } : { kind: 'idle' })
    const signature = [ready, job?.action.kind, frame.id, spare?.id, spare?.availability,
      frame.damage.hitCount, frame.damage.condition.pilot, frame.fuel === 1, frame.stores === 1,
      drill.blocked({ kind: 'repair' })].join('/')
    if (signature === previous) return
    previous = signature
    choices.replaceChildren()
    legend.hidden = !ready
    if (!ready) return
    if (job) button('Cancel ' + job.action.kind)
    else {
      button('Repair', { kind: 'repair' })
      button('Refuel', { kind: 'refuel' })
      button('Rearm', { kind: 'rearm' })
      button('Treat pilot', { kind: 'treat' })
      if (spare) button('Switch · ' + spare.id + ' · ' + spare.availability.replace('-', ' '),
        { kind: 'switch', targetId: spare.id })
    }
    selected = 0
    select(0)
  }

  function restart() {
    window.removeEventListener('pagehide', save)
    try { sessionStorage.removeItem(key) } catch { /* No saved run. */ }
    location.reload()
  }
  return { input, update, restart, telemetry }
}
