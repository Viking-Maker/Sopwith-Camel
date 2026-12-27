import type { Controller } from '../../diagnostics/snapshot.ts'
import { clampAxis, clampUnit, formatAxisValue, formatPercent } from './format.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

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

function drawStick(
  parent: SVGElement,
  cx: number,
  cy: number,
  axisX: number,
  axisY: number,
  pressed: boolean,
): void {
  const r = 28
  const dx = clampAxis(axisX) * (r - 9)
  const dy = clampAxis(axisY) * (r - 9)

  const g = el('g', { class: `pad-stick${pressed ? ' is-pressed' : ''}` })
  g.append(
    el('circle', { cx, cy, r, class: 'pad-well' }),
    el('line', { x1: cx - r + 4, y1: cy, x2: cx + r - 4, y2: cy, class: 'pad-reticle' }),
    el('line', { x1: cx, y1: cy - r + 4, x2: cx, y2: cy + r - 4, class: 'pad-reticle' }),
    el('circle', { cx, cy, r: 7, class: 'pad-deadzone' }),
    el('line', { x1: cx, y1: cy, x2: cx + dx, y2: cy + dy, class: 'pad-vector' }),
    el('circle', { cx: cx + dx, cy: cy + dy, r: 8.5, class: 'pad-stick-cap' }),
    el('circle', { cx: cx + dx, cy: cy + dy, r: 3, class: 'pad-stick-pin' }),
  )
  parent.append(g)
}

function drawCallout(
  parent: SVGElement,
  boxX: number,
  boxY: number,
  align: 'start' | 'end',
  title: string,
  coords: string,
  anchorX: number,
  anchorY: number,
): void {
  const textX = align === 'start' ? boxX : boxX
  const lineStartX = align === 'start' ? boxX + 82 : boxX - 82
  const lineY = boxY + 12

  parent.append(
    el('line', { x1: lineStartX, y1: lineY, x2: anchorX, y2: anchorY, class: 'pad-callout-line' }),
    el('circle', { cx: anchorX, cy: anchorY, r: 2.5, class: 'pad-callout-dot' }),
    el('text', {
      x: textX,
      y: boxY + 7,
      class: 'pad-label-sm',
      'text-anchor': align,
    }, title),
    el('text', {
      x: textX,
      y: boxY + 23,
      class: 'pad-coord',
      'text-anchor': align,
    }, coords),
  )
}

function drawTriggerBar(
  parent: SVGElement,
  x: number,
  y: number,
  width: number,
  value: number,
  pressed: boolean,
  label: string,
): void {
  const safe = clampUnit(value)
  const height = 14
  const fillW = Math.round(safe * width)
  const g = el('g', { class: `pad-trigger${pressed ? ' is-pressed' : safe > 0 ? ' is-partial' : ''}` })

  g.append(
    el('rect', { x, y, width, height, rx: 4, class: 'pad-trigger-track' }),
    el('rect', { x, y, width: fillW, height, rx: 4, class: 'pad-trigger-fill' }),
    el('text', {
      x: x + width / 2,
      y: y - 5,
      class: 'pad-label-sm',
      'text-anchor': 'middle',
    }, `${label} ${formatPercent(safe)}`),
  )
  parent.append(g)
}

function drawButton(
  parent: SVGElement,
  cx: number,
  cy: number,
  r: number,
  label: string,
  active: boolean,
  touched: boolean,
  extraClass = '',
): void {
  const stateClass = active ? ' is-pressed' : touched ? ' is-partial' : ''
  const g = el('g', { class: `pad-btn ${extraClass}${stateClass}`.trim() })
  g.append(
    el('circle', { cx, cy, r, class: 'pad-btn-ring' }),
    el('text', {
      x: cx,
      y: cy + 4.5,
      class: 'pad-btn-text',
      'text-anchor': 'middle',
    }, label),
  )
  parent.append(g)
}

function drawPillButton(
  parent: SVGElement,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  active: boolean,
  touched: boolean,
): void {
  const g = el('g', {
    class: `pad-bumper${active ? ' is-pressed' : touched ? ' is-partial' : ''}`,
  })
  g.append(
    el('rect', { x, y, width: w, height: h, rx: 7, class: 'pad-bumper-bg' }),
    el('text', {
      x: x + w / 2,
      y: y + h / 2 + 4.5,
      class: 'pad-btn-text',
      'text-anchor': 'middle',
    }, label),
  )
  parent.append(g)
}

function drawDpad(
  parent: SVGElement,
  cx: number,
  cy: number,
  up: boolean,
  down: boolean,
  left: boolean,
  right: boolean,
  isStandard: boolean,
): void {
  const arm = 15
  const thick = 15
  const g = el('g', { class: 'pad-dpad' })
  g.append(el('circle', { cx, cy, r: 28, class: 'pad-well' }))

  const dirs: { x: number; y: number; w: number; h: number; active: boolean; title: string }[] = [
    { x: cx - thick / 2, y: cy - thick / 2 - arm, w: thick, h: arm + 4, active: up, title: isStandard ? 'D-Up' : 'B12' },
    { x: cx - thick / 2, y: cy + thick / 2 - 4, w: thick, h: arm + 4, active: down, title: isStandard ? 'D-Down' : 'B13' },
    { x: cx - thick / 2 - arm, y: cy - thick / 2, w: arm + 4, h: thick, active: left, title: isStandard ? 'D-Left' : 'B14' },
    { x: cx + thick / 2 - 4, y: cy - thick / 2, w: arm + 4, h: thick, active: right, title: isStandard ? 'D-Right' : 'B15' },
  ]
  for (const d of dirs) {
    const rect = el('rect', {
      x: d.x,
      y: d.y,
      width: d.w,
      height: d.h,
      rx: 3,
      class: `pad-dpad-arm${d.active ? ' is-pressed' : ''}`,
    })
    rect.append(el('title', {}, d.title))
    g.append(rect)
  }
  g.append(el('circle', { cx, cy, r: 5.5, class: 'pad-dpad-hub' }))
  g.append(
    el('text', {
      x: cx,
      y: cy + 44,
      class: 'pad-label-sm',
      'text-anchor': 'middle',
    }, isStandard ? 'D-PAD' : 'B12–B15'),
  )
  parent.append(g)
}

