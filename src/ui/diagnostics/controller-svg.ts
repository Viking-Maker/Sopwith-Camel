import type { Controller } from '../../diagnostics/snapshot.ts'
import { clampAxis, clampUnit, formatAxisValue, formatPercent } from './format.ts'

export type ConnectedController = Extract<Controller, { status: 'connected' }>

export interface ControllerSvgView {
  readonly element: SVGSVGElement
  update(controller: ConnectedController): void
}

export interface TimingDialSvgView {
  readonly element: SVGSVGElement
  update(fps: number | null, measured: boolean, tone: string): void
}

const SVG_NS = 'http://www.w3.org/2000/svg'

const NEUTRAL_BUTTON = { pressed: false, touched: false, value: 0 } as const

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value))
  }
  if (text !== undefined) node.textContent = text
  return node
}

function roundCoord(value: number): number {
  return Math.round(value * 20) / 20
}

function setSvgText(node: Element, next: string, prev: string): string {
  if (next === prev) return prev
  const first = node.firstChild
  if (first && first.nodeType === 3 && !first.nextSibling) {
    first.nodeValue = next
  } else {
    node.textContent = next
  }
  return next
}

interface StickRefs {
  readonly cx: number
  readonly cy: number
  readonly group: SVGGElement
  readonly vector: SVGLineElement
  readonly knob: SVGGElement
  readonly titleText: SVGTextElement
  readonly coordText: SVGTextElement
  lastDx: number
  lastDy: number
  lastPressed: boolean
  lastTitle: string
  lastCoords: string
}

function createStick(
  parent: SVGElement,
  cx: number,
  cy: number,
  boxX: number,
  boxY: number,
  align: 'start' | 'end',
  anchorX: number,
  anchorY: number,
): StickRefs {
  const r = 28
  const group = el('g', { class: 'pad-stick' })
  const vector = el('line', { x1: cx, y1: cy, x2: cx, y2: cy, class: 'pad-vector' })
  const knob = el('g', { class: 'pad-stick-knob' })
  knob.append(
    el('circle', { cx, cy, r: 8.5, class: 'pad-stick-cap' }),
    el('circle', { cx, cy, r: 3, class: 'pad-stick-pin' }),
  )
  group.append(
    el('circle', { cx, cy, r, class: 'pad-well' }),
    el('line', { x1: cx - r + 4, y1: cy, x2: cx + r - 4, y2: cy, class: 'pad-reticle' }),
    el('line', { x1: cx, y1: cy - r + 4, x2: cx, y2: cy + r - 4, class: 'pad-reticle' }),
    el('circle', { cx, cy, r: 7, class: 'pad-deadzone' }),
    vector,
    knob,
  )
  parent.append(group)

  const lineStartX = align === 'start' ? boxX + 82 : boxX - 82
  const lineY = boxY + 12
  const titleText = el('text', {
    x: boxX,
    y: boxY + 7,
    class: 'pad-label-sm',
    'text-anchor': align,
  })
  const coordText = el('text', {
    x: boxX,
    y: boxY + 23,
    class: 'pad-coord',
    'text-anchor': align,
  })
  parent.append(
    el('line', { x1: lineStartX, y1: lineY, x2: anchorX, y2: anchorY, class: 'pad-callout-line' }),
    el('circle', { cx: anchorX, cy: anchorY, r: 2.5, class: 'pad-callout-dot' }),
    titleText,
    coordText,
  )

  return {
    cx,
    cy,
    group,
    vector,
    knob,
    titleText,
    coordText,
    lastDx: Number.NaN,
    lastDy: Number.NaN,
    lastPressed: false,
    lastTitle: '',
    lastCoords: '',
  }
}

