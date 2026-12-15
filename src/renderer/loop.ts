// Loop arithmetic, kept free of alphaTab and the DOM so it can be tested on its own.
// Bars are zero-based indexes into score.masterBars, and both ends of a loop are included.

export interface Loop {
  startBar: number
  endBar: number
}

/** `masterBarStarts[i]` is the tick where bar i starts; `lastBarEndTick` is where the last of them ends. */
export function barRangeToTicks(
  masterBarStarts: number[],
  lastBarEndTick: number,
  loop: Loop
): { startTick: number; endTick: number } {
  return {
    startTick: masterBarStarts[loop.startBar],
    endTick: masterBarStarts[loop.endBar + 1] ?? lastBarEndTick
  }
}

/** A drag can run in either direction. */
export function barsFromDrag(from: number, to: number): Loop {
  return { startBar: Math.min(from, to), endBar: Math.max(from, to) }
}

export function inLoop(loop: Loop, bar: number): boolean {
  return bar >= loop.startBar && bar <= loop.endBar
}
