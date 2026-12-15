import { describe, expect, it } from 'vitest'
import type { FlatSyncPoint } from '../../src/shared/sidecar'
import { applyTaps, guessFromTempo, moveMarker } from '../../src/shared/tap'

// Frozen, so a function that changes its input throws.
function at(...offsets: number[]): FlatSyncPoint[] {
  const points = offsets.map((millisecondOffset, barIndex) =>
    Object.freeze({ barIndex, barPosition: 0, barOccurence: 0, millisecondOffset })
  )
  return Object.freeze(points) as unknown as FlatSyncPoint[]
}
const offsets = (points: FlatSyncPoint[]): number[] => points.map((p) => p.millisecondOffset)

describe('guessFromTempo', () => {
  it('moves the whole guess to the start of the song', () => {
    const guess = guessFromTempo(at(0, 2000, 4000), 2400)
    expect(offsets(guess)).toEqual([2400, 4400, 6400])
    expect(guess[2]).toEqual({ barIndex: 2, barPosition: 0, barOccurence: 0, millisecondOffset: 6400 })
  })

  it('measures from the first point, wherever that is', () => {
    expect(offsets(guessFromTempo(at(500, 2500), 1000))).toEqual([1000, 3000])
  })

  it('has nothing to guess for no bars', () => {
    expect(guessFromTempo([], 1000)).toEqual([])
  })
})

describe('applyTaps', () => {
  it('sets the tapped bars and shifts the later ones with the last tap', () => {
    expect(offsets(applyTaps(at(0, 2000, 4000, 6000), 1, [2100, 4300]))).toEqual([0, 2100, 4300, 6300])
  })

  it('ignores taps beyond the last bar', () => {
    expect(offsets(applyTaps(at(0, 2000), 1, [2100, 4300, 6500]))).toEqual([0, 2100])
  })

  it('keeps a tap at or before the previous bar 1 ms after it', () => {
    expect(offsets(applyTaps(at(0, 2000, 4000, 6000), 1, [0, 1]))).toEqual([0, 1, 2, 2002])
    expect(offsets(applyTaps(at(1000, 2000, 4000), 1, [300]))).toEqual([1000, 1001, 3001])
  })

  it('never puts the first bar before the recording', () => {
    expect(offsets(applyTaps(at(1000, 2000), 0, [-5]))).toEqual([0, 1000])
  })

  it('returns an equal copy for no taps', () => {
    const points = at(0, 2000)
    const result = applyTaps(points, 1, [])
    expect(result).toEqual(points)
    expect(result).not.toBe(points)
  })
})

describe('moveMarker', () => {
  it('moves one marker and leaves the others', () => {
    expect(offsets(moveMarker(at(0, 2000, 4000), 1, 2500))).toEqual([0, 2500, 4000])
  })

  it('keeps a marker between its neighbours', () => {
    expect(offsets(moveMarker(at(0, 2000, 4000), 1, 4100))).toEqual([0, 3999, 4000])
    expect(offsets(moveMarker(at(0, 2000, 4000), 1, -5))).toEqual([0, 1, 4000])
  })

  it('stops the first marker at 0 and lets the last one go on', () => {
    expect(offsets(moveMarker(at(500, 2000), 0, -5))).toEqual([0, 2000])
    expect(offsets(moveMarker(at(500, 2000), 0, 9000))).toEqual([1999, 2000])
    expect(offsets(moveMarker(at(0, 2000), 1, 900000))).toEqual([0, 900000])
  })
})
