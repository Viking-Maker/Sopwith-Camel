import { createControllerSession } from '../ui/controller-session'
import {
  AIRCRAFT_CATALOG,
  cycleAircraftCatalogId,
  getAircraftCatalogEntry,
  type AircraftCatalogId,
  type AircraftDetailLevel,
} from '../aircraft/index.ts'
import { createScreenMusicController } from '../audio/tracks.ts'
import { createPadNavigation } from '../diagnostics/gamepad-nav.ts'
import { createDevicePreferences } from '../settings/preferences.ts'
import { createHangarScene, type HangarSceneController } from './hangar-scene.ts'
import {
  CAMERA_PRESETS,
  createInitialHangarState,
  cycleCameraPreset,
  type CameraPresetId,
  type OrbitCameraState,
} from './hangar-state.ts'

interface HangarDebugHandle {
  setAircraft(id: AircraftCatalogId): void
  setPreset(id: CameraPresetId, immediate?: boolean): void
  setOrbit(orbit: Partial<OrbitCameraState>, immediate?: boolean): void
  setDetailLevel(level: AircraftDetailLevel): void
  setLiveryIndex(index: number): void
  setPropellerRunning(running: boolean): void
  setControlDemo(enabled: boolean): void
  setWireframe(enabled: boolean): void
  setHudVisible(visible: boolean): void
  renderFrame(dtSeconds?: number): void
  getMetrics(): ReturnType<HangarSceneController['getMetrics']>
}

declare global {
  interface Window {
    __HANGAR__?: HangarDebugHandle
  }
}

function formatMemoryMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function renderFallback(root: HTMLElement, message: string): void {
  root.innerHTML = ''
  const wrap = document.createElement('div')
  wrap.className = 'hangar-fallback'
  wrap.innerHTML = `
    <section class="hangar-fallback-card" role="alert">
      <h2>Hangar Preview Unavailable</h2>
      <p>${message}</p>
      <a class="hangar-link hangar-link-home" href="/">Return Home</a>
    </section>
  `
  root.appendChild(wrap)
}

