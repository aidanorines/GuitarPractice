// Choosing a loop with the mouse, and drawing it over the tab. Drag across bars to loop them. Click
// outside the loop to clear it. `actions` is shown below the end of the loop.

import type { AlphaTabApi, model } from '@coderline/alphatab'
import { el } from './dom'
import { barsFromDrag, inLoop, type Loop } from './loop'

const barOf = (beat: model.Beat): number => beat.voice.bar.masterBar.index

export interface LoopSelection {
  show(loop: Loop | null): void
}

/** `score` is the element alphaTab renders into and `viewport` the one that scrolls around it. */
export function createLoopSelection(
  api: AlphaTabApi,
  score: HTMLElement,
  viewport: HTMLElement,
  actions: HTMLElement,
  onChange: (loop: Loop | null) => void
): LoopSelection {
  const overlay = el('div', 'loop-overlay')
  actions.classList.add('loop-actions')
  actions.hidden = true
  score.append(overlay, actions)
  // Not a click on the tab underneath, which would clear the loop or start another.
  for (const type of ['mousedown', 'mouseup', 'click']) actions.addEventListener(type, (event) => event.stopPropagation())

  let shown: Loop | null = null
  let drag: { from: model.Beat; to: model.Beat; moved: boolean } | null = null
  let pressedBeat = false

  function draw(loop: Loop | null): void {
    const boxes: HTMLElement[] = []
    for (let bar = loop?.startBar ?? 0; loop !== null && bar <= loop.endBar; bar++) {
      const bounds = api.boundsLookup?.findMasterBarByIndex(bar)?.visualBounds
      if (!bounds) continue // not rendered yet, or folded into a multi-bar rest
      const box = el('div', 'loop-bar')
      box.style.left = `${bounds.x}px`
      box.style.top = `${bounds.y}px`
      box.style.width = `${bounds.w}px`
      box.style.height = `${bounds.h}px`
      boxes.push(box)
    }
    overlay.replaceChildren(...boxes)
    placeActions(boxes.at(-1))
  }

  function placeActions(lastBar: HTMLElement | undefined): void {
    actions.hidden = lastBar === undefined || drag !== null
    if (!lastBar || actions.hidden) return
    const left = Math.min(parseFloat(lastBar.style.left), score.clientWidth - actions.offsetWidth)
    actions.style.left = `${Math.max(0, left)}px`
    actions.style.top = `${parseFloat(lastBar.style.top) + parseFloat(lastBar.style.height) + 4}px`
  }

  // Bars move when the window is resized or another track is shown.
  api.postRenderFinished.on(() => draw(shown))

  api.beatMouseDown.on((beat) => {
    pressedBeat = true
    drag = { from: beat, to: beat, moved: false }
  })
  api.beatMouseMove.on((beat) => {
    if (!drag) return
    drag.to = beat
    drag.moved ||= beat !== drag.from
    if (drag.moved) draw(barsFromDrag(barOf(drag.from), barOf(beat)))
  })
  // Also fires when the button is released outside the tab.
  api.beatMouseUp.on(() => {
    if (!drag) return
    const { from, to, moved } = drag
    drag = null
    if (moved) {
      onChange(barsFromDrag(barOf(from), barOf(to)))
    } else if (shown && !inLoop(shown, barOf(from))) {
      onChange(null)
      // alphaTab has already moved to the click, but kept it inside the old loop.
      if (api.tickCache) api.tickPosition = api.tickCache.getBeatStart(from)
    }
  })

  // A click that did not start on a beat: the margins and the space below the tab. Capturing runs this
  // before alphaTab's own handler reports the beat.
  viewport.addEventListener('mousedown', () => (pressedBeat = false), true)
  viewport.addEventListener('click', () => {
    if (!pressedBeat && shown) onChange(null)
  })

  return {
    show(loop) {
      shown = loop
      draw(loop)
    }
  }
}
