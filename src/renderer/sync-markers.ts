// The bar markers over the waveform. Drag one, or focus it and press Left or Right, to move it.

import type { FlatSyncPoint } from '../shared/sidecar'
import { el } from './dom'

const DRAG_THRESHOLD_PX = 3 // a pixel is 25 ms, so a shaky click must not move anything
const NUDGE_MS = 10

const ordinals = new Intl.PluralRules('en', { type: 'ordinal' })
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }

/** "Bar 5", and "Bar 5 (2nd)" for the second time it plays. */
export function barLabel({ barIndex, barOccurence }: FlatSyncPoint): string {
  const bar = `Bar ${barIndex + 1}`
  if (barOccurence === 0) return bar
  const pass = barOccurence + 1
  return `${bar} (${pass}${SUFFIXES[ordinals.select(pass)] ?? 'th'})`
}

export interface MarkerActions {
  select(index: number): void
  /** Called for every step of a drag. `drop` follows when it ends. */
  drag(index: number, ms: number): void
  drop(): void
  nudge(index: number, byMs: number): void
}

export interface Markers {
  /** One marker per point. */
  show(points: FlatSyncPoint[], selected: number): void
}

export function createMarkers(layer: HTMLElement, pixelsPerMs: number, actions: MarkerActions): Markers {
  let shown: FlatSyncPoint[] = []
  let markers: HTMLButtonElement[] = []

  function marker(point: FlatSyncPoint, index: number): HTMLButtonElement {
    const node = el('button', 'marker', barLabel(point))
    node.type = 'button'
    let press: { x: number; ms: number; moved: boolean } | null = null

    node.addEventListener('focus', () => actions.select(index))
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      node.setPointerCapture(event.pointerId)
      press = { x: event.clientX, ms: shown[index].millisecondOffset, moved: false }
    })
    node.addEventListener('pointermove', (event) => {
      if (!press) return
      const distance = event.clientX - press.x
      press.moved ||= Math.abs(distance) >= DRAG_THRESHOLD_PX
      if (press.moved) actions.drag(index, press.ms + distance / pixelsPerMs)
    })
    // Comes after the button is released, and also if the drag is cut short.
    node.addEventListener('lostpointercapture', () => {
      if (press?.moved) actions.drop()
      press = null
    })
    node.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault() // it would scroll the waveform
      actions.nudge(index, event.key === 'ArrowLeft' ? -NUDGE_MS : NUDGE_MS)
    })
    return node
  }

  return {
    show(points, selected) {
      shown = points
      if (markers.length !== points.length) {
        markers = points.map(marker)
        layer.replaceChildren(...markers)
      }
      points.forEach(({ millisecondOffset }, i) => {
        const next = points[i + 1]
        markers[i].style.left = `${millisecondOffset * pixelsPerMs}px`
        markers[i].style.width = next ? `${(next.millisecondOffset - millisecondOffset) * pixelsPerMs}px` : ''
        markers[i].setAttribute('aria-pressed', String(i === selected))
      })
    }
  }
}