function mountHangar(): void {
  const root = document.getElementById('hangar-root')
  if (!root) throw new Error('Missing #hangar-root container')

  const viewport = document.createElement('div')
  viewport.className = 'hangar-viewport'
  root.appendChild(viewport)

  let sceneCtrl: HangarSceneController
  try {
    sceneCtrl = createHangarScene(viewport)
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'WebGL context could not be created.'
    renderFallback(root, `Unable to start the 3D hangar renderer: ${reason}`)
    return
  }

  const state = createInitialHangarState()

  // Build HUD overlay
  const hud = document.createElement('div')
  hud.className = 'hangar-hud'
  root.appendChild(hud)

  const topbar = document.createElement('header')
  topbar.className = 'hangar-topbar'
  hud.appendChild(topbar)

  const initialEntry = getAircraftCatalogEntry(state.aircraftId)

  const titleWrap = document.createElement('div')
  titleWrap.className = 'hangar-topbar-left'
  titleWrap.innerHTML = `
    <div class="hangar-title-card">
      <div class="hangar-kicker-row">
        <p class="hangar-kicker" id="hangar-nationality">${initialEntry.nationality}</p>
        <span class="hangar-badge" id="hangar-status-badge">Player Flight Aircraft</span>
      </div>
      <h1 id="hangar-aircraft-title">${initialEntry.spec.name} ${initialEntry.spec.variant}</h1>
      <p class="hangar-subtitle" id="hangar-livery-label">${initialEntry.spec.role} · ${initialEntry.spec.defaultMarkings.label}</p>
      <dl class="hangar-specs" id="hangar-specs-list" aria-label="Aircraft specifications"></dl>
    </div>
  `
  topbar.appendChild(titleWrap)

  const topRight = document.createElement('div')
  topRight.className = 'hangar-top-right'
  topbar.appendChild(topRight)

  const statsEl = document.createElement('div')
  statsEl.className = 'hangar-stats'
  statsEl.setAttribute('role', 'status')
  statsEl.setAttribute('aria-live', 'polite')
  statsEl.innerHTML = `
    <div class="stat-item"><span class="stat-label">LOD</span><span class="stat-value" data-stat="lod">HIGH</span></div>
    <div class="stat-item"><span class="stat-label">Aircraft Tris</span><span class="stat-value" data-stat="tris">—</span></div>
    <div class="stat-item"><span class="stat-label">Draw Calls</span><span class="stat-value" data-stat="calls">—</span></div>
    <div class="stat-item"><span class="stat-label">Est. Memory</span><span class="stat-value" data-stat="mem">—</span></div>
  `
  topRight.appendChild(statsEl)

  const preferences = createDevicePreferences()
  const hangarMusic = createScreenMusicController('hangar', preferences, { fadeInMs: 650 })

  const musicToggleBtn = document.createElement('button')
  musicToggleBtn.type = 'button'
  musicToggleBtn.className = 'hangar-btn'
  musicToggleBtn.dataset.control = 'hangar-music'
  const syncMusicBtn = () => {
    const on = preferences.get().musicEnabled
    musicToggleBtn.setAttribute('aria-pressed', String(on))
    if (!on || hangarMusic.state === 'muted') {
      musicToggleBtn.textContent = 'Music Off'
    } else if (hangarMusic.state === 'blocked') {
      musicToggleBtn.textContent = 'Music Retry'
    } else if (hangarMusic.state === 'playing') {
      musicToggleBtn.textContent = 'Music On'
    } else {
      musicToggleBtn.textContent = 'Play Music'
    }
  }
  syncMusicBtn()
  const unsubMusic = hangarMusic.onStateChange(syncMusicBtn)
  const unsubPrefs = preferences.subscribe(syncMusicBtn)
  musicToggleBtn.addEventListener('click', () => {
    if (!preferences.get().musicEnabled) {
      hangarMusic.setEnabled(true)
      hangarMusic.activate()
    } else if (hangarMusic.state === 'idle' || hangarMusic.state === 'blocked') {
      hangarMusic.activate()
    } else {
      hangarMusic.toggleMute()
    }
    syncMusicBtn()
  })
  topRight.appendChild(musicToggleBtn)

  const hudToggleBtn = document.createElement('button')
  hudToggleBtn.type = 'button'
  hudToggleBtn.className = 'hangar-btn hangar-hud-toggle'
  hudToggleBtn.textContent = 'Hide HUD'
  topRight.appendChild(hudToggleBtn)

  const dock = document.createElement('section')
  dock.className = 'hangar-dock'
  dock.setAttribute('aria-label', 'Aircraft inspection controls')
  hud.appendChild(dock)

  // Row 0: Aircraft inspection selector (Sopwith Camel vs Fokker Dr.I)
  const aircraftRow = document.createElement('div')
  aircraftRow.className = 'hangar-row'
  aircraftRow.setAttribute('role', 'group')
  aircraftRow.setAttribute('aria-label', 'Select aircraft to inspect')
  aircraftRow.innerHTML = '<span class="row-label">Aircraft</span>'
  const aircraftButtons = new Map<AircraftCatalogId, HTMLButtonElement>()
  for (const entry of AIRCRAFT_CATALOG) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'hangar-btn hangar-btn-aircraft'
    btn.dataset.aircraft = entry.id
    btn.textContent = entry.shortLabel
    btn.addEventListener('click', () => setAircraft(entry.id))
    aircraftRow.appendChild(btn)
    aircraftButtons.set(entry.id, btn)
  }
  dock.appendChild(aircraftRow)

  // Row 1: Camera view presets
  const viewsRow = document.createElement('div')
  viewsRow.className = 'hangar-row'
  viewsRow.innerHTML = '<span class="row-label">Views</span>'
  const presetButtons = new Map<CameraPresetId, HTMLButtonElement>()
  for (const preset of CAMERA_PRESETS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'hangar-btn'
    btn.dataset.preset = preset.id
    btn.textContent = preset.label
    btn.addEventListener('click', () => applyPreset(preset.id))
    viewsRow.appendChild(btn)
    presetButtons.set(preset.id, btn)
  }
  dock.appendChild(viewsRow)

  // Row 2: Aircraft systems, LOD, markings & navigation
  const controlsRow = document.createElement('div')
  controlsRow.className = 'hangar-row'
  controlsRow.innerHTML = '<span class="row-label">Inspect</span>'

  const propBtn = document.createElement('button')
  propBtn.type = 'button'
  propBtn.className = 'hangar-btn hangar-btn-prop'
  propBtn.textContent = 'Start Propeller'
  propBtn.addEventListener('click', () => setPropeller(!state.propellerRunning))
  controlsRow.appendChild(propBtn)

  const demoBtn = document.createElement('button')
  demoBtn.type = 'button'
  demoBtn.className = 'hangar-btn'
  demoBtn.textContent = 'Control Surfaces'
  demoBtn.addEventListener('click', () => setControlDemo(!state.controlDemo))
  controlsRow.appendChild(demoBtn)

  const wireBtn = document.createElement('button')
  wireBtn.type = 'button'
  wireBtn.className = 'hangar-btn'
  wireBtn.textContent = 'Wireframe'
  wireBtn.addEventListener('click', () => setWireframe(!state.wireframe))
  controlsRow.appendChild(wireBtn)

  const lodHighBtn = document.createElement('button')
  lodHighBtn.type = 'button'
  lodHighBtn.className = 'hangar-btn'
  lodHighBtn.textContent = 'LOD: High'
  lodHighBtn.addEventListener('click', () => setDetailLevel('high'))
  controlsRow.appendChild(lodHighBtn)

  const lodLowBtn = document.createElement('button')
  lodLowBtn.type = 'button'
  lodLowBtn.className = 'hangar-btn'
  lodLowBtn.textContent = 'LOD: Low'
  lodLowBtn.addEventListener('click', () => setDetailLevel('low'))
  controlsRow.appendChild(lodLowBtn)

  const liveryBtn = document.createElement('button')
  liveryBtn.type = 'button'
  liveryBtn.className = 'hangar-btn'
  liveryBtn.textContent = 'Markings'
  liveryBtn.addEventListener('click', () => setLivery(state.liveryIndex + 1))
  controlsRow.appendChild(liveryBtn)

  const zoomInBtn = document.createElement('button')
  zoomInBtn.type = 'button'
  zoomInBtn.className = 'hangar-btn'
  zoomInBtn.textContent = 'Zoom +'
  zoomInBtn.addEventListener('click', () => sceneCtrl.zoomBy(-1.1))
  controlsRow.appendChild(zoomInBtn)

  const zoomOutBtn = document.createElement('button')
  zoomOutBtn.type = 'button'
  zoomOutBtn.className = 'hangar-btn'
  zoomOutBtn.textContent = 'Zoom −'
  zoomOutBtn.addEventListener('click', () => sceneCtrl.zoomBy(1.1))
  controlsRow.appendChild(zoomOutBtn)

  const resetBtn = document.createElement('button')
  resetBtn.type = 'button'
  resetBtn.className = 'hangar-btn'
  resetBtn.textContent = 'Reset Camera'
  resetBtn.addEventListener('click', () => {
    state.preset = 'front-quarter'
    sceneCtrl.resetCamera(false)
    syncUi()
  })
  controlsRow.appendChild(resetBtn)

  const homeLink = document.createElement('a')
  homeLink.className = 'hangar-link hangar-link-home'
  homeLink.href = '/'
  homeLink.textContent = 'Return Home'
  controlsRow.appendChild(homeLink)

  dock.appendChild(controlsRow)

  const hints = document.createElement('div')
  hints.className = 'hangar-hints'
  hints.innerHTML = `
    <span>Mouse/Touch: Drag to orbit · Scroll/Pinch to zoom · [ / ] switch aircraft</span>
    <span>Xbox Pad: Left Stick orbit · Triggers/Right Stick zoom · LB/RB views · D-Pad + A controls · X prop · Y demo · B reset</span>
  `
  dock.appendChild(hints)

  const nationalityEl = titleWrap.querySelector<HTMLElement>('#hangar-nationality')!
  const statusBadgeEl = titleWrap.querySelector<HTMLElement>('#hangar-status-badge')!
  const aircraftTitleEl = titleWrap.querySelector<HTMLElement>('#hangar-aircraft-title')!
  const liveryLabelEl = titleWrap.querySelector<HTMLElement>('#hangar-livery-label')!
  const specsListEl = titleWrap.querySelector<HTMLElement>('#hangar-specs-list')!
  const statLodEl = statsEl.querySelector<HTMLElement>('[data-stat="lod"]')!
  const statTrisEl = statsEl.querySelector<HTMLElement>('[data-stat="tris"]')!
  const statCallsEl = statsEl.querySelector<HTMLElement>('[data-stat="calls"]')!
  const statMemEl = statsEl.querySelector<HTMLElement>('[data-stat="mem"]')!

  const focusables: HTMLElement[] = [
    ...Array.from(aircraftButtons.values()),
    ...Array.from(presetButtons.values()),
    propBtn,
    demoBtn,
    wireBtn,
    lodHighBtn,
    lodLowBtn,
    liveryBtn,
    zoomInBtn,
    zoomOutBtn,
    resetBtn,
    homeLink,
    musicToggleBtn,
    hudToggleBtn,
  ]

  let lastRenderedSpecsAircraft: AircraftCatalogId | null = null

  function syncUi(): void {
    for (const [id, btn] of aircraftButtons) {
      btn.setAttribute('aria-pressed', String(state.aircraftId === id))
    }
    for (const [id, btn] of presetButtons) {
      btn.setAttribute('aria-pressed', String(state.preset === id))
    }
    propBtn.textContent = state.propellerRunning ? 'Stop Propeller' : 'Start Propeller'
    propBtn.setAttribute('aria-pressed', String(state.propellerRunning))
    demoBtn.setAttribute('aria-pressed', String(state.controlDemo))
    wireBtn.setAttribute('aria-pressed', String(state.wireframe))
    lodHighBtn.setAttribute('aria-pressed', String(state.detailLevel === 'high'))
    lodLowBtn.setAttribute('aria-pressed', String(state.detailLevel === 'low'))
    hud.classList.toggle('is-hidden', !state.hudVisible)
    hudToggleBtn.textContent = state.hudVisible ? 'Hide HUD' : 'Show HUD'

    const entry = getAircraftCatalogEntry(state.aircraftId)
    const preset = entry.spec.liveryPresets[state.liveryIndex] ?? entry.spec.defaultMarkings
    nationalityEl.textContent = `${entry.nationality} · ${entry.serviceLabel}`
    statusBadgeEl.textContent = entry.inspectionOnly ? 'Inspection Only' : 'Player Flight Aircraft'
    statusBadgeEl.dataset.faction = entry.spec.faction
    aircraftTitleEl.textContent = `${entry.spec.name} ${entry.spec.variant}`
    liveryLabelEl.textContent = `${entry.spec.role} · ${preset.label}`

    if (lastRenderedSpecsAircraft !== entry.id) {
      lastRenderedSpecsAircraft = entry.id
      specsListEl.innerHTML = entry.summarySpecs
        .map(
          item =>
            `<div class="spec-item"><dt>${item.label}</dt><dd>${item.value}</dd></div>`,
        )
        .join('')
    }
  }

  function refreshStats(): void {
    const m = sceneCtrl.getMetrics()
    statLodEl.textContent = m.aircraft.detailLevel.toUpperCase()
    statTrisEl.textContent = m.aircraft.triangles.toLocaleString()
    statCallsEl.textContent = `${m.aircraft.estimatedDrawCalls} (${m.sceneDrawCalls} total)`
    statMemEl.textContent = formatMemoryMb(m.aircraft.estimatedTotalBytes)
  }

  function setAircraft(id: AircraftCatalogId): void {
    if (state.aircraftId === id) return
    state.aircraftId = id
    state.liveryIndex = 0
    sceneCtrl.setAircraft(id)
    syncUi()
    refreshStats()
  }

  function applyPreset(id: CameraPresetId, immediate = false): void {
    state.preset = id
    sceneCtrl.setPreset(id, immediate)
    syncUi()
  }

  function setDetailLevel(level: AircraftDetailLevel): void {
    preferences.update({ graphicsQuality: level })
  }

  function applyQuality() {
    const level = preferences.get().graphicsQuality === 'low' ? 'low' : 'high'
    if (level === state.detailLevel) return
    state.detailLevel = level
    sceneCtrl.setDetailLevel(level)
    syncUi()
    refreshStats()
  }

  function setLivery(index: number): void {
    const entry = getAircraftCatalogEntry(state.aircraftId)
    const count = entry.spec.liveryPresets.length
    state.liveryIndex = ((index % count) + count) % count
    sceneCtrl.setLiveryIndex(state.liveryIndex)
    syncUi()
    refreshStats()
  }

  function setPropeller(running: boolean): void {
    state.propellerRunning = running
    sceneCtrl.setPropellerRunning(running)
    syncUi()
  }

  function setControlDemo(enabled: boolean): void {
    state.controlDemo = enabled
    sceneCtrl.setControlDemo(enabled)
    syncUi()
  }

  function setWireframe(enabled: boolean): void {
    state.wireframe = enabled
    sceneCtrl.setWireframe(enabled)
    syncUi()
  }

  function setHudVisible(visible: boolean): void {
    state.hudVisible = visible
    syncUi()
  }

  hudToggleBtn.addEventListener('click', () => setHudVisible(!state.hudVisible))

  // Pointer (mouse + single/two-finger touch) orbit & pinch zoom
  const activePointers = new Map<number, { x: number; y: number }>()
  let lastPinchDist = 0

  viewport.addEventListener('pointerdown', e => {
    viewport.setPointerCapture(e.pointerId)
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values())
      lastPinchDist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y)
    }
  })

  viewport.addEventListener('pointermove', e => {
    const prev = activePointers.get(e.pointerId)
    if (!prev) return
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    prev.x = e.clientX
    prev.y = e.clientY

    if (activePointers.size === 1) {
      sceneCtrl.orbitBy(-dx * 0.0075, dy * 0.0065)
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values())
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y)
      if (lastPinchDist > 0) {
        sceneCtrl.zoomBy((lastPinchDist - dist) * 0.025)
      }
      lastPinchDist = dist
    }
  })

  const releasePointer = (e: PointerEvent) => {
    activePointers.delete(e.pointerId)
    if (activePointers.size < 2) lastPinchDist = 0
  }
  viewport.addEventListener('pointerup', releasePointer)
  viewport.addEventListener('pointercancel', releasePointer)

  viewport.addEventListener(
    'wheel',
    e => {
      e.preventDefault()
      sceneCtrl.zoomBy(e.deltaY * 0.008)
    },
    { passive: false },
  )

  viewport.addEventListener('dblclick', () => applyPreset('front-quarter'))

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const key = e.key.toLowerCase()
    if (key === 'arrowleft' || key === 'a') sceneCtrl.orbitBy(-0.14, 0)
    else if (key === 'arrowright' || key === 'd') sceneCtrl.orbitBy(0.14, 0)
    else if (key === 'arrowup' || key === 'w') sceneCtrl.orbitBy(0, 0.1)
    else if (key === 'arrowdown' || key === 's') sceneCtrl.orbitBy(0, -0.1)
    else if (key === '+' || key === '=') sceneCtrl.zoomBy(-0.8)
    else if (key === '-') sceneCtrl.zoomBy(0.8)
    else if (key === 'p') setPropeller(!state.propellerRunning)
    else if (key === 'c') setControlDemo(!state.controlDemo)
    else if (key === 'f') setWireframe(!state.wireframe)
    else if (key === 'l') setDetailLevel(state.detailLevel === 'high' ? 'low' : 'high')
    else if (key === '[') setAircraft(cycleAircraftCatalogId(state.aircraftId, -1))
    else if (key === ']') setAircraft(cycleAircraftCatalogId(state.aircraftId, 1))
    else if (key === 'r') applyPreset('front-quarter')
    else if (key === 'h') setHudVisible(!state.hudVisible)
    else if (key === 'm') {
      if (!preferences.get().musicEnabled) {
        hangarMusic.setEnabled(true)
        hangarMusic.activate()
      } else if (hangarMusic.state === 'idle' || hangarMusic.state === 'blocked') {
        hangarMusic.activate()
      } else {
        hangarMusic.toggleMute()
      }
      syncMusicBtn()
    }
    else if (key >= '1' && key <= String(CAMERA_PRESETS.length)) {
      const preset = CAMERA_PRESETS[Number(key) - 1]
      if (preset) applyPreset(preset.id)
    }
  })

  applyQuality()
  preferences.subscribe(applyQuality)

  // Xbox controller support: sticks for orbit/zoom, LB/RB for views, D-pad/A for HUD, X/Y/B/View shortcuts
  const padSession = createControllerSession()
  const padNav = createPadNavigation()
  let prevX = false
  let prevY = false
  let prevLb = false
  let prevRb = false
  let prevView = false
  let prevStart = false

  function moveFocus(step: number): void {
    const active = document.activeElement as HTMLElement | null
    const idx = active ? focusables.indexOf(active) : -1
    const next = focusables[(idx + step + focusables.length) % focusables.length]
    next?.focus()
  }

  function pollGamepad(dt: number, now: number): void {
    const controller = padSession.sample()
    if (controller.status !== 'connected') { padNav.reset(); return }

    // Analog left stick orbits camera; right stick Y / triggers zoom
    const lx = controller.axes[0] ?? 0
    const ly = controller.axes[1] ?? 0
    const ry = controller.axes[3] ?? 0
    const lt = controller.buttons[6]?.value ?? 0
    const rt = controller.buttons[7]?.value ?? 0

    if (Math.abs(lx) > 0.16 || Math.abs(ly) > 0.16) {
      sceneCtrl.orbitBy(lx * 1.9 * dt, -ly * 1.3 * dt)
    }
    const zoomInput = (Math.abs(ry) > 0.16 ? ry : 0) + (lt - rt)
    if (Math.abs(zoomInput) > 0.08) {
      sceneCtrl.zoomBy(zoomInput * 5.2 * dt)
    }

    // D-pad & A/B button navigation through HUD controls
    const held = (idx: number) => !!controller.buttons[idx]?.pressed
    const xBtn = held(2)
    const yBtn = held(3)
    const lbBtn = held(4)
    const rbBtn = held(5)
    const viewBtn = held(8)
    const startBtn = held(9)

    if (xBtn && !prevX) setPropeller(!state.propellerRunning)
    if (yBtn && !prevY) setControlDemo(!state.controlDemo)
    if (lbBtn && !prevLb) applyPreset(cycleCameraPreset(state.preset, -1).id)
    if (rbBtn && !prevRb) applyPreset(cycleCameraPreset(state.preset, 1).id)
    if (viewBtn && !prevView) setAircraft(cycleAircraftCatalogId(state.aircraftId, 1))
    if (startBtn && !prevStart) setHudVisible(!state.hudVisible)

    prevX = xBtn
    prevY = yBtn
    prevLb = lbBtn
    prevRb = rbBtn
    prevView = viewBtn
    prevStart = startBtn

    // Restrict padNav directional sampling to D-pad only (sticks control 3D orbit/zoom!)
    const dpadOnlyController = {
      ...controller,
      axes: [0, 0, 0, 0],
    }
    const navAction = padNav.sample(dpadOnlyController, now)
    if (navAction === 'right' || navAction === 'down') moveFocus(1)
    else if (navAction === 'left' || navAction === 'up') moveFocus(-1)
    else if (navAction === 'confirm') {
      const focused = document.activeElement as HTMLElement | null
      if (focused && focusables.includes(focused)) focused.click()
      else focusables[0]?.focus()
    } else if (navAction === 'back') {
      applyPreset('front-quarter')
    }
  }

  // Expose deterministic test/inspection hook for automated Playwright screenshots
  window.__HANGAR__ = {
    setAircraft: id => {
      setAircraft(id)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setPreset: (id, immediate = true) => {
      applyPreset(id, immediate)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setOrbit: (orbit, immediate = true) => {
      sceneCtrl.setOrbit(orbit, immediate)
      sceneCtrl.renderFrame(1 / 60)
    },
    setDetailLevel: level => {
      setDetailLevel(level)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setLiveryIndex: index => {
      setLivery(index)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setPropellerRunning: running => {
      setPropeller(running)
      sceneCtrl.renderFrame(1 / 60)
    },
    setControlDemo: enabled => {
      setControlDemo(enabled)
      sceneCtrl.renderFrame(1 / 60)
    },
    setWireframe: enabled => {
      setWireframe(enabled)
      sceneCtrl.renderFrame(1 / 60)
    },
    setHudVisible: visible => {
      setHudVisible(visible)
    },
    renderFrame: dt => {
      sceneCtrl.renderFrame(dt)
      refreshStats()
    },
    getMetrics: () => sceneCtrl.getMetrics(),
  }

  syncUi()
  sceneCtrl.renderFrame(1 / 60)
  refreshStats()

  let rafId = 0
  let yieldTimer = 0
  let lastNow = performance.now()
  let statsAccum = 0
  let frameCount = 0

  function tick(now: number): void {
    const rawDeltaMs = now - lastNow
    const dt = Math.min(Math.max(rawDeltaMs / 1000, 0.001), 0.1)
    lastNow = now
    frameCount += 1
    pollGamepad(dt, now)
    sceneCtrl.renderFrame(dt)
    statsAccum += dt
    if (statsAccum >= 0.35) {
      statsAccum = 0
      refreshStats()
    }
    if (frameCount > 2 && rawDeltaMs > 90) {
      yieldTimer = window.setTimeout(() => {
        yieldTimer = 0
        lastNow = performance.now()
        rafId = requestAnimationFrame(tick)
      }, 32)
    } else {
      rafId = requestAnimationFrame(tick)
    }
  }

  rafId = requestAnimationFrame(tick)

  window.addEventListener('blur', padNav.reset)
  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(rafId)
    if (yieldTimer) window.clearTimeout(yieldTimer)
    unsubMusic()
    unsubPrefs()
    hangarMusic.dispose()
    sceneCtrl.dispose()
  })
}

mountHangar()