function updateStick(
  refs: StickRefs,
  axisX: number,
  axisY: number,
  pressed: boolean,
  title: string,
): void {
  const maxTravel = 19 // r (28) - 9
  const dx = roundCoord(clampAxis(axisX) * maxTravel)
  const dy = roundCoord(clampAxis(axisY) * maxTravel)

  if (dx !== refs.lastDx || dy !== refs.lastDy) {
    refs.lastDx = dx
    refs.lastDy = dy
    refs.vector.setAttribute('x2', String(refs.cx + dx))
    refs.vector.setAttribute('y2', String(refs.cy + dy))
    if (dx === 0 && dy === 0) {
      refs.knob.removeAttribute('transform')
    } else {
      refs.knob.setAttribute('transform', `translate(${dx} ${dy})`)
    }
  }

  if (pressed !== refs.lastPressed) {
    refs.lastPressed = pressed
    refs.group.classList.toggle('is-pressed', pressed)
  }

  refs.lastTitle = setSvgText(refs.titleText, title, refs.lastTitle)

  const coords = `${formatAxisValue(axisX)}, ${formatAxisValue(axisY)}`
  refs.lastCoords = setSvgText(refs.coordText, coords, refs.lastCoords)
}

interface TriggerRefs {
  readonly width: number
  readonly group: SVGGElement
  readonly fillRect: SVGRectElement
  readonly labelText: SVGTextElement
  lastFillW: number
  lastState: 0 | 1 | 2
  lastText: string
}

function createTriggerBar(parent: SVGElement, x: number, y: number, width: number): TriggerRefs {
  const height = 14
  const group = el('g', { class: 'pad-trigger' })
  const fillRect = el('rect', { x, y, width: 0, height, rx: 4, class: 'pad-trigger-fill' })
  const labelText = el('text', {
    x: x + width / 2,
    y: y - 5,
    class: 'pad-label-sm',
    'text-anchor': 'middle',
  })
  group.append(
    el('rect', { x, y, width, height, rx: 4, class: 'pad-trigger-track' }),
    fillRect,
    labelText,
  )
  parent.append(group)

  return {
    width,
    group,
    fillRect,
    labelText,
    lastFillW: 0,
    lastState: 0,
    lastText: '',
  }
}

function updateTriggerBar(
  refs: TriggerRefs,
  value: number,
  pressed: boolean,
  label: string,
): void {
  const safe = clampUnit(value)
  const fillW = Math.round(safe * refs.width)
  if (fillW !== refs.lastFillW) {
    refs.lastFillW = fillW
    refs.fillRect.setAttribute('width', String(fillW))
  }

  const state: 0 | 1 | 2 = pressed ? 2 : safe > 0 ? 1 : 0
  if (state !== refs.lastState) {
    refs.lastState = state
    refs.group.classList.toggle('is-pressed', state === 2)
    refs.group.classList.toggle('is-partial', state === 1)
  }

  const text = `${label} ${formatPercent(safe)}`
  refs.lastText = setSvgText(refs.labelText, text, refs.lastText)
}

interface ButtonRefs {
  readonly group: SVGGElement
  readonly textNode: SVGTextElement
  lastPressed: boolean
  lastTouched: boolean
  lastLabel: string
}

function createCircleButton(
  parent: SVGElement,
  cx: number,
  cy: number,
  r: number,
  extraClass = '',
): ButtonRefs {
  const group = el('g', { class: extraClass ? `pad-btn ${extraClass}` : 'pad-btn' })
  const textNode = el('text', {
    x: cx,
    y: cy + 4.5,
    class: 'pad-btn-text',
    'text-anchor': 'middle',
  })
  group.append(el('circle', { cx, cy, r, class: 'pad-btn-ring' }), textNode)
  parent.append(group)
  return {
    group,
    textNode,
    lastPressed: false,
    lastTouched: false,
    lastLabel: '',
  }
}

function createPillButton(
  parent: SVGElement,
  x: number,
  y: number,
  w: number,
  h: number,
): ButtonRefs {
  const group = el('g', { class: 'pad-bumper' })
  const textNode = el('text', {
    x: x + w / 2,
    y: y + h / 2 + 4.5,
    class: 'pad-btn-text',
    'text-anchor': 'middle',
  })
  group.append(el('rect', { x, y, width: w, height: h, rx: 7, class: 'pad-bumper-bg' }), textNode)
  parent.append(group)
  return {
    group,
    textNode,
    lastPressed: false,
    lastTouched: false,
    lastLabel: '',
  }
}

