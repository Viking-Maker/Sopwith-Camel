import { attitude, guidance, tuning as groundTuning } from './ground'
import { pollController } from '../diagnostics/live/devices'
import { createPadNavigation } from '../diagnostics/gamepad-nav'
import { Music } from '../audio/music'
import { createGunAudio } from '../audio/gun-sfx'
import { Flight } from './simulation'
import { readControls } from './input'
import { createView } from './view'
import { GunnerySession } from './gunnery'
import { FirstContactEncounter } from './encounter'
import type { Difficulty } from '../ai'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import type { WorldQualityPreset } from '../world'
import { Quaternion, Vector3 } from 'three'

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

function parseDifficulty(raw: string | null): Difficulty {
  if (raw === 'Regular' || raw === 'Veteran' || raw === 'Recruit') return raw
  return 'Recruit'
}

function start() {
  const params = new URLSearchParams(location.search)
  const startMode = params.get('start') === 'ground' ? 'ground' : 'air'
  const initialEncounter = params.get('encounter') === '1' || params.get('encounter') === 'true'
  const initialPractice = !initialEncounter && (params.get('practice') === '1' || params.get('practice') === 'true')
  const initialDifficulty = parseDifficulty(params.get('difficulty'))

  const view = createView(canvas)
  const game = new Flight(view.gear, startMode)
  const gunnery = new GunnerySession({
    muzzles: view.muzzles,
    practiceEnabled: initialPractice,
  })
  view.setEnemyEnabled(initialEncounter)
  const encounter = new FirstContactEncounter({
    enabled: initialEncounter,
    difficulty: initialDifficulty,
    muzzles: view.enemyMuzzles ?? undefined,
    playerSpawn: game.state,
  })
  game.damage = encounter.playerDamage
  view.attachPracticeRange(gunnery.practiceTargets)
  // Keep the flight soundtrack behind the guns at every master volume.
  const musicLevel = 0.4
  const gunAudio = createGunAudio(input('volume').valueAsNumber)
  music.setVolume(input('volume').valueAsNumber * musicLevel)

  input('encounter').checked = initialEncounter
  input('practice').checked = initialPractice
  const difficultySelect = element('difficulty') as HTMLSelectElement
  difficultySelect.value = initialDifficulty
  element('modeSubtitle').textContent = initialEncounter
    ? 'First Contact'
    : initialPractice
      ? 'Target Practice'
      : 'Free Flight'
  element('practiceHud').hidden = !initialPractice
  element('encounterHud').hidden = !initialEncounter
  element('focusBtn').hidden = !initialEncounter

  const touchButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#touch [data-key]'))
  for (const button of touchButtons) {
    const keyCode = button.dataset.key!
    const releaseKey = () => {
      keys.delete(keyCode)
      button.classList.remove('pressed')
    }
    button.onpointerdown = event => {
      event.stopPropagation()
      try { button.setPointerCapture(event.pointerId) } catch { /* synthetic pointer event fallback */ }
      keys.add(keyCode)
      button.classList.add('pressed')
      if (keyCode === 'KeyF') gunAudio.unlock()
    }
    button.onpointerup = releaseKey
    button.onpointercancel = releaseKey
    button.onlostpointercapture = releaseKey
  }
  element('aid').onclick = () => { game.assist = !game.assist }
  const distance = element('distance') as HTMLSelectElement
  const quality = element('quality') as HTMLSelectElement
  const items = Array.from(dialog.querySelectorAll<HTMLElement>('button,select,input,a'))
  let last = performance.now()
  let previous = readControls({ status: 'disconnected' }, keys, tuning)
  let previousPracticeRestart = false
  let armed = false
  let touch: { id: number; x: number; y: number; pitch: number; roll: number } | undefined
  let request = 0
  let lastHud = 0
  let frames = 0
  let sample = last
  let reason = ''
  let frozen = false

  function clearTouchStates() {
    for (const button of touchButtons) button.classList.remove('pressed')
  }

  function sync() {
    element('touch').hidden = game.mode !== 'flying'
    armed = false
    keys.clear()
    clearTouchStates()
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
    if (game.mode === 'flying') {
      element('pause').hidden = false
      gunAudio.resume()
    } else {
      element('practiceComplete').hidden = true
      gunAudio.suspend()
    }
    if (game.mode === 'flying' && input('music').checked) music.play()
    else music.pause()
    lastHud = -Infinity
  }

  function syncModeLabels() {
    element('modeSubtitle').textContent = encounter.active
      ? 'First Contact'
      : gunnery.practiceEnabled
        ? 'Target Practice'
        : 'Free Flight'
    element('practiceHud').hidden = !gunnery.practiceEnabled
    element('encounterHud').hidden = !encounter.active
    element('focusBtn').hidden = !encounter.active
    if (!gunnery.practiceEnabled) element('practiceComplete').hidden = true
    if (!encounter.active) {
      element('enemyMarker').hidden = true
      element('enemyOffscreen').hidden = true
      element('leadPip').hidden = true
      element('incomingDir').hidden = true
      element('hitVignette').style.opacity = '0'
    }
  }

  function fly(restart = false) {
    gunAudio.unlock()
    if (restart || game.mode === 'crashed') {
      game.restart()
      gunnery.reset()
      encounter.reset(game.state)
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
  element('restartPractice').onclick = () => fly(true)
  element('pause').onclick = () => pause()
  dialog.oncancel = event => { event.preventDefault(); fly() }
  quality.onchange = () => {
    view.quality(quality.value.toLowerCase() as WorldQualityPreset)
    gunnery.setMuzzles(view.muzzles)
    if (view.enemyMuzzles) encounter.setMuzzles(view.enemyMuzzles)
    last = performance.now()
  }
  distance.onchange = () => { view.chase.distance = distance.selectedIndex }
  // Switching modes resets the encounter. Only an explicit restart may clear damage.
  function keepDamagedSortie() {
    if (!encounter.active || !encounter.playerDamage.isDamaged) return false
    input('encounter').checked = true
    input('practice').checked = false
    element('reason').textContent = 'Aircraft damaged. Restart the flight before changing modes.'
    return true
  }
  input('encounter').onchange = () => {
    if (keepDamagedSortie()) return
    const enabled = input('encounter').checked
    if (enabled && input('practice').checked) {
      input('practice').checked = false
      gunnery.setPracticeEnabled(false)
    }
    view.setEnemyEnabled(enabled)
    if (view.enemyMuzzles) encounter.setMuzzles(view.enemyMuzzles)
    encounter.setEnabled(enabled, game.state)
    syncModeLabels()
    view.markDirty()
    lastHud = -Infinity
  }
  difficultySelect.onchange = () => {
    encounter.setDifficulty(parseDifficulty(difficultySelect.value))
    lastHud = -Infinity
  }
  input('practice').onchange = () => {
    if (keepDamagedSortie()) return
    const enabled = input('practice').checked
    if (enabled && input('encounter').checked) {
      input('encounter').checked = false
      view.setEnemyEnabled(false)
      encounter.setEnabled(false, game.state)
    }
    gunnery.setPracticeEnabled(enabled)
    syncModeLabels()
    view.markDirty()
    lastHud = -Infinity
  }
  input('volume').oninput = () => {
    const vol = input('volume').valueAsNumber
    music.setVolume(vol * musicLevel)
    gunAudio.setVolume(vol)
  }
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
    if (event.code === 'Enter' && !event.repeat) {
      if (game.mode !== 'flying') {
        event.preventDefault()
        fly()
        return
      }
      if (gunnery.practiceComplete) {
        event.preventDefault()
        fly(true)
        return
      }
    }
    if (event.code === 'KeyF') gunAudio.unlock()
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault()
    if (!event.repeat) keys.add(event.code)
  })
  window.addEventListener('keyup', event => keys.delete(event.code))
  canvas.onpointerdown = event => {
    if (game.mode !== 'flying' || touch) return
    try { canvas.setPointerCapture(event.pointerId) } catch { /* synthetic pointer event fallback */ }
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, pitch: 0, roll: 0 }
  }
  canvas.onpointermove = event => {
    if (touch?.id !== event.pointerId) return
    const scale = Math.min(100, innerHeight * 0.2)
    touch.roll = Math.max(-1, Math.min(1, (event.clientX - touch.x) / scale))
    touch.pitch = Math.max(-1, Math.min(1, (event.clientY - touch.y) / scale))
  }
  const releaseCanvasTouch = (event: PointerEvent) => {
    if (touch?.id === event.pointerId) touch = undefined
  }
  canvas.onpointerup = releaseCanvasTouch
  canvas.onpointercancel = releaseCanvasTouch
  canvas.onlostpointercapture = () => { touch = undefined }

  function updateReticle() {
    const sight = view.gunsight
    const reticle = element('reticle')
    reticle.hidden = !sight.visible || game.mode === 'crashed'
    if (!reticle.hidden) {
      reticle.style.left = `${sight.x.toFixed(2)}%`
      reticle.style.top = `${sight.y.toFixed(2)}%`
    }
    const g = gunnery.getHudSnapshot()
    reticle.dataset.overheat = g.overheated ? 'true' : 'false'

    const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
    const marker = element('enemyMarker')
    const offscreen = element('enemyOffscreen')
    const leadPip = element('leadPip')
    const incomingDir = element('incomingDir')
    const hitVignette = element('hitVignette')

    if (eHud && game.mode !== 'crashed') {
      const proj = view.combatProjection
      const distText = `${Math.round(eHud.distanceMeters)}m`
      if (proj.enemy.visible && proj.enemy.onScreen) {
        marker.hidden = false
        offscreen.hidden = true
        marker.style.left = `${proj.enemy.x.toFixed(2)}%`
        marker.style.top = `${proj.enemy.y.toFixed(2)}%`
        element('enemyTagDist').textContent = distText
      } else if (proj.enemy.visible) {
        marker.hidden = true
        offscreen.hidden = false
        offscreen.style.left = `${proj.enemy.x.toFixed(2)}%`
        offscreen.style.top = `${proj.enemy.y.toFixed(2)}%`
        const arrow = offscreen.querySelector<HTMLElement>('.arrow')!
        arrow.style.transform = `rotate(${proj.enemy.angleDeg.toFixed(1)}deg)`
        element('enemyOffscreenDist').textContent = distText
      } else {
        marker.hidden = true
        offscreen.hidden = true
      }

      if (proj.lead.visible && proj.lead.onScreen) {
        leadPip.hidden = false
        leadPip.style.left = `${proj.lead.x.toFixed(2)}%`
        leadPip.style.top = `${proj.lead.y.toFixed(2)}%`
      } else {
        leadPip.hidden = true
      }

      hitVignette.style.opacity = eHud.incomingHitFlash > 0.01
        ? (eHud.incomingHitFlash * 0.85).toFixed(2)
        : '0'
      if (proj.incomingAngleDeg !== null && eHud.incomingHitFlash > 0.04) {
        incomingDir.hidden = false
        incomingDir.style.transform = `translate(-50%, -50%) rotate(${proj.incomingAngleDeg.toFixed(1)}deg)`
      } else {
        incomingDir.hidden = true
      }
    } else {
      marker.hidden = true
      offscreen.hidden = true
      leadPip.hidden = true
      incomingDir.hidden = true
      hitVignette.style.opacity = '0'
    }
  }

  function hud(now: number) {
    const data = game.telemetry
    const g = gunnery.getHudSnapshot()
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

    // Compact gun heat & overheat recovery readout
    const heatPct = Math.round(Math.max(0, Math.min(1, g.heat)) * 100)
    element('gunHeatBar').style.width = `${heatPct}%`
    const gunState = g.overheated
      ? (g.heat < 0.72 ? 'cooling' : 'overheated')
      : g.heat >= 0.75
        ? 'hot'
        : g.heat >= 0.4
          ? 'warm'
          : 'cool'
    element('gunCell').dataset.state = gunState
    element('gunState').textContent =
      gunState === 'overheated'
        ? 'Overheat'
        : gunState === 'cooling'
          ? 'Cooling'
          : gunState === 'hot'
            ? 'Hot'
            : 'Ready'

    // Mode counters
    element('modeSubtitle').textContent = encounter.active
      ? 'First Contact'
      : g.practiceEnabled
        ? 'Target Practice'
        : 'Free Flight'
    element('practiceHud').hidden = !g.practiceEnabled
    if (g.practiceEnabled) {
      element('targetsCount').textContent = `${g.targetsDestroyed} / ${g.targetsTotal}`
    }
    element('encounterHud').hidden = !encounter.active
    if (encounter.active) {
      const liveDist = encounter.enemyState.position.distanceTo(game.state.position)
      element('enemyRange').textContent = `${Math.round(liveDist)} m`
      element('combatHits').textContent = String(encounter.playerHitsOnEnemy)
    }
    element('practiceComplete').hidden = !(g.practiceComplete && game.mode === 'flying')

    const partState = (val: number, lost = false) =>
      lost ? 'lost' : val < 0.35 ? 'critical' : val < 0.72 ? 'damaged' : 'intact'

    const damagePlate = element('damagePlate')
    damagePlate.hidden = !encounter.active
    let pDmgSnap: ReturnType<typeof encounter.getPlayerDamageSnapshot> | null = null
    let eDmgSnap: ReturnType<typeof encounter.getEnemyDamageSnapshot> | null = null
    if (encounter.active) {
      pDmgSnap = encounter.getPlayerDamageSnapshot(game.serviceEligible)
      eDmgSnap = encounter.getEnemyDamageSnapshot()
      const c = pDmgSnap.condition
      element('dmgEngine').setAttribute('data-state', partState(c.engine))
      element('dmgGuns').setAttribute('data-state', partState(c.guns))
      element('dmgFuel').setAttribute('data-state', partState(c.fuel))
      element('dmgStructure').setAttribute('data-state', partState(c.structure))
      element('dmgWingLeft').setAttribute('data-state', partState(c.leftWing, pDmgSnap.wingDetached === 'left'))
      element('dmgWingRight').setAttribute('data-state', partState(c.rightWing, pDmgSnap.wingDetached === 'right'))
      element('dmgTail').setAttribute('data-state', partState(c.tail))

      const pilotBar = element('pilotHealthBar')
      pilotBar.style.width = `${Math.round(c.pilot * 100)}%`
      pilotBar.setAttribute('data-state', partState(c.pilot))

      element('damageStatus').textContent = pDmgSnap.destroyed
        ? 'Down'
        : pDmgSnap.onFire
          ? 'On fire'
          : pDmgSnap.engineFailed
            ? 'Engine out'
            : pDmgSnap.smokeLevel === 'heavy'
              ? 'Critical'
              : encounter.playerDamage.isDamaged
                ? 'Damaged'
                : 'Intact'
    }

    element('warnings').textContent = game.mode === 'crashed' || game.mode === 'ready' ? '' : [
      game.serviceEligible ? 'Aircraft ready for service' : game.grounded && game.phase,
      game.braking && 'BRAKE',
      g.overheated && 'GUNS OVERHEATED',
      pDmgSnap?.onFire && 'FIRE',
      pDmgSnap?.leakingFuel && !pDmgSnap.onFire && 'FUEL LEAK',
      pDmgSnap?.engineFailed && !pDmgSnap.destroyed && 'ENGINE FAILED · GLIDE',
      pDmgSnap && !pDmgSnap.engineFailed && pDmgSnap.condition.engine < 0.65 && 'ENGINE DAMAGED',
      pDmgSnap && pDmgSnap.condition.pilot < 0.65 && !pDmgSnap.destroyed && 'PILOT INJURED',
      pDmgSnap?.destroyed && `AIRCRAFT ${pDmgSnap.outcome.replace('-', ' ').toUpperCase()}`,
      eDmgSnap?.destroyed && `ENEMY DOWN · ${eDmgSnap.outcome.replace('-', ' ').toUpperCase()}`,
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

  let lastSputterAudio = 0
  let lastFireAudio = 0

  function stepSimulationTick(flight: Flight, tickControls: ReturnType<typeof readControls>) {
    if (encounter.active) {
      encounter.stepFromFlight(flight)
      const allowPlayerFire = encounter.playerDamage.shouldAllowFire(!!tickControls.fire)
      gunnery.stepFromFlight(
        flight,
        allowPlayerFire,
        undefined,
        [encounter.currentEnemyTarget],
        impact => encounter.recordPlayerHitOnEnemy(impact, flight.previous.position),
      )
    } else {
      gunnery.stepFromFlight(flight, !!tickControls.fire)
    }
  }

  function processGunneryEvents() {
    const { shots, impacts, overheatJustTriggered } = gunnery.drainEvents()
    if (shots.length > 0 || impacts.length > 0) {
      view.ingestGunEvents(shots, impacts)
    }
    for (const shot of shots) gunAudio.playShot(shot.gun, shot.tracer)
    for (const impact of impacts) {
      if (impact.targetId) gunAudio.playTargetHit(impact.destroyedTarget)
    }
    if (overheatJustTriggered) gunAudio.playOverheat()

    if (encounter.active) {
      const eEvents = encounter.drainEvents()
      if (eEvents.shots.length > 0 || eEvents.impacts.length > 0) {
        view.ingestGunEvents(eEvents.shots, eEvents.impacts)
      }
      if (eEvents.damageApplied.length > 0) {
        view.ingestDamageEvents(eEvents.damageApplied)
        for (const dmg of eEvents.damageApplied) {
          if (dmg.aircraftId === 'camel-1') gunAudio.playWoodFabricDamage()
          if (dmg.newlyDestroyed) gunAudio.playStructuralFailure()
        }
      }
      const dist = encounter.lastSeparationMeters
      for (const shot of eEvents.shots) gunAudio.playEnemyShot(shot.gun, shot.tracer, dist)
      for (const impact of eEvents.impacts) {
        if (impact.targetId === 'camel-1') gunAudio.playIncomingHit()
      }
      for (const nm of eEvents.nearMisses) {
        gunAudio.playNearMiss(nm.distanceMeters)
      }

      const nowMs = performance.now()
      const pMod = encounter.playerDamage.getControlModifiers()
      if (pMod.engineSputter > 0.25 && nowMs - lastSputterAudio > 260) {
        lastSputterAudio = nowMs
        gunAudio.playEngineSputter(pMod.engineSputter)
      }
      if (encounter.playerDamage.isOnFire && nowMs - lastFireAudio > 280) {
        lastFireAudio = nowMs
        gunAudio.playFireCrackle()
      }
    }
  }

  function frame(now: number) {
    if (document.hidden) return
    request = requestAnimationFrame(frame)
    if (frozen) {
      last = now
      return
    }
    const dt = Math.max(0, Math.min(0.2, (now - last) / 1000))
    last = now
    const { controller } = pollController(navigator)
    const mode = game.mode
    game.controller(controller.status === 'connected' ? controller.index : undefined)
    if (game.mode !== mode) pause('Controller disconnected. Reconnect or use the keyboard to resume.')
    const controls = readControls(controller, keys, tuning)
    if (touch) Object.assign(controls, { pitch: touch.pitch, roll: touch.roll })
    const action = nav.sample(controller, now)
    const practiceRestartPad = controller.status === 'connected' && !!controller.buttons[2]?.pressed
    if (game.mode === 'paused') menu(action)
    else if (controls.pause && !previous.pause) pause()
    else if (game.mode !== 'flying') {
      if (action === 'confirm' || (keys.has('Space') && !previous.boost)) fly()
    } else {
      if (gunnery.practiceComplete && practiceRestartPad && !previousPracticeRestart) {
        fly(true)
      } else {
        if (!controls.boost) armed = true
        if (controls.fire && !previous.fire) gunAudio.unlock()
        if (controls.assist && !previous.assist) game.assist = !game.assist
        if (controls.level && !previous.level) game.leveling = !game.leveling
        if (controls.distance && !previous.distance) {
          distance.selectedIndex = view.chase.distance = (view.chase.distance + 1) % 3
        }
        game.advance(dt, { ...controls, boost: armed && controls.boost }, (flight, tickControls) => {
          stepSimulationTick(flight, tickControls as ReturnType<typeof readControls>)
        })
        processGunneryEvents()
        if (game.mode !== 'flying') {
          if (game.mode === 'crashed') gunAudio.playGroundImpact()
          sync()
        }
      }
    }
    gunAudio.updateEnemyEngine(
      encounter.lastSeparationMeters,
      encounter.enemyState.speed,
      encounter.active && game.mode === 'flying',
    )
    previousPracticeRestart = practiceRestartPad
    previous = controls
    frames++
    const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
    view.draw(game, controls, game.mode === 'flying' ? dt : 0, gunnery, true, encounter, eHud)
    updateReticle()
    if (now - lastHud >= 80) hud(now)
  }

  // Expose read-only telemetry & deterministic inspection helpers for automated tests and visual review.
  let debugShotSeq = 90000
  ;(window as unknown as Record<string, unknown>).__FLIGHT__ = {
    getState() {
      const g = gunnery.getHudSnapshot()
      const data = game.telemetry
      const e = encounter.active ? encounter.getHudSnapshot(game.state) : null
      return {
        mode: game.mode,
        grounded: game.grounded,
        speed: data.airspeed,
        clearance: game.clearance,
        position: { x: game.state.position.x, y: game.state.position.y, z: game.state.position.z },
        rollRate: game.state.rollRate,
        pitchRate: game.state.pitchRate,
        ...g,
        activeProjectiles: gunnery.projectiles.length + (encounter.active ? encounter.projectiles.length : 0),
        encounterActive: encounter.active,
        enemy: e,
        playerDamage: encounter.active ? encounter.getPlayerDamageSnapshot(game.serviceEligible) : null,
        enemyDamage: encounter.active ? encounter.getEnemyDamageSnapshot() : null,
        combatProjection: view.combatProjection,
        targets: gunnery.practiceTargets.map(t => ({
          id: t.spec.id,
          name: t.spec.name,
          position: t.spec.position,
          health: t.health,
          maxHealth: t.spec.maxHealth,
          destroyed: t.destroyed,
        })),
        gunEffects: view.gunEffectsStats(),
        damageEffects: view.damageEffectsStats(),
        render: view.renderInfo(),
        gunsight: view.gunsight,
      }
    },
    applyTestDamage(
      target: 'player' | 'enemy',
      component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
      hits = 1,
    ) {
      if (!encounter.active) return null
      const tracker = target === 'player' ? encounter.playerDamage : encounter.enemyDamage
      const pose = target === 'player' ? game.state : encounter.enemyState
      const appliedEvents = []
      for (let i = 0; i < hits; i++) {
        const applied = tracker.applyDamageEvent(
          {
            tick: i,
            timeSeconds: 0,
            shooterId: target === 'player' ? 'dr1-1' : 'camel-1',
            shooterTeam: target === 'player' ? 'DE' : 'RFC',
            targetId: target === 'player' ? 'camel-1' : 'dr1-1',
            targetTeam: target === 'player' ? 'RFC' : 'DE',
            projectileId: ++debugShotSeq,
            gun: 'left',
            tracer: true,
            position: { x: pose.position.x, y: pose.position.y, z: pose.position.z },
            shooterPosition: { x: pose.position.x, y: pose.position.y, z: pose.position.z + 50 },
            damage: 10,
            fraction: 0.5,
          },
          pose.position,
          pose.orientation,
          component,
        )
        if (applied) appliedEvents.push(applied)
      }
      view.ingestDamageEvents(appliedEvents)
      const eHud = encounter.getHudSnapshot(game.state)
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear: false, level: false, distance: false, pause: false,
      }
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud)
      hud(performance.now())
      return tracker.getSnapshot(game.serviceEligible)
    },
    aimAtTarget(targetId: string, distanceMeters = 120) {
      const target = gunnery.practiceTargets.find(t => t.spec.id === targetId)
      if (!target) return false
      const pos = new Vector3(target.spec.position.x, target.spec.position.y, target.spec.position.z)
      const next = createFlightState(game.state.speed || 40)
      next.position.set(pos.x, pos.y + 0.35, pos.z + distanceMeters)
      game.state = next
      game.previous = next
      view.snapCamera()
      return true
    },
    poseEncounter(options: {
      enemyOffset: { x: number; y: number; z: number }
      enemyYaw?: number
      enemyBank?: number
      playerHeading?: number
      focus?: boolean
    }) {
      if (!encounter.active) return false
      const pPos = game.state.position
      const nextEnemy = createFlightState(42)
      nextEnemy.position.set(
        pPos.x + options.enemyOffset.x,
        pPos.y + options.enemyOffset.y,
        pPos.z + options.enemyOffset.z,
      )
      nextEnemy.orientation.setFromAxisAngle(new Vector3(0, 1, 0), options.enemyYaw ?? 0)
      if (options.enemyBank) {
        nextEnemy.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), options.enemyBank)).normalize()
      }
      encounter.enemyState = encounter.enemyPrevious = nextEnemy
      if (options.playerHeading !== undefined) {
        const nextPlayer = createFlightState(game.state.speed || 40)
        nextPlayer.position.copy(pPos)
        nextPlayer.orientation.setFromAxisAngle(new Vector3(0, 1, 0), options.playerHeading)
        game.state = game.previous = nextPlayer
      }
      if (options.focus) keys.add('KeyT')
      else keys.delete('KeyT')
      view.snapCamera()
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus: !!options.focus, fire: false, assist: false, boost: false,
        rear: false, level: false, distance: false, pause: false,
      }
      const eHud = encounter.getHudSnapshot(game.state)
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud)
      updateReticle()
      hud(performance.now())
      return true
    },
    stepTicks(ticks: number, trigger = false, focus = false) {
      if (game.mode !== 'flying') fly()
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus, fire: trigger, assist: false, boost: false,
        rear: false, level: false, distance: false, pause: false,
      }
      for (let i = 0; i < ticks; i++) {
        game.advance(STEP_SECONDS, ctrl, (flight, tickControls) => {
          stepSimulationTick(flight, tickControls as ReturnType<typeof readControls>)
        })
        processGunneryEvents()
        const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
        view.draw(game, ctrl, STEP_SECONDS, gunnery, i === ticks - 1, encounter, eHud)
      }
      updateReticle()
      hud(performance.now())
      return gunnery.getHudSnapshot()
    },
    setFrozen(value: boolean) {
      frozen = value
      last = performance.now()
    },
  }

  window.addEventListener('resize', view.resize)
  window.addEventListener('blur', () => {
    keys.clear()
    clearTouchStates()
    gunAudio.suspend()
    if (game.mode === 'flying') pause('Window inactive')
  })
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(request)
    if (document.hidden) {
      keys.clear()
      clearTouchStates()
      gunAudio.suspend()
      if (game.mode === 'flying') pause('Flight suspended')
    } else {
      last = performance.now()
      request = requestAnimationFrame(frame)
    }
  })
  window.addEventListener('pagehide', event => {
    music.pause()
    gunAudio.suspend()
    if (!event.persisted) {
      cancelAnimationFrame(request)
      gunAudio.dispose()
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
