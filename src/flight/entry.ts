import { CampaignMission } from '../campaign/mission'
import { orders, type Mission } from '../campaign/orders'
import { loadCampaigns, saveMission } from '../campaign/storage'
import { approach, parking } from './airfield-drill'
import { createWorkshop, loadDrill } from './airfield-hud'
import { CombatSession, aircraftIds, roles, type CombatTick } from '../simulation/combat-session'
import type { WingmanServiceJob } from '../simulation/wingman-service'
import { TeamFlight } from './team-flight'
import { signalMenu, teamReport } from './signals'
import { wingmanHudLabel } from './wingman-orders'
import {
  createFreeFlightSnapshot,
  createSnapshotFromMission,
  recommendMapCoverage,
  type TacticalMapSnapshot,
} from './tactical-map-model'
import { renderTacticalMap } from './tactical-map'
import type { MapCoverageMode } from '../campaign/presentation/briefing-map'
import type { WorldSectorPreset } from '../world'
import { createControllerSession } from '../ui/controller-session'
import { createHudControls } from '../settings/hud-controls'
import { createDevicePreferences, type GamePreferences } from '../settings/preferences'
import { attitude, groundPose } from './ground'
import { pollController } from '../diagnostics/live/devices'
import { createPadNavigation } from '../diagnostics/gamepad-nav'
import { Music } from '../audio/music'
import { classifyImpactMaterial, createGunAudio } from '../audio/gun-sfx'
import { Flight } from './simulation'
import { readControls } from './input'
import { createView } from './view'
import { isCameraMode, type CameraMode } from './camera'
import {
  airspeedNeedleAngle,
  altimeterNeedleAngle,
  arcStrokeOffset,
  clampOffscreenCue,
  compassPipState,
  parseMissionWing,
  throttleArcPoint,
} from './brass-hud'
import { GunnerySession } from './gunnery'
import { FirstContactEncounter } from './encounter'
import {
  DIFFICULTY_BRIEFS,
  DogfightController,
  HeldInputGuard,
  isValidDifficulty,
  type DogfightAircraftReport,
  type DogfightReport,
} from './dogfight'
import type { Difficulty } from '../ai'
import type { AircraftDamage, AircraftDamageSnapshot } from './damage'
import {
  DAMAGE_PART_LABELS,
  DAMAGE_PART_ORDER,
  damagePartSummaries,
  damageStatusLabel,
  damageWarnings,
  gunHeatSummary,
  neutralDamageSnapshot,
  type DamagePartKey,
  type DamageWarningKey,
} from './damage-hud'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { Quaternion, Vector3 } from 'three'

const element = (id: string) => document.getElementById(id)!
const input = (id: string) => element(id) as HTMLInputElement
const dialog = document.querySelector('dialog')!
const canvas = document.querySelector('canvas')!
const keys = new Set<string>()
const nav = createPadNavigation()
const tuning = { deadZone: 0.14, sensitivity: 1 }
const aircraftReportParts = {
  structure: 'Structure',
  engine: 'Engine',
  leftWing: 'Left wing',
  rightWing: 'Right wing',
  tail: 'Tail',
  fuel: 'Fuel',
  guns: 'Guns',
  pilot: 'Pilot',
} satisfies Record<keyof DogfightAircraftReport['condition'], string>

function populateAircraftReport(card: HTMLElement, aircraft: DogfightAircraftReport) {
  card.querySelector('.aircraft-status')!.textContent = aircraft.lossCause
    ? `Loss cause · ${aircraft.lossCause}`
    : aircraft.status
  const parts = Object.entries(aircraftReportParts).map(([key, label]) => {
    const part = key as keyof typeof aircraftReportParts
    const condition = aircraft.condition[part]
    const cell = document.createElement('div')
    cell.className = 'part-cell'
    cell.dataset.part = part
    cell.dataset.condition = condition === null ? 'unknown' : condition < 1 ? 'damaged' : 'intact'
    const term = document.createElement('dt')
    term.textContent = label
    const value = document.createElement('dd')
    const percent = condition === null ? 'Unknown'
      : condition < 1 && Math.round(condition * 100) === 100 ? '<100%'
      : `${Math.round(condition * 100)}%`
    value.textContent = part === 'pilot' && aircraft.pilotStatus !== 'Unknown'
      ? `${aircraft.pilotStatus} (${percent})`
      : percent
    cell.append(term, value)
    return cell
  })
  card.querySelector('.report-parts-grid')!.replaceChildren(...parts)
}

const ENEMY_IDENTIFICATION_HIDDEN_METERS = 125
const ENEMY_IDENTIFICATION_FULL_METERS = 350

function parseDifficulty(raw: string | null): Difficulty {
  if (raw === 'Regular' || raw === 'Veteran' || raw === 'Recruit') return raw
  return 'Recruit'
}

