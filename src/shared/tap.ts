// Moving sync points by tempo, by tapping and by hand. Points are in playing order, and their times always
// rise. Every function returns a new list.

import type { FlatSyncPoint } from './sidecar'

const MIN_GAP_MS = 1

/** `generated` holds the tab's own times. The result starts at `startOffsetMs` and keeps its spacing. */
export function guessFromTempo(generated: FlatSyncPoint[], startOffsetMs: number): FlatSyncPoint[] {
  return generated.map((point) => shifted(point, startOffsetMs - generated[0].millisecondOffset))
}

/** Gives the points from `fromIndex` on the tapped times. Points after the last tap move along with it. */
export function applyTaps(points: FlatSyncPoint[], fromIndex: number, tapTimesMs: number[]): FlatSyncPoint[] {
  let previous = fromIndex > 0 ? points[fromIndex - 1].millisecondOffset : -MIN_GAP_MS
  let shift = 0
  return points.map((point, index) => {
    const tap = index < fromIndex ? undefined : tapTimesMs[index - fromIndex]
    if (tap !== undefined) {
      previous = Math.max(tap, previous + MIN_GAP_MS)
      shift = previous - point.millisecondOffset
    }
    return shifted(point, shift)
  })
}

/** Moves one point, stopping 1 ms short of its neighbours. The first one stops at 0. */
export function moveMarker(points: FlatSyncPoint[], index: number, ms: number): FlatSyncPoint[] {
  const lowest = index > 0 ? points[index - 1].millisecondOffset + MIN_GAP_MS : 0
  const highest = index + 1 < points.length ? points[index + 1].millisecondOffset - MIN_GAP_MS : Infinity
  const millisecondOffset = Math.max(lowest, Math.min(highest, ms))
  return points.map((point, i) => (i === index ? { ...point, millisecondOffset } : { ...point }))
}

function shifted(point: FlatSyncPoint, ms: number): FlatSyncPoint {
  return { ...point, millisecondOffset: point.millisecondOffset + ms }
}
