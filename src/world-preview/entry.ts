import { createDevicePreferences } from '../settings/preferences'
import { createControllerSession } from '../ui/controller-session'
import { createPadNavigation } from '../diagnostics/gamepad-nav.ts'
import {
  type WorldQualityPreset,
  type WorldSectorPreset,
  type WorldTimeOfDay,
} from '../world/index.ts'
import {
  createWorldPreviewScene,
  type WorldPreviewSceneController,
} from './world-preview-scene.ts'
import {
  createInitialWorldPreviewState,
  cycleWorldViewPreset,
  SECTOR_PRESET_ORDER,
  TIME_OF_DAY_ORDER,
  WIND_PRESETS,
  WORLD_VIEW_PRESETS,
  type WorldViewPresetId,
} from './world-preview-state.ts'

interface WorldPreviewDebugHandle {
  setPreset(id: WorldViewPresetId, immediate?: boolean): void
  setQuality(quality: WorldQualityPreset): void
  setSectorPreset(sectorPreset: WorldSectorPreset): void
  setTimeOfDay(timeOfDay: WorldTimeOfDay): void
  setWindPreset(index: number): void
  setWireframe(enabled: boolean): void
  setZoneGuidesVisible(visible: boolean): void
  setHudVisible(visible: boolean): void
  renderFrame(dtSeconds?: number): void
  getMetrics(): ReturnType<WorldPreviewSceneController['getMetrics']>
}

declare global {
  interface Window {
    __WORLD_PREVIEW__?: WorldPreviewDebugHandle
  }
}

function formatMemoryMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatTimeOfDayLabel(mood: WorldTimeOfDay): string {
  if (mood === 'midday') return 'Sky: Midday'
  if (mood === 'dusk') return 'Sky: Dusk'
  return 'Sky: Morning'
}

function formatSectorLabel(sector: WorldSectorPreset): string {
  if (sector === '4km') return 'Sector: 4 km'
  if (sector === '20km') return 'Sector: 20 km (Exp)'
  return 'Sector: 8 km'
}

function parseInitialSector(): WorldSectorPreset {
  const raw = new URLSearchParams(window.location.search).get('sector')
  if (raw === '4km' || raw === '8km' || raw === '20km') return raw
  return '8km'
}

function renderFallback(root: HTMLElement, message: string): void {
  root.innerHTML = ''
  const wrap = document.createElement('div')
  wrap.className = 'world-fallback'
  wrap.innerHTML = `
    <section class="world-fallback-card" role="alert">
      <h2>Countryside Preview Unavailable</h2>
      <p>${message}</p>
      <a class="world-link world-link-home" href="/">Return Home</a>
    </section>
  `
  root.appendChild(wrap)
}