function updateButton(refs: ButtonRefs, label: string, pressed: boolean, touched: boolean): void {
  const partial = !pressed && touched
  if (pressed !== refs.lastPressed) {
    refs.lastPressed = pressed
    refs.group.classList.toggle('is-pressed', pressed)
  }
  if (partial !== refs.lastTouched) {
    refs.lastTouched = partial
    refs.group.classList.toggle('is-partial', partial)
  }
  refs.lastLabel = setSvgText(refs.textNode, label, refs.lastLabel)
}

interface DpadArmRefs {
  readonly rect: SVGRectElement
  readonly titleEl: SVGTitleElement
  lastActive: boolean
  lastTitle: string
}

interface DpadRefs {
  readonly arms: readonly [DpadArmRefs, DpadArmRefs, DpadArmRefs, DpadArmRefs]
  readonly labelText: SVGTextElement
  lastLabel: string
}

function createDpad(parent: SVGElement, cx: number, cy: number): DpadRefs {
  const arm = 15
  const thick = 15
  const g = el('g', { class: 'pad-dpad' })
  g.append(el('circle', { cx, cy, r: 28, class: 'pad-well' }))

  const defs = [
    { x: cx - thick / 2, y: cy - thick / 2 - arm, w: thick, h: arm + 4 },
    { x: cx - thick / 2, y: cy + thick / 2 - 4, w: thick, h: arm + 4 },
    { x: cx - thick / 2 - arm, y: cy - thick / 2, w: arm + 4, h: thick },
    { x: cx + thick / 2 - 4, y: cy - thick / 2, w: arm + 4, h: thick },
  ] as const

  const arms = defs.map((d) => {
    const rect = el('rect', {
      x: d.x,
      y: d.y,
      width: d.w,
      height: d.h,
      rx: 3,
      class: 'pad-dpad-arm',
    })
    const titleEl = el('title', {})
    rect.append(titleEl)
    g.append(rect)
    return { rect, titleEl, lastActive: false, lastTitle: '' }
  }) as unknown as readonly [DpadArmRefs, DpadArmRefs, DpadArmRefs, DpadArmRefs]

  g.append(el('circle', { cx, cy, r: 5.5, class: 'pad-dpad-hub' }))
  const labelText = el('text', {
    x: cx,
    y: cy + 44,
    class: 'pad-label-sm',
    'text-anchor': 'middle',
  })
  g.append(labelText)
  parent.append(g)

  return { arms, labelText, lastLabel: '' }
}

function updateDpad(
  refs: DpadRefs,
  up: boolean,
  down: boolean,
  left: boolean,
  right: boolean,
  isStandard: boolean,
): void {
  const states: readonly boolean[] = [up, down, left, right]
  const titles: readonly string[] = isStandard
    ? ['D-Up', 'D-Down', 'D-Left', 'D-Right']
    : ['B12', 'B13', 'B14', 'B15']

  for (let i = 0; i < 4; i++) {
    const arm = refs.arms[i]!
    const active = states[i]!
    const title = titles[i]!
    if (active !== arm.lastActive) {
      arm.lastActive = active
      arm.rect.classList.toggle('is-pressed', active)
    }
    arm.lastTitle = setSvgText(arm.titleEl, title, arm.lastTitle)
  }

  const label = isStandard ? 'D-PAD' : 'B12–B15'
  refs.lastLabel = setSvgText(refs.labelText, label, refs.lastLabel)
}