async function start() {
  const params = new URLSearchParams(location.search)
  const campaignMode = params.get('mode') === 'campaign'
  const missionKey = params.get('mission') as Mission
  const campaign = campaignMode && (await loadCampaigns()).campaigns.find(c => c.id === params.get('slot'))
  if (campaignMode && (!campaign || String(campaign.revision) !== params.get('revision') ||
      !Object.keys(orders).includes(missionKey))) {
    location.replace('/?' + new URLSearchParams({ slot: params.get('slot') ?? '' }))
    return
  }
  const isDogfightMode = params.get('mode') === 'dogfight'
  const isDrill = params.get('mode') === 'airfield'
  const startMode = campaign ? 'ground' : isDogfightMode ? 'air' : params.get('start') === 'ground' ? 'ground' : 'air'
  const initialEncounter = campaignMode || isDrill || isDogfightMode || params.get('encounter') === '1' || params.get('encounter') === 'true'
  const initialPractice = !initialEncounter && (params.get('practice') === '1' || params.get('practice') === 'true')
  const preferences = createDevicePreferences()
  const difficultyKey = isDogfightMode ? 'difficulty' : 'contactDifficulty'
  const requestedDifficulty = params.get('difficulty')
  if (isValidDifficulty(requestedDifficulty)) preferences.update({ [difficultyKey]: requestedDifficulty })
  let display = preferences.get()
  const initialDifficulty = display[difficultyKey]
  const flightQuality = (prefs: GamePreferences) =>
    prefs.graphicsQuality === 'auto' ? 'medium' : prefs.graphicsQuality

  if (isDogfightMode) {
    document.title = 'Quick Dogfight · Sopwith Camel'
    element('title').textContent = 'Dogfight paused'
    element('restart').textContent = 'Restart dogfight'
    element('encounterLabel').hidden = true
    element('practiceLabel').hidden = true
    element('pauseHomeLink').hidden = true
    element('abandonDogfight').hidden = false
  }

  const rawSector = params.get('sector')
  const sectorPreset: WorldSectorPreset =
    rawSector === '4km' || rawSector === '8km' || rawSector === '20km' ? rawSector : '8km'
  const view = createView(canvas, flightQuality(display), isDrill, sectorPreset)
  const game = new Flight(view.gear, startMode, undefined, view.worldSpec)
  const padSession = createControllerSession(onWindowInactive, tuning)
  const drill = isDrill ? loadDrill(game) : null
  const mission = campaign ? new CampaignMission(campaign, missionKey, game, initialDifficulty) : undefined
  const ground = mission ?? drill
  const workshop = ground && createWorkshop(ground)
  let gunnery = new GunnerySession({
    shooterId: drill?.aircraftId,
    muzzles: view.muzzles,
    practiceEnabled: initialPractice,
    practiceSpecs: ground || isDogfightMode ? [] : undefined,
  })
  view.setEnemyEnabled(initialEncounter)
  const encounter = new FirstContactEncounter({
    enabled: initialEncounter,
    difficulty: initialDifficulty,
    muzzles: view.enemyMuzzles ?? undefined,
    playerSpawn: game.state,
    terrain: game.surface,
  })
  // Retain projectile sequence numbers across repeat swaps to preserve hit deduplication.
  const gunsBySerial = new Map<string, GunnerySession>()
  function bindDrill() {
    if (!drill || !view.spare) return
    const pose = groundPose(new Vector3(parking.x, 0, parking.z), 0, -Math.PI / 2, game.gear, 0, view.worldSpec)
    view.spare.visible = !drill.spare.isLost
    view.spare.position.copy(pose.position)
    view.spare.quaternion.copy(pose.orientation)
    encounter.bindAirframes(game.damage!, drill.spare, pose)
    gunsBySerial.set(gunnery.combat.shooterId, gunnery)
    gunnery = gunsBySerial.get(drill.aircraftId) ?? new GunnerySession({ shooterId: drill.aircraftId })
    gunnery.setMuzzles(view.muzzles)
  }
  if (drill) {
    bindDrill()
    document.body.classList.add('airfield-drill')
    document.title = 'Airfield Drill · Vert Galant'
    element('encounterLabel').hidden = element('practiceLabel').hidden = true
    element('hint').textContent = startMode === 'ground' ? 'Take off · Return to the green apron'
      : 'Short final · Hold LT / Shift / Brake to stop'
    element('launch').textContent = 'Airfield Drill · A / Enter'
    element('restart').textContent = 'Reset drill and inventory'
  } else if (!mission) game.damage = encounter.playerDamage
  // Only free flight can switch into training. Team flights bypass range updates.
  if (!ground && !isDogfightMode) view.attachPracticeRange(gunnery.practiceTargets)

  const dogfight = isDogfightMode ? new DogfightController() : null
  let patrol = false
  let team: TeamFlight | undefined
  let filing = false
  let saving = false
  if (mission) {
    // Keep the objective anchored to the heading tape, freeing the left wing for No. 2.
    element('compass').append(element('modeSubtitle'))
    document.body.classList.add('campaign-flight')
    team = new TeamFlight(mission.session, mission)
    view.enableTeam(true)
    document.body.classList.add('airfield-drill')
    document.title = orders[missionKey].title + ' · Vert Galant'
    element('launch').textContent = 'Start engines · A / Enter'
    element('hint').textContent = orders[missionKey].objective
    element('title').textContent = orders[missionKey].title
    for (const id of ['encounterLabel', 'practiceLabel', 'pauseHomeLink']) element(id).hidden = true
  }
  let teamDifficulty = initialDifficulty
  let xSince: number | undefined
  const signals = element('signals')
  const signalItems = () => Array.from(signals.querySelectorAll<HTMLButtonElement>('button:enabled'))
    .filter(button => !button.closest('[hidden]'))
  const pauseMenuView = element('pauseMenuView')
  const tacticalMapBtn = element('tacticalMapBtn')
  const tacticalMapView = element('tacticalMapView')
  const tacticalMapBody = element('tacticalMapBody')
  const toggleMapScaleBtn = element('toggleMapScale')
  const closeTacticalMapBtn = element('closeTacticalMap')
  let tacticalMapOpen = false
  let tacticalMapSnapshot: TacticalMapSnapshot | null = null
  let tacticalMapCoverage: MapCoverageMode = 'operational'

  const canOpenTacticalMap = () => !filing && !isDogfightMode && !isDrill && (!!(mission && team) || !mission)

  function renderCurrentTacticalMap() {
    if (!tacticalMapSnapshot) return
    tacticalMapBody.replaceChildren(renderTacticalMap(tacticalMapSnapshot, view.worldSpec, tacticalMapCoverage))
    const canToggleScale = view.worldSpec.sizeMeters > 4000
    toggleMapScaleBtn.hidden = !canToggleScale
    if (canToggleScale) {
      const sectorKm = Math.round(view.worldSpec.sizeMeters / 1000)
      toggleMapScaleBtn.textContent = tacticalMapCoverage === 'sector'
        ? 'Airfield 3 km'
        : `Sector ${sectorKm} km`
    }
  }

  function openTacticalMap() {
    if (!canOpenTacticalMap() || game.mode !== 'paused' || tacticalMapOpen) return
    tacticalMapSnapshot = mission && team
      ? createSnapshotFromMission(mission, team, game, view.worldSpec)
      : createFreeFlightSnapshot(game, view.worldSpec, encounter)
    tacticalMapCoverage = recommendMapCoverage(tacticalMapSnapshot, view.worldSpec)
    renderCurrentTacticalMap()
    tacticalMapView.scrollTop = 0
    tacticalMapOpen = true
    pauseMenuView.hidden = true
    tacticalMapView.hidden = false
    dialog.classList.add('is-tactical-map')
    closeTacticalMapBtn.focus({ preventScroll: true })
    nav.reset()
    padSession.transition()
  }

  function toggleTacticalMapScale() {
    if (!tacticalMapOpen || view.worldSpec.sizeMeters <= 4000) return
    tacticalMapCoverage = tacticalMapCoverage === 'sector' ? 'operational' : 'sector'
    renderCurrentTacticalMap()
  }

  function closeTacticalMap(restoreFocus = true) {
    if (!tacticalMapOpen) return
    tacticalMapOpen = false
    tacticalMapSnapshot = null
    dialog.classList.remove('is-tactical-map')
    tacticalMapView.hidden = true
    pauseMenuView.hidden = false
    tacticalMapBody.replaceChildren()
    nav.reset()
    padSession.transition()
    if (restoreFocus && dialog.open) {
      (!tacticalMapBtn.hidden ? tacticalMapBtn : element('resume')).focus({ preventScroll: true })
    }
  }

  tacticalMapBtn.onclick = () => openTacticalMap()
  toggleMapScaleBtn.onclick = () => toggleTacticalMapScale()
  closeTacticalMapBtn.onclick = () => closeTacticalMap()
  function selectPatrol(enabled: boolean) {
    patrol = enabled
    element('duel').setAttribute('aria-pressed', String(!enabled))
    element('pair').setAttribute('aria-pressed', String(enabled))
    element('roster').textContent = enabled ? 'Two Camels vs two Fokker Dr.Is' : 'Sopwith Camel vs Fokker Dr.I'
    element('briefing').textContent = enabled ? 'Tap X to change target · Hold X for orders · Watch friendly fire'
      : 'Approaching 485 m ahead, crossing right'
  }
  element('duel').onclick = () => selectPatrol(false)
  element('pair').onclick = () => selectPatrol(true)
  const preflightGuard = new HeldInputGuard()
  const reportGuard = new HeldInputGuard()
  let reportShown = false

  // Retain the quieter flight soundtrack at the default mix.
  const musicLevel = 0.4
  const gunAudio = createGunAudio(display.effectsVolume)
  const onMusicFail = () => {}
  const music = new Music(new URL('../../Wings Over France.mp3', import.meta.url).href, onMusicFail)
  const briefingMusic = isDogfightMode
    ? new Music(new URL('../../Morning Briefing.mp3', import.meta.url).href, onMusicFail)
    : null
  const combatMusic = isDogfightMode
    ? new Music(new URL('../../Approaching Threat.mp3', import.meta.url).href, onMusicFail)
    : null
  const reportMusic = isDogfightMode
    ? new Music(new URL("../../Officers' Mess.mp3", import.meta.url).href, onMusicFail)
    : null

  const syncAllMusicVolume = (vol: number) => {
    music.setVolume(vol * musicLevel)
    briefingMusic?.setVolume(vol * 0.45)
    combatMusic?.setVolume(vol * musicLevel)
    reportMusic?.setVolume(vol * 0.45)
  }
  let audioActivated = false

  const syncDogfightMusic = () => {
    const enabled = audioActivated && !document.hidden && display.musicEnabled && display.musicRequested
    if (!isDogfightMode || !dogfight) {
      if (game.mode === 'flying' && enabled) music.play()
      else music.pause()
      return
    }
    const stopOthers = (keep?: Music) => {
      for (const track of [briefingMusic, combatMusic, reportMusic]) {
        if (track && track !== keep) track.pause()
      }
    }
    if (!enabled) {
      stopOthers(undefined)
      return
    }
    if (game.mode === 'paused') {
      stopOthers(undefined)
      return
    }
    if (dogfight.phase === 'preflight') {
      stopOthers(briefingMusic ?? undefined)
      briefingMusic?.play(400)
    } else if (dogfight.phase === 'report') {
      stopOthers(reportMusic ?? undefined)
      reportMusic?.play(500)
    } else {
      stopOthers(combatMusic ?? undefined)
      combatMusic?.play(350)
    }
  }

  function activateAudio() {
    audioActivated = true
    if (game.mode === 'flying') gunAudio.unlock()
    syncDogfightMusic()
  }
  window.addEventListener('pointerup', activateAudio)
  window.addEventListener('keydown', event => { if (!event.repeat) activateAudio() })

  input('encounter').checked = initialEncounter
  input('practice').checked = initialPractice
  const difficultySelect = element('difficulty') as HTMLSelectElement
  if (mission) difficultySelect.disabled = true
  difficultySelect.value = initialDifficulty
  const diffChips = Array.from(document.querySelectorAll<HTMLButtonElement>('#dogfightPreflight [data-df-difficulty]'))
  const syncDifficultyUi = (diff: Difficulty) => {
    difficultySelect.value = diff
    for (const chip of diffChips) {
      chip.setAttribute('aria-pressed', String(chip.dataset.dfDifficulty === diff))
    }
    element('preflightDiffBrief').textContent = DIFFICULTY_BRIEFS[diff].summary
  }
  syncDifficultyUi(initialDifficulty)

  element('modeSubtitle').textContent = mission ? orders[missionKey].title : drill ? 'Airfield Drill' : isDogfightMode
    ? 'Quick Dogfight'
    : initialEncounter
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

  // Top-right Tools popover (Landing Aid, Leveling, Fullscreen, Aircraft supplies)
  const toolsBtn = element('toolsBtn') as HTMLButtonElement
  const toolsMenu = element('toolsMenu')
  const setToolsOpen = (open: boolean) => {
    toolsMenu.hidden = !open
    toolsBtn.setAttribute('aria-expanded', String(open))
  }
  toolsBtn.onpointerdown = event => { event.stopPropagation() }
  toolsBtn.onclick = event => {
    event.stopPropagation()
    setToolsOpen(Boolean(toolsMenu.hidden))
  }
  toolsMenu.onpointerdown = event => { event.stopPropagation() }
  window.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') document.body.classList.remove('gamepad-active')
    if (!toolsMenu.hidden && !toolsMenu.contains(event.target as Node) && event.target !== toolsBtn) {
      setToolsOpen(false)
    }
  })
  element('aid').onclick = event => {
    event.stopPropagation()
    preferences.update({ landingAid: !game.assist })
  }
  element('levelToggle').onclick = event => {
    event.stopPropagation()
    if (!team?.spectating) preferences.update({ leveling: !game.leveling })
  }
  const fullscreenBtn = element('fullscreenBtn') as HTMLButtonElement
  const syncFullscreenUi = () => {
    const supported = !!document.fullscreenEnabled
    fullscreenBtn.hidden = !supported
    const active = !!document.fullscreenElement
    fullscreenBtn.setAttribute('aria-pressed', String(active))
    element('fullscreenState').textContent = active ? 'On' : 'Off'
  }
  syncFullscreenUi()
  document.addEventListener('fullscreenchange', syncFullscreenUi)
  fullscreenBtn.onclick = event => {
    event.stopPropagation()
    if (!document.fullscreenEnabled) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen().catch(() => {})
  }

  // Left-edge curved brass throttle arc slider (direct pointer drag + native range input)
  const throttleControl = element('throttleControl')
  const throttleSlider = element('throttleSlider') as HTMLInputElement
  const throttleArcFill = element('throttleArcFill')
  const throttleKnob = element('throttleKnob')
  const syncThrottleVisual = (power: number, boosting: boolean) => {
    const clamped = Math.max(0, Math.min(1, power))
    const pct = Math.round(clamped * 100)
    element('power').textContent = String(pct)
    throttleSlider.value = String(pct)
    throttleSlider.setAttribute('aria-valuetext', `${pct}%`)
    throttleArcFill.setAttribute('stroke-dashoffset', arcStrokeOffset(clamped, 163).toFixed(1))
    const pt = throttleArcPoint(clamped)
    throttleKnob.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`)
    throttleControl.dataset.boost = String(boosting)
  }
  const applyThrottleFromClientY = (clientY: number) => {
    if (game.mode !== 'flying' || team?.spectating) return
    const svg = throttleControl.querySelector('svg')!
    const rect = svg.getBoundingClientRect()
    if (rect.height <= 0) return
    const pad = rect.height * 0.08
    const span = Math.max(1, rect.height - pad * 2)
    const ratio = Math.max(0, Math.min(1, 1 - (clientY - (rect.top + pad)) / span))
    game.throttle = ratio
    syncThrottleVisual(ratio, game.boosting)
  }
  let throttlePointerId: number | null = null
  throttleControl.onpointerdown = event => {
    event.stopPropagation()
    if (game.mode !== 'flying' || team?.spectating) return
    throttlePointerId = event.pointerId
    try { throttleControl.setPointerCapture(event.pointerId) } catch { /* synthetic pointer fallback */ }
    applyThrottleFromClientY(event.clientY)
  }
  throttleControl.onpointermove = event => {
    if (throttlePointerId !== event.pointerId) return
    event.stopPropagation()
    applyThrottleFromClientY(event.clientY)
  }
  const releaseThrottlePointer = (event: PointerEvent) => {
    if (throttlePointerId === event.pointerId) throttlePointerId = null
  }
  throttleControl.onpointerup = releaseThrottlePointer
  throttleControl.onpointercancel = releaseThrottlePointer
  throttleControl.onlostpointercapture = () => { throttlePointerId = null }
  throttleSlider.oninput = () => {
    if (game.mode !== 'flying' || team?.spectating) return
    const ratio = Math.max(0, Math.min(1, throttleSlider.valueAsNumber / 100))
    game.throttle = ratio
    syncThrottleVisual(ratio, game.boosting)
  }

  const cameraSelect = element('cameraMode') as HTMLSelectElement
  const cameraBtn = element('cameraBtn') as HTMLButtonElement
  const requestedCamera = params.get('camera')
  let cameraMode: CameraMode = isCameraMode(requestedCamera) ? requestedCamera : display.cameraMode
  const setCameraMode = (next: CameraMode, persist = true) => {
    cameraMode = next
    view.setCameraMode(next)
    gunAudio.setCameraMode(next)
    cameraSelect.value = next
    cameraBtn.setAttribute('aria-pressed', String(next === 'cockpit'))
    cameraBtn.setAttribute('aria-label', next === 'cockpit' ? 'Switch to chase view' : 'Toggle cockpit view')
    cameraBtn.title = next === 'cockpit' ? 'Chase view' : 'Cockpit view'
    element('cameraState').textContent = next === 'cockpit' ? 'Cockpit' : 'Chase'
    if (persist) preferences.update({ cameraMode: next })
    lastHud = -Infinity
  }
  function toggleCameraMode() {
    if (!team?.spectating) setCameraMode(cameraMode === 'cockpit' ? 'chase' : 'cockpit', true)
  }
  cameraBtn.onpointerdown = event => {
    event.stopPropagation()
  }
  cameraBtn.onclick = event => {
    event.stopPropagation()
    toggleCameraMode()
  }
  cameraSelect.onchange = () => {
    setCameraMode(cameraSelect.value === 'cockpit' ? 'cockpit' : 'chase', true)
  }
  const distance = element('distance') as HTMLSelectElement
  const quality = element('quality') as HTMLSelectElement
  const injuryEffectsSelect = element('injuryEffects') as HTMLSelectElement
  const hudControls = createHudControls(preferences)
  element('resetSettings').before(hudControls.group)

  // On-demand pause condition summary and concise in-flight safety warnings (D06).
  const conditionPartRows = new Map<DamagePartKey, { root: HTMLElement; value: HTMLElement; state: HTMLElement }>()
  for (const key of DAMAGE_PART_ORDER) {
    const row = document.createElement('div')
    row.className = 'condition-part'
    row.dataset.part = key
    const term = document.createElement('dt')
    term.textContent = DAMAGE_PART_LABELS[key]
    const detail = document.createElement('dd')
    const value = document.createElement('b')
    const state = document.createElement('span')
    detail.append(value, state)
    row.append(term, detail)
    element('conditionParts').append(row)
    conditionPartRows.set(key, { root: row, value, state })
  }
  const safetyWarningEls = new Map<DamageWarningKey, HTMLElement>()
  const safetyWarnings = element('safetyWarnings')
  for (const key of [
    'fire', 'engine-failed', 'pilot-incapacitated', 'pilot-critical', 'pilot-wounded', 'fuel-leak', 'guns-disabled',
  ] as const) {
    const chip = document.createElement('span')
    chip.className = 'safety-warning'
    chip.dataset.warning = key
    chip.hidden = true
    safetyWarnings.append(chip)
    safetyWarningEls.set(key, chip)
  }
  const silhouetteParts: Record<DamagePartKey, string> = {
    structure: 'dmgStructure',
    engine: 'dmgEngine',
    leftWing: 'dmgWingLeft',
    rightWing: 'dmgWingRight',
    tail: 'dmgTail',
    fuel: 'dmgFuel',
    guns: 'dmgGuns',
    pilot: 'pilotHealthBar',
  }

  function currentPlayerDamageSnapshot(): AircraftDamageSnapshot | null {
    if (encounter.active) {
      return team?.observer.damage ?? encounter.getPlayerDamageSnapshot(ground?.ready ?? game.serviceEligible)
    }
    return game.damage?.getSnapshot(ground?.ready ?? game.serviceEligible) ?? null
  }

  function refreshDamageHud() {
    const live = currentPlayerDamageSnapshot()
    const snapshot = live ?? neutralDamageSnapshot()
    const panelVisible = encounter.active && display.damagePanel
    const statusText = damageStatusLabel(snapshot)
    const damagePlate = element('damagePlate')
    damagePlate.hidden = !panelVisible
    damagePlate.dataset.alert = String(statusText !== 'Intact')
    damagePlate.dataset.critical = String(
      snapshot.destroyed || snapshot.onFire || snapshot.engineFailed || snapshot.smokeLevel === 'heavy',
    )
    element('damageStatus').textContent = statusText

    const parts = damagePartSummaries(snapshot)
    for (const part of parts) {
      const condition = snapshot.condition[part.key]
      if (part.key === 'pilot') {
        const pilotBar = element('pilotHealthBar')
        pilotBar.style.width = `${Math.round(condition * 100)}%`
        pilotBar.setAttribute('data-state', part.tier)
      } else {
        element(silhouetteParts[part.key]).setAttribute('data-state', part.tier)
      }
      const row = conditionPartRows.get(part.key)!
      row.root.dataset.state = part.tier
      row.value.textContent = part.percentText
      row.state.textContent = part.stateLabel
    }

    const warnings = live ? damageWarnings(live, { panelStatus: panelVisible ? statusText : undefined }) : []
    const activeWarnings = new Map(warnings.map(warning => [warning.key, warning]))
    for (const [key, chip] of safetyWarningEls) {
      const warning = activeWarnings.get(key)
      if (chip.hidden === !warning) continue
      if (warning) {
        chip.textContent = warning.label
        chip.dataset.severity = warning.severity
        chip.hidden = false
      } else {
        chip.hidden = true
        chip.textContent = ''
        chip.removeAttribute('data-severity')
      }
    }
    const hideWarnings = warnings.length === 0
    if (safetyWarnings.hidden !== hideWarnings) safetyWarnings.hidden = hideWarnings

    const conditionStatus = element('conditionStatus')
    conditionStatus.textContent = statusText
    conditionStatus.dataset.alert = String(statusText !== 'Intact')
    conditionStatus.dataset.critical = String(
      snapshot.destroyed || snapshot.onFire || snapshot.engineFailed || snapshot.smokeLevel === 'heavy',
    )
    const heat = currentGunHeat()
    const gunHeat = gunHeatSummary(heat.heat, heat.overheated)
    const gunHeatEl = element('conditionGunHeat')
    gunHeatEl.textContent = gunHeat.label
    gunHeatEl.dataset.state = gunHeat.state
  }

  function currentGunHeat(): { heat: number; overheated: boolean } {
    if (team) return { heat: team.observer.heat, overheated: team.observer.overheated }
    return gunnery.getHudSnapshot()
  }

  const getDialogItems = () =>
    Array.from(dialog.querySelectorAll<HTMLElement>('button,select,input,a,[tabindex="0"]')).filter(
      el => !el.hidden && !el.matches(':disabled') && !el.closest('[hidden]') && el.offsetParent !== null,
    )
  const preflightItems = () =>
    Array.from(element('dogfightPreflight').querySelectorAll<HTMLElement>('button,a'))
  const reportItems = () =>
    Array.from(element('combatReport').querySelectorAll<HTMLElement>('button,a'))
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
  // Opt-in, per page only. No controller identifiers, storage or uploads.
  const tracePause = params.get('tracePause') === '1'
  let pauseDetails = ''
  function describePause(source: string) {
    const { controller } = pollController(navigator)
    const buttons = controller.status === 'connected'
      ? controller.buttons.flatMap((button, i) =>
        button.pressed || button.value > 0.25 ? [i] : []).join(',') || 'none'
      : controller.status
    const focus = document.hidden ? 'hidden' : document.hasFocus() ? 'focused' : 'blurred'
    const stick = controller.status === 'connected'
      ? ' · LS ' + controller.axes.slice(0, 2).map(axis => axis.toFixed(2)).join(',') : ''
    return 'Input · ' + source + ' · buttons ' + buttons + ' · ' + focus + stick
  }
  // Local diagnostic only. A moving frame count distinguishes a stopped
  // render loop from a controller whose values no longer change.
  const trace = tracePause ? document.createElement('div') : null
  let traceAt = -Infinity
  let traceFrame = 0
  if (trace) {
    trace.id = 'inputTrace'
    trace.style.cssText = 'position:fixed;left:2%;top:19%;z-index:900;pointer-events:none;background:#102320df;color:white;padding:4px 7px;font:12px monospace;white-space:pre-line'
    document.body.append(trace)
  }
  const recoverPad = document.createElement('button')
  recoverPad.id = 'recoverPad'
  recoverPad.type = 'button'
  recoverPad.hidden = true
  recoverPad.textContent = 'Tap to restore controller focus'
  recoverPad.style.cssText = 'position:fixed;z-index:901;top:25%;left:50%;transform:translateX(-50%);padding:10px;background:#102320;color:white;border:1px solid #dfc38c'
  document.body.append(recoverPad)
  let unfocusedSince: number | undefined
  let noControlSince: number | undefined
  function recoverPadFocus() {
    if (game.mode !== 'flying' || document.hidden) return
    padSession.recoverFromTap(canvas)
    unfocusedSince = noControlSince = undefined
    recoverPad.hidden = true
  }
  recoverPad.onclick = recoverPadFocus
  let frozen = false
  setCameraMode(cameraMode, false)

  function restoreAids() {
    game.leveling = display.leveling
    game.assist = display.landingAid
  }

  function applySettings(next: GamePreferences) {
    const old = display
    display = next
    element('storageWarning').hidden = preferences.storageAvailable
    hudControls.sync()
    document.body.classList.toggle('hide-instruments', !next.flightInstruments)
    if (mission) {
      // In immersive mode keep temporary signals outside the hidden instruments.
      const host = next.flightInstruments ? element('sector') : document.querySelector('main')!
      host.append(element('wingStatus'))
    }
    if (next.cameraMode !== old.cameraMode) setCameraMode(next.cameraMode, false)
    distance.selectedIndex = view.chase.distance = next.chaseDistance
    quality.value = next.graphicsQuality
    injuryEffectsSelect.value = next.injuryEffects
    view.setInjuryEffects(next.injuryEffects)
    if (flightQuality(old) !== flightQuality(next)) {
      view.quality(flightQuality(next))
      gunnery.setMuzzles(view.muzzles)
      if (view.enemyMuzzles) encounter.setMuzzles(view.enemyMuzzles)
      last = performance.now()
    }
    if (next[difficultyKey] !== encounter.difficulty) encounter.setDifficulty(next[difficultyKey])
    syncDifficultyUi(next[difficultyKey])
    restoreAids()
    element('aid').setAttribute('aria-pressed', String(game.assist))
    element('aidState').textContent = game.assist ? 'On' : 'Off'
    element('level').textContent = team?.spectating ? 'AI' : game.leveling ? 'On' : 'Off'
    element('levelToggle').setAttribute('aria-pressed', String(!team?.spectating && game.leveling))
    for (const key of ['leveling', 'landingAid', 'showFps', 'controllerStickNavigation'] as const) {
      input(key).checked = next[key]
    }
    input('dead').valueAsNumber = tuning.deadZone = next.deadZone
    input('sensitivity').valueAsNumber = tuning.sensitivity = next.sensitivity
    input('volume').valueAsNumber = next.effectsVolume
    gunAudio.setVolume(next.effectsVolume)
    input('musicVolume').valueAsNumber = next.musicVolume
    input('music').checked = next.musicEnabled && next.musicRequested
    if (next.musicVolume !== old.musicVolume) syncAllMusicVolume(next.musicVolume)
    syncDogfightMusic()
    refreshDamageHud()
    lastHud = -Infinity
  }
  syncAllMusicVolume(display.musicVolume)
  applySettings(display)
  preferences.subscribe(applySettings)

  function isConfirmHeld(): boolean {
    const { controller } = pollController(navigator)
    const padConfirm = controller.status === 'connected' && !!controller.buttons[0]?.pressed
    return padConfirm || keys.has('Enter') || keys.has('Space')
  }

  function clearTouchStates() {
    for (const button of touchButtons) button.classList.remove('pressed')
  }

  function populateCombatReport(report: DogfightReport) {
    element('reportSerial').textContent = report.serialNumber
    element('reportOutcome').textContent = report.outcomeLabel
    element('reportCause').textContent = report.cause
    const stamp = element('reportStamp')
    stamp.textContent = report.stampText
    stamp.dataset.outcome = report.outcome
    element('reportDuration').textContent = report.durationFormatted
    element('reportDifficulty').textContent = report.difficulty
    element('reportFired').textContent = String(report.roundsFired)
    element('reportHits').textContent = String(report.hitsLanded)
    element('reportAccuracy').textContent = `${report.accuracyPercent.toFixed(1)}%`
    element('reportReceived').textContent = String(report.hitsReceived)
    element('reportVictoryText').textContent = report.aerialVictoryText
    element('reportVictoryLine').dataset.confirmed = String(report.confirmedAerialVictory)
    populateAircraftReport(element('reportPlayerAircraft'), report.playerAircraft)
    populateAircraftReport(element('reportEnemyAircraft'), report.enemyAircraft)
    element('combatReport').querySelector('.rfc-sheet')!.scrollTop = 0
  }

  function syncObserveBanner() {
    const banner = element('dogfightObserve')
    if (!isDogfightMode || !dogfight || dogfight.phase !== 'observing' || game.mode === 'paused') {
      banner.hidden = true
      return
    }
    banner.hidden = false
    const outcome = dogfight.outcome
    element('dogfightObserveTitle').textContent =
      outcome === 'victory'
        ? 'Fokker Dr.I Down'
        : outcome === 'defeat'
          ? 'Aircraft Lost'
          : 'Both Aircraft Down'
    element('dogfightObserveSub').textContent =
      `Combat report in ${Math.ceil(dogfight.observationRemaining)} s`
    element('dogfightObserveBar').style.transform = `scaleX(${(1 - dogfight.observationProgress).toFixed(3)})`
  }

  function sync() {
    const inPreflight = !!dogfight && dogfight.phase === 'preflight'
    const inObserving = !!dogfight && dogfight.phase === 'observing'
    const inReport = !!dogfight && dogfight.phase === 'report'
    const paused = game.mode === 'paused'

    element('dogfightPreflight').hidden = !inPreflight || paused
    element('combatReport').hidden = !inReport
    element('touch').hidden = !!team?.spectating || game.mode !== 'flying' || inPreflight || inReport
    throttleControl.hidden = !!team?.spectating || inPreflight || inReport || game.mode === 'crashed'
    setToolsOpen(false)
    throttlePointerId = null

    xSince = undefined
    cameraSelect.disabled = !!team?.spectating
    cameraBtn.hidden = !!team?.spectating || inPreflight || inReport || game.mode === 'crashed'
    toolsBtn.hidden = inPreflight || inReport || game.mode !== 'flying'
    if (team) team.session.paused = paused || inReport || !signals.hidden
    document.body.classList.toggle('patrol', !!team && !team.spectating)
    element('cycle').hidden = !team || team.spectating
    element('orders').hidden = !team || team.session.solo || team.spectating || team.planes.wingman.damage.destroyed
    element('focusBtn').hidden = !encounter.active || game.grounded || !!team?.spectating
    element('brakeBtn').hidden = !!team?.spectating || (!game.grounded && game.clearance > 45)
    armed = false
    keys.clear()
    clearTouchStates()
    touch = undefined
    nav.reset()
    padSession.transition()
    last = performance.now()

    if (paused) {
      tacticalMapBtn.hidden = !canOpenTacticalMap()
      if (mission && !filing) {
        element('restart').textContent = mission.pauseAction
        element('restart').hidden = !mission.pauseAction
        reason ||= mission.pauseGuidance()
      }
      element('reason').textContent = [reason, pauseDetails].filter(Boolean).join(' · ')
      if (isDogfightMode) {
        element('abandonConfirm').hidden = true
        dogfight?.cancelAbandon()
      }
      if (!dialog.open) dialog.showModal()
      if (!tacticalMapOpen) element('resume').focus()
    } else {
      tacticalMapBtn.hidden = true
      closeTacticalMap(false)
      dialog.close()
    }

    if (isDogfightMode) {
      element('prompt').hidden = true
      if (inPreflight) {
        element('pause').hidden = true
        preflightGuard.arm(performance.now(), isConfirmHeld())
        element('preflightLaunch').focus()
      } else if (inReport) {
        element('pause').hidden = true
        if (dogfight?.report && !reportShown) {
          populateCombatReport(dogfight.report)
          reportShown = true
        }
        reportGuard.arm(performance.now(), isConfirmHeld())
        element('reportFlyAgain').focus({ preventScroll: true })
      } else if (inObserving) {
        element('pause').hidden = game.mode === 'crashed'
      } else {
        element('pause').hidden = game.mode !== 'flying'
      }
    } else {
      element('prompt').hidden = game.mode === 'flying' || paused
      if (game.mode === 'crashed') {
        element('pause').hidden = true
        element('launch').textContent = drill ? 'Reset drill and inventory' : 'Restart flight'
        element('hint').textContent = 'Crashed · A or Enter to restart'
      } else if (game.mode === 'flying') {
        element('pause').hidden = false
      }
    }

    if ((game.mode === 'flying' || inObserving) && !paused && !inReport && !inPreflight) {
      gunAudio.resume()
    } else {
      element('practiceComplete').hidden = true
      gunAudio.suspend()
    }

    syncObserveBanner()
    syncDogfightMusic()
    refreshDamageHud()
    lastHud = -Infinity
  }

  function syncModeLabels() {
    element('modeSubtitle').textContent = mission ? orders[missionKey].title : drill ? 'Airfield Drill' : isDogfightMode
      ? (team ? '2v2 Patrol' : 'Quick Dogfight')
      : encounter.active
        ? 'First Contact'
        : gunnery.practiceEnabled
          ? 'Target Practice'
          : 'Free Flight'
    element('practiceHud').hidden = !gunnery.practiceEnabled
    element('encounterHud').hidden = !encounter.active
    element('focusBtn').hidden = !encounter.active
    if (!gunnery.practiceEnabled) element('practiceComplete').hidden = true
    if (!encounter.active) {
      element('enemyIdentification').hidden = true
      element('enemyOffscreen').hidden = true
      element('leadPip').hidden = true
      element('incomingDir').hidden = true
      element('hitVignette').style.opacity = '0'
    }
  }

  function resetDogfight(toPreflight: boolean) {
    if (!dogfight) return
    game.restart()
    restoreAids()
    gunnery.reset()
    encounter.reset(game.state, game.surface)
    view.reset()
    gunAudio.resetEngines()
    signals.hidden = true
    element('signalOrders').replaceChildren()
    element('shapes').replaceChildren()
    element('closeSignals').onclick = null
    element('teamLedger').hidden = true
    element('wingCue').hidden = element('wingStatus').hidden = true
    if (toPreflight || !patrol) team = undefined
    else {
      const session = team && teamDifficulty === display.difficulty ? team.session : undefined
      session?.restart()
      teamDifficulty = display.difficulty
      team = new TeamFlight(session ?? new CombatSession(game.surface, {
        difficulty: teamDifficulty,
        friendlyBase: { x: 0, z: 210 },
        sectorSizeMeters: view.worldSpec.sizeMeters,
      }))
    }
    view.enableTeam(!!team)
    difficultySelect.disabled = !!team
    dogfight.reset(toPreflight)
    reportShown = false
    reason = ''
    if (!toPreflight) game.fly()
    sync()
  }

  async function fileMission(sortie: CampaignMission) {
    if (saving) return
    closeTacticalMap(false)
    filing = saving = true
    game.mode = 'paused'
    pauseDetails = ''
    reason = 'Filing mission report…'
    element('resume').hidden = true
    element('restart').hidden = true
    tacticalMapBtn.hidden = true
    sync()
    try {
      const result = sortie.result()
      const { id, revision } = sortie.campaign
      await saveMission(id, revision, result)
      location.replace('/?' + new URLSearchParams({ slot: id, report: result.id }))
    } catch (error) {
      saving = false
      element('reason').textContent = 'Report unsaved. Check storage and retry. ' + String(error)
      element('restart').textContent = 'Retry save'
      element('restart').hidden = false
      element('restart').focus()
      element('pauseHomeLink').hidden = false
    }
  }

  function fly(restart = false) {
    if (tacticalMapOpen || filing || (mission && restart)) return
    audioActivated = true
    gunAudio.unlock()
    if (isDogfightMode && dogfight) {
      if (restart || dogfight.phase === 'preflight' || dogfight.phase === 'report' || game.mode === 'crashed') {
        resetDogfight(false)
        return
      }
      game.fly()
      sync()
      return
    }
    if (restart || game.mode === 'crashed') {
      if (workshop) return workshop.restart()
      game.restart()
      restoreAids()
      gunnery.reset()
      encounter.reset(game.state, game.surface)
      view.reset()
    }
    game.fly()
    sync()
  }

  function pause(why = '', source = why) {
    if (!signals.hidden) return
    if (tacticalMapOpen) {
      reason = why
      return
    }
    if (isDogfightMode && dogfight && (dogfight.phase === 'preflight' || dogfight.phase === 'report')) return
    if (game.mode === 'crashed' && !isDogfightMode) return
    if (game.mode === 'crashed' && isDogfightMode) return
    pauseDetails = tracePause || source === 'Window blur' ? describePause(source) : ''
    reason = why
    game.mode = 'paused'
    sync()
  }

  function openSignals(loss = false) {
    if (!team || team.session.solo || game.mode !== 'flying' || team.session.phase !== 'active' ||
      team.spectating || team.planes.wingman.damage.destroyed) return
    game.mode = 'ready'
    signalMenu(team, () => {
      signals.hidden = true
      if (loss) view.snapCamera()
      fly()
    }, () => fly(true), mission)
    sync()
  }

  function sampleX(held: boolean, now: number) {
    if (!team || team.spectating || game.mode !== 'flying') return
    const ready = !!ground?.ready
    if (held && xSince === undefined) xSince = now
    if (xSince === undefined) return
    if (held && now - xSince >= 380 && !team.session.solo && !team.planes.wingman.damage.destroyed) {
      xSince = undefined
      openSignals()
    } else if (!held) {
      xSince = undefined
      if (ready && workshop) workshop.input('confirm')
      else team.session.cycleTarget(1)
    }
  }

  element('cycle').onclick = () => team?.session.cycleTarget(1)
  element('orders').onclick = () => openSignals()

  element('launch').onclick = () => fly()
  element('resume').onclick = event => {
    fly()
    if (event.isTrusted && padSession.needsFocus) recoverPadFocus()
  }
  element('restart').onclick = () => {
    if (!mission) return fly(true)
    if (filing || mission.stopped) return void fileMission(mission)
    if (game.grounded && !game.landing) {
      location.replace('/?' + new URLSearchParams({ slot: mission.campaign.id }))
      return
    }
    mission.withdraw()
    fly()
  }
  element('restartPractice').onclick = () => fly(true)
  element('pause').onclick = event => pause('', event.detail ? 'Pause button' : 'Pause activation')
  dialog.oncancel = event => {
    event.preventDefault()
    if (tacticalMapOpen) closeTacticalMap()
    else fly()
  }

  // Quick Dogfight preflight, report, and abandon handlers
  for (const chip of diffChips) {
    chip.onclick = () => {
      const diff = parseDifficulty(chip.dataset.dfDifficulty ?? null)
      preferences.update({ difficulty: diff })
    }
  }
  element('preflightLaunch').onclick = () => {
    gunAudio.unlock()
    fly(true)
  }
  element('reportFlyAgain').onclick = () => {
    gunAudio.unlock()
    resetDogfight(false)
  }
  element('reportChangeDiff').onclick = () => {
    resetDogfight(true)
  }
  element('abandonDogfight').onclick = () => {
    dogfight?.requestAbandon()
    element('abandonConfirm').hidden = false
    element('cancelAbandon').focus()
  }
  element('cancelAbandon').onclick = () => {
    dogfight?.cancelAbandon()
    element('abandonConfirm').hidden = true
    element('resume').focus()
  }
  element('confirmAbandon').onclick = () => {
    location.href = '/'
  }

  quality.onchange = () => preferences.update({ graphicsQuality: quality.value as GamePreferences['graphicsQuality'] })
  distance.onchange = () => preferences.update({ chaseDistance: distance.selectedIndex })
  injuryEffectsSelect.onchange = () =>
    preferences.update({ injuryEffects: injuryEffectsSelect.value as GamePreferences['injuryEffects'] })
  element('resetSettings').onclick = () => {
    setCameraMode(preferences.reset().cameraMode, false)
  }
  // Switching modes resets the encounter. Only an explicit restart may clear damage.
  function keepDamagedSortie() {
    if (!encounter.active || !encounter.playerDamage.isDamaged) return false
    input('encounter').checked = true
    input('practice').checked = false
    element('reason').textContent = 'Aircraft damaged. Restart the flight before changing modes.'
    return true
  }
  input('encounter').onchange = () => {
    if (ground || isDogfightMode || keepDamagedSortie()) return
    const enabled = input('encounter').checked
    if (enabled && input('practice').checked) {
      input('practice').checked = false
      gunnery.setPracticeEnabled(false)
    }
    view.setEnemyEnabled(enabled)
    if (view.enemyMuzzles) encounter.setMuzzles(view.enemyMuzzles)
    encounter.setEnabled(enabled, game.state, game.surface)
    syncModeLabels()
    view.markDirty()
    lastHud = -Infinity
  }
  difficultySelect.onchange = () => preferences.update({ [difficultyKey]: parseDifficulty(difficultySelect.value) })
  input('practice').onchange = () => {
    if (ground || isDogfightMode || keepDamagedSortie()) return
    const enabled = input('practice').checked
    if (enabled && input('encounter').checked) {
      input('encounter').checked = false
      view.setEnemyEnabled(false)
      encounter.setEnabled(false, game.state, game.surface)
    }
    gunnery.setPracticeEnabled(enabled)
    syncModeLabels()
    view.markDirty()
    lastHud = -Infinity
  }
  input('volume').oninput = () => preferences.update({ effectsVolume: input('volume').valueAsNumber })
  input('musicVolume').oninput = () => preferences.update({ musicVolume: input('musicVolume').valueAsNumber })
  function chooseMusic(enabled: boolean) {
    audioActivated = true
    preferences.update({ musicEnabled: enabled, musicRequested: enabled })
  }
  input('music').onchange = () => chooseMusic(input('music').checked)
  input('dead').oninput = () => preferences.update({ deadZone: input('dead').valueAsNumber })
  input('sensitivity').oninput = () => preferences.update({ sensitivity: input('sensitivity').valueAsNumber })
  for (const key of ['showFps', 'leveling', 'landingAid', 'controllerStickNavigation'] as const) {
    input(key).onchange = () => preferences.update({ [key]: input(key).checked })
  }

  function navigateList(list: HTMLElement[], action: ReturnType<typeof nav.sample>, onBack?: () => void) {
    if (!action || list.length === 0) return
    const active = document.activeElement as HTMLElement
    if (action === 'confirm') (list.includes(active) ? active : list[0])?.click()
    else if (action === 'back') onBack?.()
    else if (action === 'down' || action === 'up' || action === 'right' || action === 'left') {
      const i = Math.max(0, list.indexOf(active))
      const delta = action === 'down' || action === 'right' ? 1 : -1
      list[(i + delta + list.length) % list.length]?.focus()
    }
  }

  function menu(action: ReturnType<typeof nav.sample>) {
    if (!action) return
    const active = document.activeElement as HTMLElement
    const items = dogfight?.confirmAbandonOpen
      ? [element('cancelAbandon'), element('confirmAbandon')] : getDialogItems()
    if (action === 'confirm') (items.includes(active) ? active : items[0])?.click()
    else if (action === 'back') {
      if (isDogfightMode && dogfight?.confirmAbandonOpen) {
        element('cancelAbandon').click()
      } else {
        fly()
      }
    } else if (action === 'down' || action === 'up') {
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
    if (!signals.hidden) {
      if (event.repeat) { event.preventDefault(); return }
      if (event.code.startsWith('Arrow')) {
        event.preventDefault()
        navigateList(signalItems(), ['ArrowRight', 'ArrowDown'].includes(event.code) ? 'down' : 'up')
      }
      if (event.code === 'Escape' && !team?.planes.player.damage.destroyed) element('closeSignals').click()
      return
    }
    if (team && game.mode === 'flying' && event.code === 'KeyX' && !event.repeat) {
      event.preventDefault()
      sampleX(true, performance.now())
      keys.add('KeyX')
      return
    }
    if (event.repeat && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault()
      return
    }
    if (isDogfightMode && dogfight && (dogfight.phase === 'preflight' || dogfight.phase === 'report')) {
      const list = dogfight.phase === 'preflight' ? preflightItems() : reportItems()
      const active = document.activeElement as HTMLElement
      if (event.code === 'ArrowRight' || event.code === 'ArrowDown') {
        event.preventDefault()
        if (!event.repeat) navigateList(list, 'down')
        return
      }
      if (event.code === 'ArrowLeft' || event.code === 'ArrowUp') {
        event.preventDefault()
        if (!event.repeat) navigateList(list, 'up')
        return
      }
      if (event.code === 'Enter' || event.code === 'Space') {
        const guard = dogfight.phase === 'preflight' ? preflightGuard : reportGuard
        if (!guard.allow(performance.now(), true)) {
          event.preventDefault()
          return
        }
        if (event.repeat) {
          event.preventDefault()
          return
        }
        if (event.code === 'Space' && (active === document.body || active === canvas)) {
          event.preventDefault()
          if (dogfight.phase === 'preflight') element('preflightLaunch').click()
          else element('reportFlyAgain').click()
        }
        return
      }
      if (event.code === 'Escape' && !event.repeat && dogfight.phase === 'report') {
        event.preventDefault()
        location.href = '/'
        return
      }
      return
    }
    if (tacticalMapOpen) {
      if (event.repeat && (event.code === 'Enter' || event.code === 'Space' || event.code === 'Escape' || event.code === 'KeyP')) {
        event.preventDefault()
        return
      }
      if (event.code === 'Escape' || event.code === 'KeyP') {
        event.preventDefault()
        closeTacticalMap()
        return
      }
      if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
        event.preventDefault()
        tacticalMapView.scrollBy({ top: event.code === 'ArrowDown' ? 72 : -72 })
        return
      }
      if ((event.code === 'ArrowLeft' || event.code === 'ArrowRight') && !toggleMapScaleBtn.hidden) {
        event.preventDefault()
        const target = document.activeElement === toggleMapScaleBtn ? closeTacticalMapBtn : toggleMapScaleBtn
        target.focus({ preventScroll: true })
        return
      }
      if (event.code === 'Enter' || event.code === 'Space') {
        event.preventDefault()
        if (document.activeElement === toggleMapScaleBtn && !toggleMapScaleBtn.hidden) {
          toggleTacticalMapScale()
        } else {
          closeTacticalMap()
        }
        return
      }
      return
    }
    if (dialog.open) {
      if (mission && (event.code === 'ArrowDown' || event.code === 'ArrowUp') &&
          !(document.activeElement instanceof HTMLSelectElement)) {
        event.preventDefault()
        menu(event.code === 'ArrowDown' ? 'down' : 'up')
        return
      }
      if (event.code === 'KeyP' && !event.repeat) fly()
      return
    }
    if (event.code === 'Escape' && !toolsMenu.hidden) {
      event.preventDefault()
      setToolsOpen(false)
      toolsBtn.focus()
      return
    }
    if (event.code === 'KeyP' || event.code === 'Escape') {
      event.preventDefault()
      if (!event.repeat) pause('', event.code)
      return
    }
    // A quick press and release can both arrive between animation frames.
    // Consume this shortcut here so the polled controls cannot toggle it twice.
    if (event.code === 'KeyV') {
      if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) toggleCameraMode()
      return
    }
    if (event.code === 'KeyM' && !event.repeat && game.mode === 'flying') {
      chooseMusic(!input('music').checked)
      return
    }
    if (event.code === 'Enter' && !event.repeat) {
      if (game.mode !== 'flying' && !isDogfightMode) {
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
    if (workshop && ground?.ready && ['ArrowLeft', 'ArrowRight', 'KeyX', 'Enter'].includes(event.code)) {
      event.preventDefault()
      if (!event.repeat) workshop.input(event.code === 'ArrowLeft' ? 'left'
        : event.code === 'ArrowRight' ? 'right' : 'confirm')
      return
    }
    if (event.code === 'KeyF') gunAudio.unlock()
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault()
    if (!event.repeat) keys.add(event.code)
  })
  window.addEventListener('keyup', event => {
    keys.delete(event.code)
    if (event.code === 'KeyX') sampleX(false, performance.now())
  })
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

  function isTouchHudVisible() {
    const touchEl = element('touch')
    if (touchEl.hidden || document.body.classList.contains('gamepad-active')) return false
    return touchEl.getBoundingClientRect().width > 0
  }

  function clampCueToSafeZone(xPct: number, yPct: number) {
    const touchVisible = isTouchHudVisible()
    const clamped = clampOffscreenCue(xPct, yPct, touchVisible)
    if (!touchVisible || innerWidth <= 0) return clamped
    const touchRect = element('touch').getBoundingClientRect()
    const maxPctFromTouch = ((touchRect.left - 34) / innerWidth) * 100
    return {
      x: Math.min(clamped.x, Math.max(20, maxPctFromTouch)),
      y: clamped.y,
    }
  }

  function updateReticle() {
    const sight = view.gunsight
    const reticle = element('reticle')
    reticle.hidden = !!team?.spectating || !display.targetingAssistance || !sight.visible || game.mode === 'crashed'
    if (!reticle.hidden) {
      reticle.style.left = `${sight.x.toFixed(2)}%`
      reticle.style.top = `${sight.y.toFixed(2)}%`
    }
    const g = team?.observer ?? gunnery
    reticle.dataset.overheat = g.overheated ? 'true' : 'false'

    const eHud = team ? team.hud : encounter.active ? encounter.getHudSnapshot(game.state) : null
    if (team) {
      const cue = element('wingCue')
      const friend = team.session.contacts.find(c => c.friendly)
      cue.hidden = true
      if (friend) {
        const proj = view.project(team.planes.wingman.state.position)
        cue.hidden = proj.onScreen ? display.enemyIdentification === 'Off' : !display.directionalArrows
        if (!cue.hidden) {
          if (proj.onScreen) {
            cue.style.left = `${proj.x.toFixed(2)}%`
            cue.style.top = `${(proj.y - 5).toFixed(2)}%`
          } else {
            const safe = clampCueToSafeZone(proj.x, proj.y)
            cue.style.left = `${safe.x.toFixed(2)}%`
            cue.style.top = `${safe.y.toFixed(2)}%`
          }
          const arrow = cue.querySelector('i')!
          arrow.hidden = proj.onScreen
          arrow.style.transform = 'rotate(' + proj.angleDeg + 'deg)'
          cue.querySelector('span')!.textContent = '◎ No. 2 · ' + Math.round(friend.range) + 'm'
        }
      }
    }
    const identification = element('enemyIdentification')
    const offscreen = element('enemyOffscreen')
    const leadPip = element('leadPip')
    const incomingDir = element('incomingDir')
    const hitVignette = element('hitVignette')

    if (eHud && game.mode !== 'crashed') {
      const proj = view.combatProjection
      const distText = (team?.target ? team.target.id.slice(-1) + ' · ' : '') + Math.round(eHud.distanceMeters) + 'm'
      const identificationOpacity = display.enemyIdentification === 'Full' ? 1 : Math.min(1, Math.max(0,
        (eHud.distanceMeters - ENEMY_IDENTIFICATION_HIDDEN_METERS)
        / (ENEMY_IDENTIFICATION_FULL_METERS - ENEMY_IDENTIFICATION_HIDDEN_METERS),
      ))
      identification.hidden = display.enemyIdentification === 'Off' || identificationOpacity === 0
        || !proj.enemy.visible || !proj.enemy.onScreen
      if (!identification.hidden) {
        identification.style.setProperty('--contact-x', `${proj.enemy.x.toFixed(2)}%`)
        identification.style.setProperty('--contact-y', `${proj.enemy.y.toFixed(2)}%`)
        identification.style.opacity = String(identificationOpacity)
        element('enemyTagDist').textContent = distText
      }
      offscreen.hidden = !display.directionalArrows || !proj.enemy.visible || proj.enemy.onScreen
      if (!offscreen.hidden) {
        const safe = clampCueToSafeZone(proj.enemy.x, proj.enemy.y)
        offscreen.style.left = `${safe.x.toFixed(2)}%`
        offscreen.style.top = `${safe.y.toFixed(2)}%`
        const arrow = offscreen.querySelector<HTMLElement>('.arrow')!
        arrow.style.transform = `rotate(${proj.enemy.angleDeg.toFixed(1)}deg)`
        element('enemyOffscreenDist').textContent = distText
      }

      if (display.leadIndicator && proj.lead.visible && proj.lead.onScreen) {
        leadPip.hidden = false
        leadPip.style.left = `${proj.lead.x.toFixed(2)}%`
        leadPip.style.top = `${proj.lead.y.toFixed(2)}%`
      } else {
        leadPip.hidden = true
      }

      hitVignette.style.opacity = eHud.incomingHitFlash > 0.01
        ? (eHud.incomingHitFlash * 0.85).toFixed(2)
        : '0'
      if (display.directionalArrows && proj.incomingAngleDeg !== null && eHud.incomingHitFlash > 0.04) {
        incomingDir.hidden = false
        incomingDir.style.transform = `translate(-50%, -50%) rotate(${proj.incomingAngleDeg.toFixed(1)}deg)`
      } else {
        incomingDir.hidden = true
      }
    } else {
      identification.hidden = true
      offscreen.hidden = true
      leadPip.hidden = true
      incomingDir.hidden = true
      hitVignette.style.opacity = '0'
    }
  }

  function hud(now: number) {
    workshop?.update()
    const data = game.telemetry
    const g = team ? { heat: team.observer.heat, overheated: team.observer.overheated,
      practiceEnabled: false, practiceComplete: false, targetsDestroyed: 0, targetsTotal: 0 } : gunnery.getHudSnapshot()
    element('speedLabel').textContent = game.grounded ? 'Ground' : 'Airspeed'
    const heading = (Math.round(-attitude(game.state).y * 180 / Math.PI) + 360) % 360
    const sector = ['N','NE','E','SE','S','SW','W','NW'][Math.round(heading / 45) % 8]
    element('heading').textContent = sector + ' ' + String(heading).padStart(3, '0') + '°'
    element('tape').style.backgroundPositionX = -heading + 'px'

    const mph = data.airspeed * 2.23694
    const feet = Math.max(0, game.grounded ? 0 : game.clearance) * 3.28084
    element('speed').textContent = String(Math.round(mph))
    element('height').textContent = String(Math.round(feet))
    element('speedNeedle').setAttribute('transform', `rotate(${airspeedNeedleAngle(mph).toFixed(1)} 60 60)`)
    element('altNeedle').setAttribute('transform', `rotate(${altimeterNeedleAngle(feet).toFixed(1)} 52 64)`)

    const power = team?.spectating ? team.observer.throttle : game.boosting ? 1 : game.throttle
    syncThrottleVisual(power, game.boosting)

    element('aid').setAttribute('aria-pressed', String(game.assist))
    element('aidState').textContent = game.assist ? 'On' : 'Off'
    const levelLabel = team?.spectating ? 'AI' : game.leveling ? 'On' : 'Off'
    element('level').textContent = levelLabel
    element('levelToggle').setAttribute('aria-pressed', String(!team?.spectating && game.leveling))

    // Contextual touch buttons: Brake only on ground/low approach, Focus only airborne
    element('brakeBtn').hidden = !!team?.spectating || (!game.grounded && game.clearance > 45)
    element('focusBtn').hidden = !encounter.active || game.grounded || !!team?.spectating

    // Compact gun heat & overheat recovery readout (footer badge + circular ring around FIRE)
    const clampedHeat = Math.max(0, Math.min(1, g.heat))
    const heatPct = Math.round(clampedHeat * 100)
    element('gunHeatBar').style.width = `${heatPct}%`
    element('gunHeatArc').setAttribute('stroke-dashoffset', arcStrokeOffset(clampedHeat, 88).toFixed(1))
    element('fireHeatRing').setAttribute('stroke-dashoffset', arcStrokeOffset(clampedHeat, 251.3).toFixed(1))
    const gunState = gunHeatSummary(g.heat, g.overheated)
    element('gunCell').dataset.state = gunState.state
    element('fire').dataset.state = gunState.state
    element('gunState').textContent = gunState.label

    // Campaign order, compass pip and outer altimeter supply arcs
    const baseSubtitle = mission ? orders[missionKey].title : drill ? 'Airfield Drill' : isDogfightMode
      ? (team ? '2v2 Patrol' : 'Quick Dogfight')
      : encounter.active
        ? 'First Contact'
        : g.practiceEnabled
          ? 'Target Practice'
          : 'Free Flight'
    const supply = workshop?.telemetry() ?? null
    const missionWing = parseMissionWing(supply?.guidance, baseSubtitle)
    element('modeSubtitle').textContent = mission ? missionWing.label : baseSubtitle

    let pipBearing = missionWing.bearingDeg
    if (pipBearing === null && drill && !game.grounded) {
      const { x, z } = game.state.position
      pipBearing = (Math.round(Math.atan2(approach.x - x, -z) * 180 / Math.PI) + 360) % 360
    }
    const pip = compassPipState(pipBearing, heading)
    const basePip = element('basePip')
    basePip.hidden = !pip.visible
    if (pip.visible) basePip.style.left = `${pip.percent.toFixed(1)}%`

    const fuelArc = element('fuelArc')
    const ammoArc = element('ammoArc')
    const toolsSupplies = element('toolsSupplies')
    if (supply) {
      fuelArc.setAttribute('stroke-dashoffset', arcStrokeOffset(supply.fuel, 84).toFixed(1))
      fuelArc.setAttribute('stroke', supply.fuel < 0.15 ? '#df452d' : supply.fuel < 0.35 ? '#f2a93b' : '#e4c274')
      ammoArc.hidden = false
      ammoArc.setAttribute('stroke-dashoffset', arcStrokeOffset(supply.stores, 75).toFixed(1))
      toolsSupplies.hidden = false
      element('toolsSerial').textContent = supply.serial
      element('toolsFuel').textContent = `Fuel ${Math.floor(supply.fuel * 100)}%`
      element('toolsAmmo').textContent = `Ammo ${Math.floor(supply.stores * 100)}%`
    } else {
      fuelArc.setAttribute('stroke-dashoffset', '0')
      fuelArc.setAttribute('stroke', '#e4c274')
      ammoArc.hidden = true
      toolsSupplies.hidden = true
    }

    element('practiceHud').hidden = !g.practiceEnabled
    if (g.practiceEnabled) {
      element('targetsCount').textContent = `${g.targetsDestroyed} / ${g.targetsTotal}`
    }
    element('encounterHud').hidden = !encounter.active
    if (team) {
      const wing = team.planes.wingman
      const signal = team.signalUntil > team.session.tick
      const wingmanService = mission?.wingmanService
      const status = element('wingStatus')
      status.hidden = !display.flightInstruments && !signal && !team.spectating
      status.textContent = wingmanHudLabel({
        present: wing.present,
        destroyed: wing.damage.destroyed,
        spectating: team.spectating,
        signal: signal ? team.signal : null,
        mission: !!mission,
        serviceLabel: wingmanService?.job ? wingmanService.label : null,
        departureLabel: wing.departure?.label ?? null,
        returningLabel: wing.returningToBase?.label ?? null,
        order: wing.order,
        status: wing.status,
      })
      element('orders').hidden = !wing.present || wing.damage.destroyed || team.spectating
      element('enemyRange').textContent = team.target
        ? 'Dr.I ' + team.target.id.slice(-1) + ' · ' + Math.round(team.hud.distanceMeters) + ' m' : '—'
      element('combatHits').textContent = String(team.observer.stats.hits)
    } else if (encounter.active) {
      const liveDist = encounter.enemyState.position.distanceTo(game.state.position)
      const enemyLost = encounter.enemyDamage.isDestroyed
      const showLossNotice = enemyLost && !isDogfightMode
      element('enemyRange').hidden = showLossNotice
      element('enemyDown').hidden = !showLossNotice
      element('enemyRange').textContent = enemyLost ? '—' : `Dr.I · ${Math.round(liveDist)} m`
      element('combatHits').textContent = String(encounter.playerHitsOnEnemy)
    }
    element('practiceComplete').hidden = !(g.practiceComplete && game.mode === 'flying')

    refreshDamageHud()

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
      const allowPlayerFire = encounter.playerDamage.shouldAllowFire(!!tickControls.fire &&
        (!drill || (drill.armed && !drill.switching)))
      gunnery.stepFromFlight(
        flight,
        allowPlayerFire,
        undefined,
        [encounter.currentEnemyTarget],
        impact => encounter.recordPlayerHitOnEnemy(impact, flight.previous.position),
      )
      if (drill) {
        drill.afterCombat(gunnery.combat.shots.length)
        if (drill.aircraftId !== encounter.playerDamage.aircraftId) bindDrill()
        if (view.spare) view.spare.visible = !drill.spare.isLost
        if (flight.damage?.isLost) flight.mode = 'crashed'
      }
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
      if (!impact.targetId) continue
      // Enemy aircraft hits play once via encounter damageApplied with real component material.
      if (encounter.active && impact.targetId === encounter.enemyDamage.aircraftId) continue
      const { distance, pan } = spatial(impact.position)
      gunAudio.playTargetHit(impact.destroyedTarget, distance, pan, `balloon:${impact.projectileId}:${impact.targetId}`)
    }
    if (overheatJustTriggered) gunAudio.playOverheat()

    if (encounter.active) {
      const eEvents = encounter.drainEvents()
      if (eEvents.shots.length > 0 || eEvents.impacts.length > 0) {
        view.ingestGunEvents(eEvents.shots, eEvents.impacts)
      }
      const dist = encounter.lastSeparationMeters
      if (eEvents.damageApplied.length > 0) {
        view.ingestDamageEvents(eEvents.damageApplied)
        for (const dmg of eEvents.damageApplied) {
          const onPlayer = dmg.aircraftId === encounter.playerDamage.aircraftId
          const { distance, pan } = onPlayer ? { distance: 0, pan: 0 } : spatial(dmg.worldHit)
          const hitKey = `${dmg.aircraftId}:${Math.round(dmg.worldHit.x * 4)}:${Math.round(dmg.worldHit.y * 4)}:${Math.round(dmg.worldHit.z * 4)}:${dmg.component}`
          gunAudio.playImpact({
            material: classifyImpactMaterial(dmg.component),
            onPlayer,
            distanceMeters: distance,
            pan,
            hitKey,
            targetId: dmg.aircraftId,
            seed: Math.round(Math.abs(dmg.localHit.x * 97 + dmg.localHit.y * 193 + dmg.localHit.z * 389)),
          })
          if (dmg.newlyDestroyed) {
            gunAudio.playStructuralFailure(onPlayer ? 0 : distance, onPlayer ? 0 : pan)
          }
        }
      }
      for (const shot of eEvents.shots) gunAudio.playEnemyShot(shot.gun, shot.tracer, dist)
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

  function evaluateDogfight(dt: number) {
    if (!isDogfightMode || !dogfight) return
    const prevPhase = dogfight.phase
    const nextPhase = dogfight.evaluate({
      dt,
      difficulty: encounter.difficulty,
      playerDamage: encounter.getPlayerDamageSnapshot(ground?.ready ?? game.serviceEligible),
      enemyDamage: encounter.getEnemyDamageSnapshot(),
      playerCrashed: game.mode === 'crashed',
      enemyCrashed: encounter.enemyCrashed,
      roundsFired: gunnery.getHudSnapshot().shotsFired,
      hitsLanded: encounter.playerHitsOnEnemy,
      hitsReceived: encounter.hitsOnPlayer,
    })
    if (nextPhase !== prevPhase) {
      sync()
    } else if (nextPhase === 'observing') {
      syncObserveBanner()
    }
  }

  const relative = new Vector3(), right = new Vector3()
  function spatial(position: { x: number, y: number, z: number }) {
    const camera = view.chase.camera
    relative.copy(position).sub(camera.position)
    const distance = relative.length()
    const pan = relative.dot(right.set(1, 0, 0).applyQuaternion(camera.quaternion)) / Math.max(1, distance)
    return { distance, pan: Math.max(-1, Math.min(1, pan)) }
  }

  function consumeTeam(tick: CombatTick) {
    if (!team) return
    view.teamEvents(tick)
    for (const shot of tick.shots) {
      if (shot.shooterId === team.observer.id) gunAudio.playShot(shot.gun, shot.tracer)
      else {
        const { distance, pan } = spatial(shot.position)
        gunAudio.playEnemyShot(shot.gun, shot.tracer, distance, pan, shot.shooterId)
      }
    }
    for (const hit of tick.hits) {
      const onPlayer = hit.event.targetId === team.observer.id
      const { distance, pan } = onPlayer ? { distance: 0, pan: 0 } : spatial(hit.applied.worldHit)
      gunAudio.playImpact({
        material: classifyImpactMaterial(hit.applied.component),
        onPlayer,
        distanceMeters: distance,
        pan,
        hitKey: `${hit.event.projectileId}:${hit.event.targetId}`,
        targetId: hit.event.targetId,
        seed: hit.event.projectileId,
      })
    }
    for (const loss of tick.losses) {
      const role = roles.find(r => team?.planes[r].id === loss.aircraftId)
      if (role) {
        const pos = team.session.aircraft(role).state.position
        view.breakup(pos, loss.cause === 'burning')
        if (loss.aircraftId === team.observer.id) {
          gunAudio.playStructuralFailure(0, 0)
        } else {
          const { distance, pan } = spatial(pos)
          gunAudio.playStructuralFailure(distance, pan)
        }
      } else if (loss.aircraftId === team.observer.id) {
        gunAudio.playStructuralFailure(0, 0)
      }
    }
  }

  function advanceTeam(dt: number, controls: ReturnType<typeof readControls>) {
    if (!team || game.mode !== 'flying') return
    if (mission) {
      team.advance(dt, game, controls, consumeTeam)
      if (game.damage!.isLost) void fileMission(mission)
      return
    }
    if (!dogfight) return
    team.advance(dt, game, controls, consumeTeam)
    if (team.session.report) {
      teamReport(team.session.report, teamDifficulty)
      dogfight.showTeamReport()
      game.mode = 'ready'
      sync()
    } else if (team.planes.player.damage.destroyed && !team.spectating) openSignals(true)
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
    const controller = padSession.sample()
    if (game.mode === 'flying' && padSession.needsFocus) {
      unfocusedSince ??= now
      recoverPad.hidden = now - unfocusedSince < 1200
      // A visible page can retain a connected pad while receiving only
      // neutral samples. Give the pilot time to refocus, then protect flight.
      const active = !!touch || keys.size > 0 || throttlePointerId !== null ||
        (controller.status === 'connected' && (
          controller.axes.some(axis => Math.abs(axis) > tuning.deadZone) ||
          controller.buttons.some(button => button.pressed || button.value > 0.25)))
      if (active) noControlSince = undefined
      else noControlSince ??= now
      if (noControlSince !== undefined && now - noControlSince >= 3000) {
        recoverPad.hidden = true
        unfocusedSince = noControlSince = undefined
        pause('No input while unfocused. Release controls and tap Resume flight.', 'Controller idle')
        return
      }
    } else {
      unfocusedSince = noControlSince = undefined
      recoverPad.hidden = true
    }
    if (controller.status === 'connected' && controller.mapping === 'standard') {
      const padUsed = controller.buttons.some(b => b.pressed || b.value > 0.25)
        || controller.axes.some(a => Math.abs(a) > 0.25)
      if (padUsed) document.body.classList.add('gamepad-active')
    }
    const mode = game.mode
    // A held press suppressed by the release guard is still a connected controller.
    game.controller(padSession.index)
    if (game.mode !== mode && (!dogfight || dogfight.phase === 'active' || dogfight.phase === 'observing')) {
      pause('Controller disconnected. Reconnect or use the keyboard to resume.', 'Pad sample changed')
    }
    const controls = readControls(controller, keys, tuning)
    if (trace) {
      traceFrame++
      trace.hidden = game.mode !== 'flying'
      if (!trace.hidden && now - traceAt >= 200) {
        traceAt = now
        const returning = team ? team.planes.player.returning : game.returning
        trace.textContent = describePause(padSession.sampleState) +
          '\nFrame ' + traceFrame + (returning ? ' · boundary turn' : '') +
          ' · roll ' + controls.roll.toFixed(2) + ' · pitch ' + controls.pitch.toFixed(2) +
          ' · power ' + controls.power + (controls.fire ? ' · fire' : '')
      }
    }
    if (ground && controls.brake && game.clearance < 6) controls.focus = false
    if (touch) Object.assign(controls, { pitch: touch.pitch, roll: touch.roll })
    const menuPad = display.controllerStickNavigation || controller.status !== 'connected'
      ? controller : { ...controller, axes: [] }
    const action = nav.sample(menuPad, now)
    if (action && !audioActivated) activateAudio()
    if (controller.status === 'connected' && document.activeElement === document.body) {
      if (tacticalMapOpen) closeTacticalMapBtn.focus({ preventScroll: true })
      else if (dialog.open) element('resume').focus()
      else if (dogfight?.phase === 'preflight') element('preflightLaunch').focus()
      else if (dogfight?.phase === 'report') element('reportFlyAgain').focus()
    }
    const practiceRestartPad = controller.status === 'connected' && !!controller.buttons[2]?.pressed
    const confirmHeld = (controller.status === 'connected' && !!controller.buttons[0]?.pressed) ||
      keys.has('Enter') || keys.has('Space')

    if (!signals.hidden) {
      navigateList(signalItems(), action, () => {
        if (!team?.planes.player.damage.destroyed) element('closeSignals').click()
      })
    } else if (isDogfightMode && dogfight && (dogfight.phase === 'preflight' || dogfight.phase === 'report') && game.mode !== 'paused') {
      const guard = dogfight.phase === 'preflight' ? preflightGuard : reportGuard
      const list = dogfight.phase === 'preflight' ? preflightItems() : reportItems()
      const allowed = guard.allow(now, confirmHeld)
      if (action === 'confirm') {
        if (allowed) navigateList(list, 'confirm')
      } else if (action === 'back') {
        if (dogfight.phase === 'report') location.href = '/'
      } else {
        navigateList(list, action)
      }
      element('preflightHint').textContent = !allowed && confirmHeld && dogfight.phase === 'preflight'
        ? 'Release button to launch'
        : 'D-pad / arrows to select · A / Enter to launch'
      element('reportHint').textContent = !allowed && confirmHeld && dogfight.phase === 'report'
        ? 'Release button to continue'
        : 'A / Enter to fly again · B for menu'
    } else if (tacticalMapOpen) {
      if (action === 'back') {
        closeTacticalMap()
      } else if (action === 'confirm') {
        if (document.activeElement === toggleMapScaleBtn && !toggleMapScaleBtn.hidden) {
          toggleTacticalMapScale()
        } else {
          closeTacticalMap()
        }
      } else if ((action === 'left' || action === 'right') && !toggleMapScaleBtn.hidden) {
        const target = document.activeElement === toggleMapScaleBtn ? closeTacticalMapBtn : toggleMapScaleBtn
        target.focus({ preventScroll: true })
      } else if (action === 'down' || action === 'up') {
        tacticalMapView.scrollBy({ top: action === 'down' ? 88 : -88 })
      }
    } else if (game.mode === 'paused') {
      menu(action)
    } else if (controls.pause && !previous.pause) {
      const key = ['Backspace', 'Escape', 'KeyP'].find(code => keys.has(code))
      const button = controller.status === 'connected'
        ? [1, 8, 9].find(i => controller.buttons[i]?.pressed) : undefined
      pause('', key ?? 'Gamepad ' + button)
    } else if (isDogfightMode && dogfight && dogfight.phase === 'observing' && game.mode === 'crashed') {
      // Advance post-crash observation at fixed 60 Hz regardless of display frame rate.
      dogfight.advanceObservation(dt, () => {
        encounter.stepFromFlight(game)
        processGunneryEvents()
        evaluateDogfight(STEP_SECONDS)
      })
    } else if (game.mode !== 'flying') {
      if (controls.camera && !previous.camera) toggleCameraMode()
      if (!isDogfightMode && (action === 'confirm' || (keys.has('Space') && !previous.boost))) fly()
    } else {
      if (ground?.ready && workshop) {
        if (action === 'left' || action === 'right') workshop.input(action)
        if (!team && practiceRestartPad && !previousPracticeRestart) workshop.input('confirm')
      }
      if (gunnery.practiceComplete && practiceRestartPad && !previousPracticeRestart) {
        fly(true)
      } else {
        if (!controls.boost) armed = true
        if (controls.fire && !previous.fire) gunAudio.unlock()
        if (!team?.spectating && controls.assist && !previous.assist) preferences.update({ landingAid: !game.assist })
        if (!team?.spectating && controls.level && !previous.level) preferences.update({ leveling: !game.leveling })
        if (controls.camera && !previous.camera) toggleCameraMode()
        if (controls.distance && !previous.distance) {
          preferences.update({ chaseDistance: (view.chase.distance + 1) % 3 })
        }
        if (team) {
          sampleX(practiceRestartPad || keys.has('KeyX'), now)
          advanceTeam(dt, { ...controls, boost: armed && controls.boost })
        } else {
          game.advance(dt, { ...controls, boost: armed && controls.boost }, (flight, tickControls) => {
            stepSimulationTick(flight, tickControls as ReturnType<typeof readControls>)
            if (drill && flight.mode === 'crashed') return false
            if (dogfight) {
              evaluateDogfight(STEP_SECONDS)
              // Keep the live damage state at the same tick as the final report.
              if (dogfight.report) return false
            }
          })
          processGunneryEvents()
          const postMode = game.mode as 'ready' | 'flying' | 'paused' | 'crashed'
          if (postMode === 'crashed') {
            gunAudio.playGroundImpact()
            if (isDogfightMode && dogfight) {
              evaluateDogfight(0)
              sync()
            } else {
              sync()
            }
          } else if (postMode !== 'flying') {
            sync()
          }
        }
      }
    }
    const audioActive = encounter.active && (game.mode === 'flying' || (!!dogfight && dogfight.phase === 'observing'))
    if (!team) gunAudio.updateEnemyEngine(encounter.lastSeparationMeters, encounter.enemyState.speed, audioActive)
    previousPracticeRestart = practiceRestartPad
    previous = controls
    frames++
    const eHud = team ? team.hud : encounter.active ? encounter.getHudSnapshot(game.state) : null
    const renderDt = game.mode === 'flying' || (!!dogfight && dogfight.phase === 'observing') ? dt : 0
    view.draw(game, controls, renderDt, gunnery, true, encounter, eHud, team)
    if (team && game.mode === 'flying') {
      if (team.observer.sputter > 0.25 && now - lastSputterAudio > 260) {
        lastSputterAudio = now
        gunAudio.playEngineSputter(team.observer.sputter)
      }
      if (team.observer.damage.onFire && now - lastFireAudio > 280) {
        lastFireAudio = now
        gunAudio.playFireCrackle()
      }
      for (const role of roles) {
        const a = team.planes[role]
        const { distance, pan } = spatial(a.state.position)
        gunAudio.updateEnemyEngine(distance, a.state.speed, a.present && !a.damage.destroyed && !a.damage.engineFailed, pan, a.id)
      }
    }
    updateReticle()
    if (now - lastHud >= 80) hud(now)
  }

  // Expose read-only telemetry & deterministic inspection helpers for automated tests and visual review.
  function structuredTeamState(current: TeamFlight) {
    return {
      tick: current.session.tick,
      target: current.session.targetId,
      spectating: current.spectating,
      report: current.session.report,
      planes: Object.fromEntries(roles.map(role => {
        const {
          id, state, stats, status, order, damage, returningToBase, departure,
          departureHandoff, targetId, throttle, stationError, grounded,
        } = current.planes[role]
        return [role, {
          id, position: state.position.toArray(), stats, status, order, damage, returningToBase, departure,
          departureHandoff, targetId, throttle, stationError, grounded,
        }]
      })),
    }
  }

  let debugShotSeq = 90000
  ;(window as unknown as Record<string, unknown>).__FLIGHT__ = {
    getState() {
      const g = gunnery.getHudSnapshot()
      const data = game.telemetry
      const e = team ? team.hud : encounter.active ? encounter.getHudSnapshot(game.state) : null
      return {
        airfield: ground?.snapshot,
        wingmanService: mission?.wingmanService ?? null,
        wingmanAuto: mission?.wingmanAutoOrder ?? null,
        objective: mission?.objective,
        practiceRangeVisible: view.practiceRangeVisible,
        team: team && structuredTeamState(team),
        mode: game.mode,
        phase: game.phase,
        landing: game.landing ?? null,
        grounded: game.grounded,
        braking: game.braking,
        assist: game.assist,
        boosting: game.boosting,
        throttle: game.throttle,
        speed: data.airspeed,
        clearance: game.clearance,
        surfaceY: game.surface(game.state.position.x, game.state.position.z),
        attitude: (() => {
          const a = attitude(game.state)
          return { pitch: a.x, yaw: a.y, bank: a.z }
        })(),
        range: game.range,
        returning: team ? team.planes.player.returning : game.returning,
        sectorPreset,
        envelope: game.envelope,
        haze: view.haze,
        position: { x: game.state.position.x, y: game.state.position.y, z: game.state.position.z },
        rollRate: game.state.rollRate,
        pitchRate: game.state.pitchRate,
        ...g,
        ...(team && { heat: team.observer.heat, overheated: team.observer.overheated, shotsFired: team.observer.stats.shots }),
        activeProjectiles: team ? Object.values(team.planes).reduce((total, plane) => total + plane.projectiles.length, 0)
          : gunnery.projectiles.length + (encounter.active ? encounter.projectiles.length : 0),
        encounterActive: encounter.active,
        enemy: e,
        playerDamage: team?.planes.player.damage ?? (encounter.active ? encounter.getPlayerDamageSnapshot(ground?.ready ?? game.serviceEligible) : null),
        enemyDamage: team ? team.target?.damage : encounter.active ? encounter.getEnemyDamageSnapshot() : null,
        combatProjection: view.combatProjection,
        targets: gunnery.practiceTargets.map(t => ({
          id: t.spec.id,
          name: t.spec.name,
          position: t.spec.position,
          health: t.health,
          maxHealth: t.spec.maxHealth,
          destroyed: t.destroyed,
        })),
        dogfight: dogfight
          ? {
              phase: dogfight.phase,
              outcome: team?.session.report?.outcome ?? dogfight.outcome,
              difficulty: encounter.difficulty,
              elapsedSeconds: team ? team.session.tick / 60 : dogfight.elapsedSeconds,
              observationRemaining: dogfight.observationRemaining,
              observationDuration: dogfight.observationDuration,
              report: team?.session.report ?? dogfight.report,
            }
          : null,
        gunEffects: view.gunEffectsStats(),
        damageEffects: view.damageEffectsStats(),
        visualDamage: view.visualDamageStats(),
        pilotPosture: view.pilotPostureStats(),
        audio: gunAudio.getStats(),
        render: view.renderInfo(),
        gunsight: view.gunsight,
        cameraMode: view.cameraMode,
        pilotVisible: view.pilotVisible,
        planeVisible: view.planeVisible,
        wingmanVisible: view.wingmanVisible,
        physicalSight: view.physicalSight,
        damageHud: {
          panelVisible: !element('damagePlate').hidden,
          status: element('conditionStatus').textContent,
          warnings: Array.from(document.querySelectorAll<HTMLElement>('#safetyWarnings .safety-warning'))
            .filter(chip => !chip.hidden).map(chip => chip.dataset.warning),
          gunHeat: element('conditionGunHeat').textContent,
          parts: Object.fromEntries(Array.from(document.querySelectorAll<HTMLElement>('#conditionParts .condition-part')).map(row => {
            const value = row.querySelector('b')?.textContent ?? ''
            const state = row.querySelector('span')?.textContent ?? ''
            return [row.dataset.part, { value, state, tier: row.dataset.state }]
          })),
        },
      }
    },
    setCameraMode(mode: CameraMode, persist = true) {
      setCameraMode(mode, persist)
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear: false, level: false, distance: false, camera: false, pause: false,
      }
      const eHud = team ? team.hud : encounter.active ? encounter.getHudSnapshot(game.state) : null
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud, team)
      updateReticle()
      hud(performance.now())
      return view.cameraMode
    },
    setLook(lookX: number, lookY: number, rear = false) {
      view.snapCamera()
      const ctrl = {
        roll: 0, pitch: 0, lookX, lookY, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear, level: false, distance: false, camera: false, pause: false,
      }
      const eHud = team ? team.hud : encounter.active ? encounter.getHudSnapshot(game.state) : null
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud, team)
      updateReticle()
      hud(performance.now())
      return { cameraMode: view.cameraMode, gunsight: view.gunsight, physicalSight: view.physicalSight }
    },
    poseFlight(options: {
      position?: { x: number; y: number; z: number }
      yaw?: number
      pitch?: number
      bank?: number
      speed?: number
      throttle?: number
      lookX?: number
      lookY?: number
      rear?: boolean
    }) {
      if (team) {
        if (game.mode !== 'flying') fly()
        const states = new Set([game.state, team.planes.player.state])
        for (const state of states) {
          const mutable = state as unknown as {
            position: Vector3; orientation: Quaternion
            speed: number; pitchRate: number; rollRate: number
          }
          if (options.position) mutable.position.set(options.position.x, options.position.y, options.position.z)
          mutable.orientation.setFromAxisAngle(new Vector3(0, 1, 0), options.yaw ?? 0)
          if (options.pitch) {
            mutable.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), options.pitch))
          }
          if (options.bank) {
            mutable.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), options.bank))
          }
          mutable.orientation.normalize()
          mutable.speed = options.speed ?? (mutable.speed || 40)
          mutable.pitchRate = 0
          mutable.rollRate = 0
        }
        game.previous = game.state
        game.phase = 'Airborne'
        game.landing = undefined
        if (options.throttle !== undefined) game.throttle = options.throttle
        view.snapCamera()
        const ctrl = {
          roll: 0, pitch: 0, lookX: options.lookX ?? 0, lookY: options.lookY ?? 0, power: 0,
          brake: false, focus: false, fire: false, assist: false, boost: false,
          rear: !!options.rear, level: false, distance: false, camera: false, pause: false,
        }
        view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, team.hud, team)
        updateReticle()
        hud(performance.now())
        return true
      }
      if (game.mode !== 'flying') fly()
      const next = createFlightState(options.speed ?? (game.state.speed || 40))
      if (options.position) {
        next.position.set(options.position.x, options.position.y, options.position.z)
      } else {
        next.position.copy(game.state.position)
      }
      next.orientation.setFromAxisAngle(new Vector3(0, 1, 0), options.yaw ?? 0)
      if (options.pitch) {
        next.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), options.pitch))
      }
      if (options.bank) {
        next.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), options.bank))
      }
      next.orientation.normalize()
      game.state = game.previous = next
      if (options.throttle !== undefined) game.throttle = options.throttle
      view.snapCamera()
      const ctrl = {
        roll: 0, pitch: 0, lookX: options.lookX ?? 0, lookY: options.lookY ?? 0, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear: !!options.rear, level: false, distance: false, camera: false, pause: false,
      }
      const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud, team)
      updateReticle()
      hud(performance.now())
      return true
    },
    crashEnemies() {
      if (!team) return false
      for (const role of ['enemyLead', 'enemyWing'] as const) {
        team.session.aircraft(role).state.position.y = -10
      }
      return true
    },
    serviceWingman(job: WingmanServiceJob) {
      return mission ? mission.serviceWingman(job) : 'solo'
    },
    cancelWingmanService() {
      return mission ? mission.cancelWingmanService() : false
    },
    rejoinWingman() {
      return mission ? mission.rejoinWingman() : 'solo'
    },
    poseTeamAircraft(
      role: 'wingman' | 'enemyLead' | 'enemyWing',
      options: {
        position?: { x: number; y: number; z: number }
        yaw?: number
        pitch?: number
        bank?: number
        speed?: number
      },
    ) {
      if (!team) return false
      const current = team.session.aircraft(role)
      if (current.damage.destroyed) return false
      const mutable = current.state as unknown as {
        position: Vector3; orientation: Quaternion
        speed: number; pitchRate: number; rollRate: number
      }
      if (options.position) mutable.position.set(options.position.x, options.position.y, options.position.z)
      mutable.orientation.setFromAxisAngle(new Vector3(0, 1, 0), options.yaw ?? 0)
      if (options.pitch) {
        mutable.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), options.pitch))
      }
      if (options.bank) {
        mutable.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), options.bank))
      }
      mutable.orientation.normalize()
      mutable.speed = options.speed ?? (mutable.speed || 40)
      mutable.pitchRate = 0
      mutable.rollRate = 0
      const activeTeam = team
      activeTeam.planes = Object.fromEntries(
        roles.map(roleKey => [roleKey, activeTeam.session.aircraft(roleKey)]),
      ) as TeamFlight['planes']
      return true
    },
    applyTestDamage(
      target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
      component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
      hits = 1,
    ) {
      let tracker: AircraftDamage
      let posePosition: { x: number; y: number; z: number }
      let poseOrientation: Quaternion
      let targetId: string
      let shooterId: string
      let shooterTeam: string
      let targetTeam: string
      if (team) {
        const role = target === 'wingman' ? 'wingman'
          : target === 'enemyWing' ? 'enemyWing'
            : target === 'player' ? 'player' : 'enemyLead'
        targetId = aircraftIds[role]
        const aircraft = (team.session as unknown as {
          sim: { aircraft: ReadonlyMap<string, { damage: AircraftDamage }> }
        }).sim.aircraft.get(targetId)
        if (!aircraft) return null
        tracker = aircraft.damage
        targetId = tracker.aircraftId
        const snapshot = team.planes[role]
        posePosition = snapshot.state.position
        poseOrientation = snapshot.state.orientation
        const friendly = role === 'player' || role === 'wingman'
        shooterId = friendly ? 'dr1-test' : 'camel-test'
        shooterTeam = friendly ? 'DE' : 'RFC'
        targetTeam = friendly ? 'RFC' : 'DE'
      } else {
        if (!encounter.active) return null
        tracker = target === 'player' ? encounter.playerDamage : encounter.enemyDamage
        const pose = target === 'player' ? game.state : encounter.enemyState
        posePosition = pose.position
        poseOrientation = pose.orientation
        targetId = target === 'player' ? encounter.playerDamage.aircraftId : 'dr1-1'
        shooterId = target === 'player' ? 'dr1-1' : encounter.playerDamage.aircraftId
        shooterTeam = target === 'player' ? 'DE' : 'RFC'
        targetTeam = target === 'player' ? 'RFC' : 'DE'
      }
      const appliedEvents = []
      for (let i = 0; i < hits; i++) {
        const applied = tracker.applyDamageEvent(
          {
            tick: i,
            timeSeconds: 0,
            shooterId,
            shooterTeam,
            targetId,
            targetTeam,
            projectileId: ++debugShotSeq,
            gun: 'left',
            tracer: true,
            position: { x: posePosition.x, y: posePosition.y, z: posePosition.z },
            shooterPosition: { x: posePosition.x, y: posePosition.y, z: posePosition.z + 50 },
            damage: 10,
            fraction: 0.5,
          },
          posePosition,
          poseOrientation,
          component,
        )
        if (applied) appliedEvents.push(applied)
      }
      view.ingestDamageEvents(appliedEvents)
      if (team) {
        const activeTeam = team
        activeTeam.planes = Object.fromEntries(
          roles.map(role => [role, activeTeam.session.aircraft(role)]),
        ) as TeamFlight['planes']
        view.markDirty()
        return tracker.getSnapshot(ground?.ready ?? game.serviceEligible)
      }
      const eHud = encounter.getHudSnapshot(game.state)
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear: false, level: false, distance: false, camera: false, pause: false,
      }
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud)
      hud(performance.now())
      return tracker.getSnapshot(ground?.ready ?? game.serviceEligible)
    },
    restoreTestDamage(
      target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
      patch: Partial<AircraftDamageSnapshot> & { condition?: Partial<AircraftDamageSnapshot['condition']> },
    ) {
      let tracker: AircraftDamage
      if (team) {
        const role = target === 'wingman' ? 'wingman'
          : target === 'enemyWing' ? 'enemyWing'
            : target === 'player' ? 'player' : 'enemyLead'
        const targetId = aircraftIds[role]
        const aircraft = (team.session as unknown as {
          sim: { aircraft: ReadonlyMap<string, { damage: AircraftDamage }> }
        }).sim.aircraft.get(targetId)
        if (!aircraft) return null
        tracker = aircraft.damage
      } else {
        if (!encounter.active) return null
        tracker = target === 'player' ? encounter.playerDamage : encounter.enemyDamage
      }
      const current = tracker.getSnapshot(ground?.ready ?? game.serviceEligible)
      const { condition, ...rest } = patch
      tracker.restoreCondition({
        ...current,
        ...rest,
        condition: { ...current.condition, ...condition },
      })
      if (team) {
        const activeTeam = team
        activeTeam.planes = Object.fromEntries(
          roles.map(role => [role, activeTeam.session.aircraft(role)]),
        ) as TeamFlight['planes']
        view.markDirty()
        return tracker.getSnapshot(ground?.ready ?? game.serviceEligible)
      }
      const eHud = encounter.getHudSnapshot(game.state)
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus: false, fire: false, assist: false, boost: false,
        rear: false, level: false, distance: false, camera: false, pause: false,
      }
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud)
      hud(performance.now())
      return tracker.getSnapshot(ground?.ready ?? game.serviceEligible)
    },
    aimAtTarget(targetId: string, distanceMeters = 120) {
      if (team) return false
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
      if (team || !encounter.active) return false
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
        rear: false, level: false, distance: false, camera: false, pause: false,
      }
      const eHud = encounter.getHudSnapshot(game.state)
      view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud)
      updateReticle()
      hud(performance.now())
      return true
    },
    stepTicks(ticks: number, trigger = false, focus = false, render = true) {
      if (team) {
        const ctrl = { ...readControls({ status: 'disconnected' }, keys, tuning), fire: trigger, focus }
        for (let i = 0; i < ticks && game.mode === 'flying'; i++) advanceTeam(STEP_SECONDS, ctrl)
        if (render) {
          view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, team.hud, team)
          updateReticle()
          hud(performance.now())
        }
        return team.observer.stats
      }
      if (isDogfightMode && dogfight && dogfight.phase === 'observing' && game.mode === 'crashed') {
        const ctrl = {
          roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
          brake: false, focus, fire: false, assist: false, boost: false,
          rear: false, level: false, distance: false, camera: false, pause: false,
        }
        for (let i = 0; i < ticks && !dogfight?.report; i++) {
          encounter.stepFromFlight(game)
          processGunneryEvents()
          evaluateDogfight(STEP_SECONDS)
          const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
          view.draw(game, ctrl, STEP_SECONDS, gunnery, i === ticks - 1 || !!dogfight?.report, encounter, eHud)
        }
        updateReticle()
        hud(performance.now())
        return gunnery.getHudSnapshot()
      }
      if (game.mode !== 'flying') fly()
      const ctrl = {
        roll: 0, pitch: 0, lookX: 0, lookY: 0, power: 0,
        brake: false, focus, fire: trigger, assist: false, boost: false,
        rear: false, level: false, distance: false, camera: false, pause: false,
      }
      for (let i = 0; i < ticks && !dogfight?.report; i++) {
        game.advance(STEP_SECONDS, ctrl, (flight, tickControls) => {
          stepSimulationTick(flight, tickControls as ReturnType<typeof readControls>)
        })
        processGunneryEvents()
        if (isDogfightMode && dogfight) evaluateDogfight(STEP_SECONDS)
        const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
        view.draw(game, ctrl, STEP_SECONDS, gunnery, i === ticks - 1 || !!dogfight?.report, encounter, eHud)
      }
      updateReticle()
      hud(performance.now())
      return gunnery.getHudSnapshot()
    },
    stepControls(
      ticks: number,
      inputControls: {
        roll?: number
        pitch?: number
        power?: number
        brake?: boolean
        boost?: boolean
        throttle?: number
      } = {},
      render = false,
    ) {
      if (game.mode !== 'flying') fly()
      if (inputControls.throttle !== undefined) {
        game.throttle = Math.max(0, Math.min(1, inputControls.throttle))
      }
      const ctrl = {
        roll: inputControls.roll ?? 0,
        pitch: inputControls.pitch ?? 0,
        lookX: 0,
        lookY: 0,
        power: inputControls.power ?? 0,
        brake: !!inputControls.brake,
        focus: false,
        fire: false,
        assist: false,
        boost: !!inputControls.boost,
        rear: false,
        level: false,
        distance: false,
        camera: false,
        pause: false,
      }
      for (let i = 0; i < ticks && game.mode === 'flying'; i++) {
        game.advance(STEP_SECONDS, ctrl, (flight, tickControls) => {
          stepSimulationTick(flight, tickControls as ReturnType<typeof readControls>)
        })
        processGunneryEvents()
        if (isDogfightMode && dogfight) evaluateDogfight(STEP_SECONDS)
      }
      if (render) {
        const eHud = encounter.active ? encounter.getHudSnapshot(game.state) : null
        view.draw(game, ctrl, STEP_SECONDS, gunnery, true, encounter, eHud, team)
        updateReticle()
        hud(performance.now())
      }
      const a = attitude(game.state)
      return {
        mode: game.mode,
        phase: game.phase,
        landing: game.landing ?? null,
        grounded: game.grounded,
        speed: game.state.speed,
        throttle: game.throttle,
        clearance: game.clearance,
        surfaceY: game.surface(game.state.position.x, game.state.position.z),
        range: game.range,
        returning: game.returning,
        position: { x: game.state.position.x, y: game.state.position.y, z: game.state.position.z },
        attitude: { pitch: a.x, yaw: a.y, bank: a.z },
      }
    },
    setFrozen(value: boolean) {
      frozen = value
      last = performance.now()
    },
  }

  window.addEventListener('resize', view.resize)
  window.addEventListener('gamepaddisconnected', event => {
    if (event.gamepad.index === padSession.index && game.mode === 'flying') {
      pause('Controller disconnected. Reconnect or use the keyboard to resume.', 'Disconnect event')
    }
  })
  window.addEventListener('blur', () => {
    nav.reset()
    keys.clear()
    touch = undefined
    clearTouchStates()
  })
  function onWindowInactive() {
    gunAudio.suspend()
    if (game.mode === 'flying' && (!dogfight || dogfight.phase === 'active' || dogfight.phase === 'observing')) {
      pause('Window inactive', 'Window blur')
    }
  }
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(request)
    syncDogfightMusic()
    if (document.hidden) {
      nav.reset()
      keys.clear()
      touch = undefined
      clearTouchStates()
      gunAudio.suspend()
      if (game.mode === 'flying' && (!dogfight || dogfight.phase === 'active' || dogfight.phase === 'observing')) {
        pause('Flight suspended', 'Visibility')
      }
    } else {
      last = performance.now()
      request = requestAnimationFrame(frame)
    }
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted && !document.hidden) {
      cancelAnimationFrame(request)
      last = performance.now()
      request = requestAnimationFrame(frame)
    }
  })
  window.addEventListener('pagehide', event => {
    cancelAnimationFrame(request)
    nav.reset()
    if (game.mode === 'flying') pause('Flight suspended', 'Page hidden')
    music.pause()
    briefingMusic?.pause()
    combatMusic?.pause()
    reportMusic?.pause()
    gunAudio.suspend()
    if (!event.persisted) {
      music.dispose()
      briefingMusic?.dispose()
      combatMusic?.dispose()
      reportMusic?.dispose()
      gunAudio.dispose()
      view.dispose()
    }
  })
  if (isDogfightMode || ground) {
    sync()
  }
  request = requestAnimationFrame(frame)
}

start().catch(error => {
  console.error(error)
  element('prompt').innerHTML = '<a href="/">Return home</a>'
  element('message').textContent = 'Unable to start flight. Check WebGL 2 support in diagnostics.'
})
