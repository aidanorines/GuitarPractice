// The slider over the transport that shows where the song is. Times are song time, in milliseconds.

import { el } from './dom'

export interface SeekBar {
  element: HTMLElement
  setReady(ready: boolean): void
  /** The part of the song the slider covers. */
  setRange(startMs: number, endMs: number): void
  setLoop(loop: { startMs: number; endMs: number } | null): void
  /** Does nothing while the user drags. */
  setPosition(ms: number): void
  isDragging(): boolean
}

const THUMB = 16 // as in styles.css

export interface SeekBarActions {
  /** A time in words, for screen readers. */
  describe(ms: number): string
  /** The user drags over this time, but may still go elsewhere. */
  preview(ms: number): void
  seek(ms: number): void
}

export function createSeekBar({ describe, preview, seek }: SeekBarActions): SeekBar {
  const slider = el('input', 'seek-slider')
  slider.type = 'range'
  slider.step = '100'
  slider.disabled = true
  slider.setAttribute('aria-label', 'Position in the song')
  const shade = el('div', 'seek-loop')
  shade.hidden = true
  const track = el('div', 'seek-track')
  track.append(shade, slider)
  const element = el('div', 'seek')
  element.append(track)

  let range = { startMs: 0, endMs: 0 }
  let loop: { startMs: number; endMs: number } | null = null
  let dragging = false

  slider.addEventListener('input', () => {
    dragging = true
    slider.setAttribute('aria-valuetext', describe(slider.valueAsNumber))
    preview(slider.valueAsNumber)
  })
  slider.addEventListener('change', () => {
    dragging = false
    seek(slider.valueAsNumber)
  })
  // There is no 'change' after a drag that ends where it began.
  slider.addEventListener('pointerup', () => (dragging = false))
  slider.addEventListener('pointercancel', () => (dragging = false))

  function drawLoop(): void {
    const length = range.endMs - range.startMs
    shade.hidden = loop === null || length <= 0
    if (loop === null || length <= 0) return
    const at = (ms: number): number => Math.min(1, Math.max(0, (ms - range.startMs) / length))
    // The middle of the thumb never reaches the ends of the slider.
    const place = (share: number): string => `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${share})`
    shade.style.left = place(at(loop.startMs))
    shade.style.right = place(1 - at(loop.endMs))
  }

  return {
    element,
    setReady(ready) {
      slider.disabled = !ready
    },
    setRange(startMs, endMs) {
      range = { startMs, endMs }
      slider.min = String(startMs)
      slider.max = String(endMs)
      drawLoop()
    },
    setLoop(value) {
      loop = value
      drawLoop()
    },
    setPosition(ms) {
      if (dragging) return
      slider.value = String(ms)
      slider.setAttribute('aria-valuetext', describe(ms))
    },
    isDragging: () => dragging
  }
}