export function createControllerSvgView(initialController: ConnectedController): ControllerSvgView {
  // Wide technical-schematic viewBox guarantees stick callouts never collide with the D-pad or grips.
  const svg = el('svg', {
    viewBox: '-22 0 584 248',
    class: 'controller-svg',
    role: 'img',
  })

  // Triggers (top bar)
  const lt = createTriggerBar(svg, 98, 22, 114)
  const rt = createTriggerBar(svg, 328, 22, 114)

  // Bumpers
  const lb = createPillButton(svg, 110, 44, 92, 22)
  const rb = createPillButton(svg, 338, 44, 92, 22)

  // Controller silhouette chassis centered at x=270 (static geometry built once)
  svg.append(
    el('path', {
      d: 'M162 66 C122 66 98 90 88 134 L74 200 C70 220 84 232 102 230 C124 226 140 204 156 186 C166 175 178 171 198 171 H342 C362 171 374 175 384 186 C400 204 416 226 438 230 C456 232 470 220 466 200 L452 134 C442 90 418 66 378 66 Z',
      class: 'pad-chassis',
    }),
    el('path', {
      d: 'M168 74 C132 74 108 94 98 136 L86 194 C83 210 92 218 104 216 C120 213 136 194 152 176 C164 164 178 161 198 161 H342 C362 161 376 164 388 176 C404 194 420 213 436 216 C448 218 457 210 454 194 L442 136 C432 94 408 74 372 74 Z',
      class: 'pad-inner-bevel',
    }),
  )

  // Center guide buttons
  const guide = createCircleButton(svg, 270, 94, 14.5, 'pad-btn-guide')
  const viewBtn = createCircleButton(svg, 234, 120, 11, 'pad-btn-aux')
  const menuBtn = createCircleButton(svg, 306, 120, 11, 'pad-btn-aux')

  // Left stick + outer callout
  const leftStick = createStick(svg, 170, 120, -12, 92, 'start', 142, 120)

  // D-Pad (lower-left)
  const dpad = createDpad(svg, 220, 182)

  // Right stick + outer callout
  const rightStick = createStick(svg, 320, 182, 552, 170, 'end', 348, 182)

  // Face buttons diamond (upper-right)
  const btnY = createCircleButton(svg, 378, 94, 13.5, 'pad-btn-y')
  const btnX = createCircleButton(svg, 350, 120, 13.5, 'pad-btn-x')
  const btnB = createCircleButton(svg, 406, 120, 13.5, 'pad-btn-b')
  const btnA = createCircleButton(svg, 378, 146, 13.5, 'pad-btn-a')

  let lastIsStandard: boolean | null = null

  function update(controller: ConnectedController): void {
    const isStandard = controller.mapping === 'standard'
    const buttons = controller.buttons
    const axes = controller.axes
    const btn = (index: number) => buttons[index] ?? NEUTRAL_BUTTON
    const axis = (index: number) => axes[index] ?? 0

    if (isStandard !== lastIsStandard) {
      lastIsStandard = isStandard
      svg.setAttribute(
        'aria-label',
        isStandard
          ? 'Xbox controller input diagram showing sticks, triggers, bumpers, D-pad and face buttons'
          : 'Non-standard controller input diagram using raw axis and button indices',
      )
    }

    const b6 = btn(6)
    const b7 = btn(7)
    updateTriggerBar(lt, b6.value, b6.pressed, isStandard ? 'LT' : 'B6')
    updateTriggerBar(rt, b7.value, b7.pressed, isStandard ? 'RT' : 'B7')

    const b4 = btn(4)
    const b5 = btn(5)
    updateButton(lb, isStandard ? 'LB' : 'B4', b4.pressed, b4.touched)
    updateButton(rb, isStandard ? 'RB' : 'B5', b5.pressed, b5.touched)

    const b16 = btn(16)
    const b8 = btn(8)
    const b9 = btn(9)
    updateButton(guide, isStandard ? '★' : '16', b16.pressed, b16.touched)
    updateButton(viewBtn, isStandard ? 'VW' : '8', b8.pressed, b8.touched)
    updateButton(menuBtn, isStandard ? 'MN' : '9', b9.pressed, b9.touched)

    updateStick(leftStick, axis(0), axis(1), btn(10).pressed, isStandard ? 'LEFT STICK' : 'A0 / A1')
    updateStick(rightStick, axis(2), axis(3), btn(11).pressed, isStandard ? 'RIGHT STICK' : 'A2 / A3')

    updateDpad(dpad, btn(12).pressed, btn(13).pressed, btn(14).pressed, btn(15).pressed, isStandard)

    const b3 = btn(3)
    const b2 = btn(2)
    const b1 = btn(1)
    const b0 = btn(0)
    updateButton(btnY, isStandard ? 'Y' : '3', b3.pressed, b3.touched)
    updateButton(btnX, isStandard ? 'X' : '2', b2.pressed, b2.touched)
    updateButton(btnB, isStandard ? 'B' : '1', b1.pressed, b1.touched)
    updateButton(btnA, isStandard ? 'A' : '0', b0.pressed, b0.touched)
  }

  update(initialController)
  return { element: svg, update }
}

