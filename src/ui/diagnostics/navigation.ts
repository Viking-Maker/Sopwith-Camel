export type NavAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'report' | 'safeFrame'

export interface DiagnosticsNavigationOptions {
  readonly root: HTMLElement
  readonly onBack?: () => void
  readonly onToggleReport?: () => void
  readonly onToggleSafeFrame?: () => void
}

export interface DiagnosticsNavigation {
  dispatch(action: NavAction): boolean
  ensureFocus(): void
  destroy(): void
}

const FOCUSABLE_SELECTOR = '[data-nav-item]:not([disabled]):not([hidden])'

function isVisible(element: HTMLElement): boolean {
  return element.offsetParent !== null || element.getClientRects().length > 0
}

export function getNavigableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (node) => !node.closest('[hidden]') && isVisible(node),
  )
}

export function mapKeyToNavAction(key: string): NavAction | null {
  switch (key) {
    case 'ArrowUp': return 'up'
    case 'ArrowDown': return 'down'
    case 'ArrowLeft': return 'left'
    case 'ArrowRight': return 'right'
    case 'Enter':
    case ' ': return 'confirm'
    case 'Escape':
    case 'Backspace': return 'back'
    case 'r':
    case 'R': return 'report'
    case 'f':
    case 'F': return 'safeFrame'
    default: return null
  }
}

export function pickSpatialTarget(
  current: DOMRect,
  candidates: readonly { element: HTMLElement; rect: DOMRect }[],
  direction: 'up' | 'down' | 'left' | 'right',
): HTMLElement | null {
  const cx = current.left + current.width / 2
  const cy = current.top + current.height / 2

  let best: HTMLElement | null = null
  let bestScore = Number.POSITIVE_INFINITY

  for (const item of candidates) {
    const tx = item.rect.left + item.rect.width / 2
    const ty = item.rect.top + item.rect.height / 2
    const dx = tx - cx
    const dy = ty - cy

    let primary: number
    let secondary: number
    if (direction === 'left') {
      if (dx >= -4) continue
      primary = Math.abs(dx)
      secondary = Math.abs(dy)
    } else if (direction === 'right') {
      if (dx <= 4) continue
      primary = Math.abs(dx)
      secondary = Math.abs(dy)
    } else if (direction === 'up') {
      if (dy >= -4) continue
      primary = Math.abs(dy)
      secondary = Math.abs(dx)
    } else {
      if (dy <= 4) continue
      primary = Math.abs(dy)
      secondary = Math.abs(dx)
    }

    // Strongly prefer items aligned along the navigation axis for predictable TV D-pad jumps.
    const score = primary + secondary * 2.2
    if (score < bestScore) {
      bestScore = score
      best = item.element
    }
  }

  return best
}

// Consumes keyboard events or typed actions fed by C03's controller adapter; never polls hardware.
export function createDiagnosticsNavigation(options: DiagnosticsNavigationOptions): DiagnosticsNavigation {
  const { root, onBack, onToggleReport, onToggleSafeFrame } = options
  const heldKeys = new Set<string>()

  function focusElement(target: HTMLElement): void {
    target.focus({ preventScroll: true })
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }

  function ensureFocus(): void {
    const items = getNavigableElements(root)
    if (items.length === 0) return
    const active = document.activeElement
    if (active instanceof HTMLElement && root.contains(active) && items.includes(active)) {
      return
    }
    const preferred =
      items.find((el) => el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true') ??
      items[0]
    if (preferred) focusElement(preferred)
  }

  function moveFocus(direction: 'up' | 'down' | 'left' | 'right'): boolean {
    const items = getNavigableElements(root)
    if (items.length === 0) return false
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!active || !items.includes(active)) {
      const first = items[0]
      if (first) focusElement(first)
      return true
    }

    const currentRect = active.getBoundingClientRect()
    const others = items
      .filter((el) => el !== active)
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    const spatial = pickSpatialTarget(currentRect, others, direction)
    if (spatial) {
      focusElement(spatial)
      return true
    }

    // Fallback wrap for left/right so users never get stranded at the edge of the fixture bar.
    if (direction === 'left' || direction === 'right') {
      const index = items.indexOf(active)
      const nextIndex = (index + (direction === 'right' ? 1 : -1) + items.length) % items.length
      const next = items[nextIndex]
      if (next) {
        focusElement(next)
        return true
      }
    }
    return false
  }

  function dispatch(action: NavAction): boolean {
    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      return moveFocus(action)
    }
    if (action === 'confirm') {
      const active = document.activeElement
      if (active instanceof HTMLElement && root.contains(active) && active.matches(FOCUSABLE_SELECTOR)) {
        active.click()
        return true
      }
      return false
    }
    if (action === 'back') {
      if (onBack) {
        onBack()
        return true
      }
      return false
    }
    if (action === 'report') {
      if (onToggleReport) {
        onToggleReport()
        return true
      }
      return false
    }
    if (action === 'safeFrame') {
      if (onToggleSafeFrame) {
        onToggleSafeFrame()
        return true
      }
      return false
    }
    return false
  }

  function onKeyDown(event: KeyboardEvent): void {
    const target = event.target
    if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return
    }
    const action = mapKeyToNavAction(event.key)
    if (!action) return
    // Prevent held repeat from repeatedly toggling report/confirm buttons.
    if ((action === 'confirm' || action === 'report' || action === 'safeFrame') && event.repeat) {
      event.preventDefault()
      return
    }
    if (action === 'confirm' && target instanceof HTMLElement && target.tagName === 'BUTTON') {
      // Let native button Enter/Space activation proceed once without double-clicking.
      heldKeys.add(event.key)
      return
    }
    if (dispatch(action)) {
      heldKeys.add(event.key)
      event.preventDefault()
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    heldKeys.delete(event.key)
  }

  function clearHeld(): void {
    heldKeys.clear()
  }

  root.addEventListener('keydown', onKeyDown)
  root.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', clearHeld)
  document.addEventListener('visibilitychange', clearHeld)

  return {
    dispatch,
    ensureFocus,
    destroy() {
      root.removeEventListener('keydown', onKeyDown)
      root.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', clearHeld)
      document.removeEventListener('visibilitychange', clearHeld)
      heldKeys.clear()
    },
  }
}
