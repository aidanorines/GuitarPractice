import { describe, expect, it } from 'vitest'
import { barRangeToTicks, barsFromDrag, inLoop } from '../../src/renderer/loop'

describe('barRangeToTicks', () => {
  const starts = [0, 3840, 7680, 11520]
  const lastBarEnd = 15360

  it('covers bars 1-2 up to the start of the next bar', () => {
    expect(barRangeToTicks(starts, lastBarEnd, { startBar: 1, endBar: 2 })).toEqual({ startTick: 3840, endTick: 11520 })
  })

  it('ends at the last bar end when the loop includes the last bar', () => {
    expect(barRangeToTicks(starts, lastBarEnd, { startBar: 3, endBar: 3 })).toEqual({ startTick: 11520, endTick: 15360 })
  })
})

describe('barsFromDrag', () => {
  it('keeps a left-to-right drag and flips a right-to-left one', () => {
    expect(barsFromDrag(2, 5)).toEqual({ startBar: 2, endBar: 5 })
    expect(barsFromDrag(5, 2)).toEqual({ startBar: 2, endBar: 5 })
    expect(barsFromDrag(3, 3)).toEqual({ startBar: 3, endBar: 3 })
  })
})

describe('inLoop', () => {
  it('includes both end bars and nothing outside', () => {
    const loop = { startBar: 2, endBar: 4 }
    expect([1, 2, 3, 4, 5].map((bar) => inLoop(loop, bar))).toEqual([false, true, true, true, false])
  })
})