export function createControllerSvg(controller: Extract<Controller, { status: 'connected' }>): SVGSVGElement {
  const isStandard = controller.mapping === 'standard'
  const btn = (index: number) => controller.buttons[index] ?? { pressed: false, touched: false, value: 0 }
  const axis = (index: number) => controller.axes[index] ?? 0

  // Wide technical-schematic viewBox guarantees stick callouts never collide with the D-pad or grips.
  const svg = el('svg', {
    viewBox: '-22 0 584 248',
    class: 'controller-svg',
    role: 'img',
    'aria-label': isStandard
      ? 'Xbox controller input diagram showing sticks, triggers, bumpers, D-pad and face buttons'
      : 'Non-standard controller input diagram using raw axis and button indices',
  })

  // Triggers (top bar)
  drawTriggerBar(svg, 98, 22, 114, btn(6).value, btn(6).pressed, isStandard ? 'LT' : 'B6')
  drawTriggerBar(svg, 328, 22, 114, btn(7).value, btn(7).pressed, isStandard ? 'RT' : 'B7')

  // Bumpers
  drawPillButton(svg, 110, 44, 92, 22, isStandard ? 'LB' : 'B4', btn(4).pressed, btn(4).touched)
  drawPillButton(svg, 338, 44, 92, 22, isStandard ? 'RB' : 'B5', btn(5).pressed, btn(5).touched)

  // Controller silhouette chassis centered at x=270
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
  drawButton(svg, 270, 94, 14.5, isStandard ? '★' : '16', btn(16).pressed, btn(16).touched, 'pad-btn-guide')
  drawButton(svg, 234, 120, 11, isStandard ? 'VW' : '8', btn(8).pressed, btn(8).touched, 'pad-btn-aux')
  drawButton(svg, 306, 120, 11, isStandard ? 'MN' : '9', btn(9).pressed, btn(9).touched, 'pad-btn-aux')

  // Left stick + clean outer callout
  drawStick(svg, 170, 120, axis(0), axis(1), btn(10).pressed)
  drawCallout(
    svg,
    -12,
    92,
    'start',
    isStandard ? 'LEFT STICK' : 'A0 / A1',
    `${formatAxisValue(axis(0))}, ${formatAxisValue(axis(1))}`,
    142,
    120,
  )

  // D-Pad (lower-left)
  drawDpad(
    svg,
    220,
    182,
    btn(12).pressed,
    btn(13).pressed,
    btn(14).pressed,
    btn(15).pressed,
    isStandard,
  )

  // Right stick + clean outer callout
  drawStick(svg, 320, 182, axis(2), axis(3), btn(11).pressed)
  drawCallout(
    svg,
    552,
    170,
    'end',
    isStandard ? 'RIGHT STICK' : 'A2 / A3',
    `${formatAxisValue(axis(2))}, ${formatAxisValue(axis(3))}`,
    348,
    182,
  )

  // Face buttons diamond (upper-right)
  drawButton(svg, 378, 94, 13.5, isStandard ? 'Y' : '3', btn(3).pressed, btn(3).touched, 'pad-btn-y')
  drawButton(svg, 350, 120, 13.5, isStandard ? 'X' : '2', btn(2).pressed, btn(2).touched, 'pad-btn-x')
  drawButton(svg, 406, 120, 13.5, isStandard ? 'B' : '1', btn(1).pressed, btn(1).touched, 'pad-btn-b')
  drawButton(svg, 378, 146, 13.5, isStandard ? 'A' : '0', btn(0).pressed, btn(0).touched, 'pad-btn-a')

  return svg
}

export function createTimingDialSvg(fps: number | null, measured: boolean, tone: string): SVGSVGElement {
  const svg = el('svg', {
    viewBox: '0 0 220 116',
    class: `timing-dial tone-${tone}`,
    role: 'img',
    'aria-label': measured && fps !== null ? `Measured frame rate: ${fps} frames per second` : 'Frame rate unmeasured',
  })

  // Semi-circle 0..120 FPS; needle ends cleanly before labels so numbers stay crisp.
  const cx = 110
  const cy = 104
  const r = 82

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

  if (measured && fps !== null) {
    const clamped = Math.max(0, Math.min(120, fps))
    const ratio = clamped / 120
    const angle = Math.PI * (1 - ratio)
    const ex = cx + Math.cos(angle) * (r - 36)
    const ey = cy - Math.sin(angle) * (r - 36)
    svg.append(
      el('path', {
        d: `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + Math.cos(angle) * r} ${cy - Math.sin(angle) * r}`,
        class: 'dial-fill',
      }),
      el('line', { x1: cx, y1: cy, x2: ex, y2: ey, class: 'dial-needle' }),
      el('circle', { cx, cy, r: 7, class: 'dial-hub' }),
    )
  } else {
    svg.append(el('circle', { cx, cy, r: 6, class: 'dial-hub is-muted' }))
  }

  return svg
}