function mountWorldPreview(): void {
  const root = document.getElementById('world-root')
  if (!root) throw new Error('Missing #world-root container')

  const viewport = document.createElement('div')
  viewport.className = 'world-viewport'
  root.appendChild(viewport)

  const initialSector = parseInitialSector()
  let sceneCtrl: WorldPreviewSceneController
  try {
    sceneCtrl = createWorldPreviewScene(viewport, initialSector)
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'WebGL context could not be created.'
    renderFallback(root, `Unable to start the 3D countryside preview: ${reason}`)
    return
  }

  const state = createInitialWorldPreviewState(initialSector)
  const preferences = createDevicePreferences()

  const hud = document.createElement('div')
  hud.className = 'world-hud'
  root.appendChild(hud)

  const topbar = document.createElement('header')
  topbar.className = 'world-topbar'
  hud.appendChild(topbar)

  const initialSpec = sceneCtrl.getSpec()
  const titleWrap = document.createElement('div')
  titleWrap.className = 'world-topbar-left'
  titleWrap.innerHTML = `
    <div class="world-title-card">
      <p class="world-kicker">Western Front Sector Preview</p>
      <h1>${initialSpec.airfield.name}</h1>
      <p class="world-subtitle" data-field="world-subtitle">${initialSpec.name} · ${initialSpec.sizeMeters / 1000} km × ${initialSpec.sizeMeters / 1000} km · ${initialSpec.airfield.runwayLength} m grass strip</p>
    </div>
  `
  const subtitleEl = titleWrap.querySelector<HTMLElement>('[data-field="world-subtitle"]')!
  topbar.appendChild(titleWrap)

  const topRight = document.createElement('div')
  topRight.className = 'world-top-right'
  topbar.appendChild(topRight)

  const statsEl = document.createElement('div')
  statsEl.className = 'world-stats'
  statsEl.setAttribute('role', 'status')
  statsEl.setAttribute('aria-live', 'polite')
  statsEl.innerHTML = `
    <div class="stat-item"><span class="stat-label">Quality</span><span class="stat-value" data-stat="quality">HIGH</span></div>
    <div class="stat-item"><span class="stat-label">Triangles</span><span class="stat-value" data-stat="tris">—</span></div>
    <div class="stat-item"><span class="stat-label">Draw Calls</span><span class="stat-value" data-stat="calls">—</span></div>
    <div class="stat-item"><span class="stat-label">Instances</span><span class="stat-value" data-stat="instances">—</span></div>
    <div class="stat-item"><span class="stat-label">Est. Memory</span><span class="stat-value" data-stat="mem">—</span></div>
  `
  topRight.appendChild(statsEl)

  const hudToggleBtn = document.createElement('button')
  hudToggleBtn.type = 'button'
  hudToggleBtn.className = 'world-btn world-hud-toggle'
  hudToggleBtn.textContent = 'Hide HUD'
  topRight.appendChild(hudToggleBtn)

  const dock = document.createElement('section')
  dock.className = 'world-dock'
  dock.setAttribute('aria-label', 'Countryside and airfield controls')
  hud.appendChild(dock)

  // Row 1: Camera viewpoints across airfield and countryside landmarks
  const viewsRow = document.createElement('div')
  viewsRow.className = 'world-row'
  viewsRow.innerHTML = '<span class="row-label">Views</span>'
  const presetButtons = new Map<WorldViewPresetId, HTMLButtonElement>()
  for (const preset of WORLD_VIEW_PRESETS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'world-btn'
    btn.dataset.preset = preset.id
    btn.textContent = preset.label
    btn.addEventListener('click', () => applyPreset(preset.id))
    viewsRow.appendChild(btn)
    presetButtons.set(preset.id, btn)
  }
  dock.appendChild(viewsRow)

  // Row 2: Quality presets, atmosphere, wind, zone overlay, wireframe & home
  const controlsRow = document.createElement('div')
  controlsRow.className = 'world-row'
  controlsRow.innerHTML = '<span class="row-label">Scene</span>'

  const qHighBtn = document.createElement('button')
  qHighBtn.type = 'button'
  qHighBtn.className = 'world-btn'
  qHighBtn.textContent = 'High'
  qHighBtn.addEventListener('click', () => setQuality('high'))
  controlsRow.appendChild(qHighBtn)

  const qMedBtn = document.createElement('button')
  qMedBtn.type = 'button'
  qMedBtn.className = 'world-btn'
  qMedBtn.textContent = 'Medium'
  qMedBtn.addEventListener('click', () => setQuality('medium'))
  controlsRow.appendChild(qMedBtn)

  const qLowBtn = document.createElement('button')
  qLowBtn.type = 'button'
  qLowBtn.className = 'world-btn'
  qLowBtn.textContent = 'Low'
  qLowBtn.addEventListener('click', () => setQuality('low'))
  controlsRow.appendChild(qLowBtn)

  const sectorBtn = document.createElement('button')
  sectorBtn.type = 'button'
  sectorBtn.className = 'world-btn world-btn-fixed'
  sectorBtn.textContent = formatSectorLabel(state.sectorPreset)
  sectorBtn.addEventListener('click', () => {
    const nextIdx = (SECTOR_PRESET_ORDER.indexOf(state.sectorPreset) + 1) % SECTOR_PRESET_ORDER.length
    setSectorPreset(SECTOR_PRESET_ORDER[nextIdx]!)
  })
  controlsRow.appendChild(sectorBtn)

  const skyBtn = document.createElement('button')
  skyBtn.type = 'button'
  skyBtn.className = 'world-btn world-btn-fixed'
  skyBtn.textContent = 'Sky: Morning'
  skyBtn.addEventListener('click', () => {
    const nextIdx = (TIME_OF_DAY_ORDER.indexOf(state.timeOfDay) + 1) % TIME_OF_DAY_ORDER.length
    setTimeOfDay(TIME_OF_DAY_ORDER[nextIdx]!)
  })
  controlsRow.appendChild(skyBtn)

  const windBtn = document.createElement('button')
  windBtn.type = 'button'
  windBtn.className = 'world-btn world-btn-fixed'
  windBtn.textContent = WIND_PRESETS[0]!.label
  windBtn.addEventListener('click', () => setWindPreset(state.windPresetIndex + 1))
  controlsRow.appendChild(windBtn)

  const zonesBtn = document.createElement('button')
  zonesBtn.type = 'button'
  zonesBtn.className = 'world-btn'
  zonesBtn.textContent = 'Zone Guides'
  zonesBtn.addEventListener('click', () => setZoneGuides(!state.showZoneGuides))
  controlsRow.appendChild(zonesBtn)

  const wireBtn = document.createElement('button')
  wireBtn.type = 'button'
  wireBtn.className = 'world-btn'
  wireBtn.textContent = 'Wireframe'
  wireBtn.addEventListener('click', () => setWireframe(!state.wireframe))
  controlsRow.appendChild(wireBtn)

  const resetBtn = document.createElement('button')
  resetBtn.type = 'button'
  resetBtn.className = 'world-btn'
  resetBtn.textContent = 'Reset Camera'
  resetBtn.addEventListener('click', () => applyPreset('airfield-overview'))
  controlsRow.appendChild(resetBtn)

  const homeLink = document.createElement('a')
  homeLink.className = 'world-link world-link-home'
  homeLink.href = '/'
  homeLink.textContent = 'Return Home'
  controlsRow.appendChild(homeLink)

  dock.appendChild(controlsRow)

  const hints = document.createElement('div')
  hints.className = 'world-hints'
  hints.innerHTML = `
    <span>Mouse/Touch: Drag orbit · Scroll/Pinch zoom · WASD pan</span>
    <span>Xbox Pad: Left Stick orbit · Right Stick pan · LT/RT zoom · LB/RB views · D-Pad + A controls · X sky · Y zones · B reset</span>
  `
  dock.appendChild(hints)

  const statQualityEl = statsEl.querySelector<HTMLElement>('[data-stat="quality"]')!
  const statTrisEl = statsEl.querySelector<HTMLElement>('[data-stat="tris"]')!
  const statCallsEl = statsEl.querySelector<HTMLElement>('[data-stat="calls"]')!
  const statInstEl = statsEl.querySelector<HTMLElement>('[data-stat="instances"]')!
  const statMemEl = statsEl.querySelector<HTMLElement>('[data-stat="mem"]')!

  const focusables: HTMLElement[] = [
    ...Array.from(presetButtons.values()),
    qHighBtn,
    qMedBtn,
    qLowBtn,
    sectorBtn,
    skyBtn,
    windBtn,
    zonesBtn,
    wireBtn,
    resetBtn,
    homeLink,
    hudToggleBtn,
  ]

  function syncUi(): void {
    for (const [id, btn] of presetButtons) {
      btn.setAttribute('aria-pressed', String(state.preset === id))
    }
    qHighBtn.setAttribute('aria-pressed', String(state.quality === 'high'))
    qMedBtn.setAttribute('aria-pressed', String(state.quality === 'medium'))
    qLowBtn.setAttribute('aria-pressed', String(state.quality === 'low'))
    sectorBtn.textContent = formatSectorLabel(state.sectorPreset)
    const spec = sceneCtrl.getSpec()
    subtitleEl.textContent = `${spec.name} · ${spec.sizeMeters / 1000} km × ${spec.sizeMeters / 1000} km · ${spec.airfield.runwayLength} m grass strip`
    skyBtn.textContent = formatTimeOfDayLabel(state.timeOfDay)
    const windPreset = WIND_PRESETS[state.windPresetIndex] ?? WIND_PRESETS[0]!
    windBtn.textContent = windPreset.label
    zonesBtn.setAttribute('aria-pressed', String(state.showZoneGuides))
    wireBtn.setAttribute('aria-pressed', String(state.wireframe))
    hud.classList.toggle('is-hidden', !state.hudVisible)
    hudToggleBtn.textContent = state.hudVisible ? 'Hide HUD' : 'Show HUD'
  }

  function refreshStats(): void {
    const m = sceneCtrl.getMetrics()
    statQualityEl.textContent = m.world.quality.toUpperCase()
    statTrisEl.textContent = m.world.triangles.toLocaleString()
    statCallsEl.textContent = `${m.world.estimatedDrawCalls} (${m.sceneDrawCalls} total)`
    statInstEl.textContent = m.world.instancedObjectCount.toLocaleString()
    statMemEl.textContent = formatMemoryMb(m.world.estimatedTotalBytes)
  }

  function applyPreset(id: WorldViewPresetId, immediate = false): void {
    state.preset = id
    sceneCtrl.setPreset(id, immediate)
    syncUi()
  }

  function setQuality(q: WorldQualityPreset): void {
    preferences.update({ graphicsQuality: q })
  }

  function setSectorPreset(nextSector: WorldSectorPreset): void {
    if (state.sectorPreset === nextSector) return
    state.sectorPreset = nextSector
    sceneCtrl.setSectorPreset(nextSector)
    syncUi()
    refreshStats()
  }

  function applyQuality() {
    const selected = preferences.get().graphicsQuality
    const q = selected === 'auto' ? 'high' : selected
    if (state.quality === q) return
    state.quality = q
    sceneCtrl.setQuality(q)
    syncUi()
    refreshStats()
  }

  function setTimeOfDay(mood: WorldTimeOfDay): void {
    state.timeOfDay = mood
    sceneCtrl.setTimeOfDay(mood)
    syncUi()
  }

  function setWindPreset(index: number): void {
    const count = WIND_PRESETS.length
    state.windPresetIndex = ((index % count) + count) % count
    const preset = WIND_PRESETS[state.windPresetIndex]!
    sceneCtrl.setWind(preset.speedMps, preset.directionRad)
    syncUi()
  }

  function setZoneGuides(visible: boolean): void {
    state.showZoneGuides = visible
    sceneCtrl.setZoneGuidesVisible(visible)
    syncUi()
    refreshStats()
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
      sceneCtrl.orbitBy(-dx * 0.006, dy * 0.005)
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values())
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y)
      if (lastPinchDist > 0) {
        sceneCtrl.zoomBy((lastPinchDist - dist) * 0.9)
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
      sceneCtrl.zoomBy(e.deltaY * 0.35)
    },
    { passive: false },
  )

  viewport.addEventListener('dblclick', () => applyPreset('airfield-overview'))

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const key = e.key.toLowerCase()
    if (key === 'w') sceneCtrl.panBy(28, 0)
    else if (key === 's') sceneCtrl.panBy(-28, 0)
    else if (key === 'a') sceneCtrl.panBy(0, -28)
    else if (key === 'd') sceneCtrl.panBy(0, 28)
    else if (key === 'arrowleft') sceneCtrl.orbitBy(-0.14, 0)
    else if (key === 'arrowright') sceneCtrl.orbitBy(0.14, 0)
    else if (key === 'arrowup') sceneCtrl.orbitBy(0, 0.08)
    else if (key === 'arrowdown') sceneCtrl.orbitBy(0, -0.08)
    else if (key === '+' || key === '=') sceneCtrl.zoomBy(-36)
    else if (key === '-') sceneCtrl.zoomBy(36)
    else if (key === 'g') setZoneGuides(!state.showZoneGuides)
    else if (key === 'f') setWireframe(!state.wireframe)
    else if (key === 't') {
      const nextIdx = (TIME_OF_DAY_ORDER.indexOf(state.timeOfDay) + 1) % TIME_OF_DAY_ORDER.length
      setTimeOfDay(TIME_OF_DAY_ORDER[nextIdx]!)
    } else if (key === 'r') applyPreset('airfield-overview')
    else if (key === 'h') setHudVisible(!state.hudVisible)
    else if (key >= '1' && key <= String(WORLD_VIEW_PRESETS.length)) {
      const preset = WORLD_VIEW_PRESETS[Number(key) - 1]
      if (preset) applyPreset(preset.id)
    }
  })

  applyQuality()
  preferences.subscribe(applyQuality)

  // Xbox controller support
  const padSession = createControllerSession()
  const padNav = createPadNavigation()
  let prevX = false
  let prevY = false
  let prevLb = false
  let prevRb = false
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

    const lx = controller.axes[0] ?? 0
    const ly = controller.axes[1] ?? 0
    const rx = controller.axes[2] ?? 0
    const ry = controller.axes[3] ?? 0
    const lt = controller.buttons[6]?.value ?? 0
    const rt = controller.buttons[7]?.value ?? 0

    if (Math.abs(lx) > 0.16 || Math.abs(ly) > 0.16) {
      sceneCtrl.orbitBy(lx * 1.6 * dt, -ly * 1.0 * dt)
    }
    if (Math.abs(rx) > 0.16 || Math.abs(ry) > 0.16) {
      sceneCtrl.panBy(-ry * 180 * dt, rx * 180 * dt)
    }
    if (Math.abs(lt - rt) > 0.08) {
      sceneCtrl.zoomBy((lt - rt) * 240 * dt)
    }

    const held = (idx: number) => !!controller.buttons[idx]?.pressed
    const xBtn = held(2)
    const yBtn = held(3)
    const lbBtn = held(4)
    const rbBtn = held(5)
    const startBtn = held(9)

    if (xBtn && !prevX) {
      const nextIdx = (TIME_OF_DAY_ORDER.indexOf(state.timeOfDay) + 1) % TIME_OF_DAY_ORDER.length
      setTimeOfDay(TIME_OF_DAY_ORDER[nextIdx]!)
    }
    if (yBtn && !prevY) setZoneGuides(!state.showZoneGuides)
    if (lbBtn && !prevLb) applyPreset(cycleWorldViewPreset(state.preset, -1).id)
    if (rbBtn && !prevRb) applyPreset(cycleWorldViewPreset(state.preset, 1).id)
    if (startBtn && !prevStart) setHudVisible(!state.hudVisible)

    prevX = xBtn
    prevY = yBtn
    prevLb = lbBtn
    prevRb = rbBtn
    prevStart = startBtn

    const dpadOnly = { ...controller, axes: [0, 0, 0, 0] }
    const action = padNav.sample(dpadOnly, now)
    if (action === 'right' || action === 'down') moveFocus(1)
    else if (action === 'left' || action === 'up') moveFocus(-1)
    else if (action === 'confirm') {
      const focused = document.activeElement as HTMLElement | null
      if (focused && focusables.includes(focused)) focused.click()
      else focusables[0]?.focus()
    } else if (action === 'back') {
      applyPreset('airfield-overview')
    }
  }

  window.__WORLD_PREVIEW__ = {
    setPreset: (id, immediate = true) => {
      applyPreset(id, immediate)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setQuality: q => {
      setQuality(q)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setSectorPreset: sector => {
      setSectorPreset(sector)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
    },
    setTimeOfDay: mood => {
      setTimeOfDay(mood)
      sceneCtrl.renderFrame(1 / 60)
    },
    setWindPreset: idx => {
      setWindPreset(idx)
      sceneCtrl.renderFrame(1 / 60)
    },
    setWireframe: enabled => {
      setWireframe(enabled)
      sceneCtrl.renderFrame(1 / 60)
    },
    setZoneGuidesVisible: visible => {
      setZoneGuides(visible)
      sceneCtrl.renderFrame(1 / 60)
      refreshStats()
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
    if (statsAccum >= 0.4) {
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
    sceneCtrl.dispose()
  })
}

mountWorldPreview()