export function createControllerSvg(controller: ConnectedController): SVGSVGElement {
  return createControllerSvgView(controller).element
}

export function createTimingDialSvgView(
  initialFps: number | null,
  initialMeasured: boolean,
  initialTone: string,
): TimingDialSvgView {
  const cx = 110
  const cy = 104
  const r = 82
  const needleLen = r - 36

  const svg = el('svg', {
    viewBox: '0 0 220 116',
    class: `timing-dial tone-${initialTone}`,
    role: 'img',
  })

  // Static semi-circle track, ticks and scale labels built once.
  svg.append(
    el('path', {
      d: `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`,
      class: 'dial-track',
    }),
  )

  for (let val = 0; val <= 120; val += 15) {
    const ratio = val / 120
    const angle = Math.PI * (1 - ratio)
    const major = val % 30 === 0
    const rOuter = r - 2
    const rInner = major ? r - 14 : r - 9
    svg.append(
      el('line', {
        x1: cx + Math.cos(angle) * rInner,
        y1: cy - Math.sin(angle) * rInner,
        x2: cx + Math.cos(angle) * rOuter,
        y2: cy - Math.sin(angle) * rOuter,
        class: major ? 'dial-tick-major' : 'dial-tick-minor',
      }),
    )
    if (major) {
      const rl = r - 26
      svg.append(
        el('text', {
          x: cx + Math.cos(angle) * rl,
          y: cy - Math.sin(angle) * rl + 4,
          class: 'dial-scale-label',
          'text-anchor': 'middle',
        }, String(val)),
      )
    }
  }

  const fillPath = el('path', { class: 'dial-fill' })
  // Base needle points left (0 FPS); rotated clockwise up to 180deg (120 FPS).
  const needleLine = el('line', {
    x1: cx,
    y1: cy,
    x2: cx - needleLen,
    y2: cy,
    class: 'dial-needle',
  })
  const hubCircle = el('circle', { cx, cy, r: 7, class: 'dial-hub' })
  svg.append(fillPath, needleLine, hubCircle)

  let lastFps: number | null | undefined = undefined
  let lastMeasured: boolean | undefined = undefined
  let lastTone = ''
  let lastClamped = -1

  function update(fps: number | null, measured: boolean, tone: string): void {
    if (fps === lastFps && measured === lastMeasured && tone === lastTone) return

    if (tone !== lastTone) {
      lastTone = tone
      svg.setAttribute('class', `timing-dial tone-${tone}`)
    }

    const active = measured && fps !== null
    if (fps !== lastFps || measured !== lastMeasured) {
      lastFps = fps
      lastMeasured = measured
      svg.setAttribute(
        'aria-label',
        active ? `Measured frame rate: ${fps} frames per second` : 'Frame rate unmeasured',
      )
    }

    if (active) {
      const clamped = Math.max(0, Math.min(120, fps))
      hubCircle.setAttribute('r', '7')
      hubCircle.classList.remove('is-muted')
      needleLine.removeAttribute('display')
      if (clamped !== lastClamped) {
        lastClamped = clamped
        const ratio = clamped / 120
        const deg = Math.round(ratio * 1800) / 10
        needleLine.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`)
        if (clamped > 0) {
          const angle = Math.PI * (1 - ratio)
          fillPath.removeAttribute('display')
          fillPath.setAttribute(
            'd',
            `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + Math.cos(angle) * r} ${cy - Math.sin(angle) * r}`,
          )
        } else {
          fillPath.setAttribute('display', 'none')
        }
      }
    } else {
      lastClamped = -1
      fillPath.setAttribute('display', 'none')
      needleLine.setAttribute('display', 'none')
      hubCircle.setAttribute('r', '6')
      hubCircle.classList.add('is-muted')
    }
  }

  update(initialFps, initialMeasured, initialTone)
  return { element: svg, update }
}

export function createTimingDialSvg(fps: number | null, measured: boolean, tone: string): SVGSVGElement {
  return createTimingDialSvgView(fps, measured, tone).element
}
