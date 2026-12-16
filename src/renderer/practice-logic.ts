// Small pure helpers for the song screen, kept free of alphaTab and the DOM so they can be tested.

import { clampSpeed, SPEED_STEP } from '../shared/sidecar'

/** Moves the speed by whole 5% steps and keeps it in range. */
export function stepSpeed(speed: number, steps: number): number {
  return clampSpeed(speed + steps * SPEED_STEP)
}

export interface Click {
  atSeconds: number
  accent: boolean
}

/** One bar of count-in: a click per written beat, so a bar of 6/8 gives six eighth notes. `tempo` is in quarter notes. */
export function countInClicks(
  beats: number,
  beatUnit: number,
  tempo: number,
  speed: number
): { clicks: Click[]; seconds: number } {
  const secondsPerBeat = (60 / (tempo * speed)) * (4 / beatUnit)
  const clicks = Array.from({ length: beats }, (_, i) => ({ atSeconds: i * secondsPerBeat, accent: i === 0 }))
  return { clicks, seconds: beats * secondsPerBeat }
}

/** True if a shortcut key belongs to the focused control instead of the song screen. */
export function ignoresShortcut(focused: { tagName: string; isContentEditable: boolean } | null, key: string): boolean {
  if (focused === null) return false
  if (focused.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName)) return true
  return focused.tagName === 'BUTTON' && key === ' ' // Space presses a focused button
}

export interface DebouncedSaver<T> {
  schedule(value: T): void
  /**
   * Saves a pending value now. Resolves once every save has finished. A failed one goes to onError and stays
   * pending, so the next flush tries it again unless there is a newer value.
   */
  flush(): Promise<void>
}

export function debouncedSaver<T>(
  save: (value: T) => Promise<void>,
  delayMs: number,
  onError: (error: unknown) => void
): DebouncedSaver<T> {
  let pending: { value: T } | null = null
  let latest: { value: T } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> = Promise.resolve()

  function flush(): Promise<void> {
    clearTimeout(timer)
    if (pending !== null) {
      const saving = pending
      pending = null
      // Chained, so an older save can never land after a newer one.
      running = running
        .then(() => save(saving.value))
        .catch((error: unknown) => {
          if (saving === latest) pending = saving
          onError(error)
        })
    }
    return running
  }

  return {
    schedule(value) {
      pending = latest = { value }
      clearTimeout(timer)
      timer = setTimeout(() => void flush(), delayMs)
    },
    flush
  }
}

/** Minutes and seconds, like 3:07. */
export function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(Math.round(ms) / 1000)) // whole ms first: 5999.999 is 6 s
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Like formatTime, with tenths of a second: 0:02.4. */
export function formatTenths(ms: number): string {
  const tenths = Math.round(ms / 100)
  return `${formatTime(Math.floor(tenths / 10) * 1000)}.${tenths % 10}`
}
