import { describe, expect, it } from 'vitest'
import { minMaxColumns, pixelsPerSecond } from '../../../src/renderer/waveform'

const list = (values: Float32Array): number[] => [...values]

describe('minMaxColumns', () => {
  it('finds the lowest and highest sample of each column', () => {
    const { min, max } = minMaxColumns([Float32Array.of(0, 0.5, -0.25, 0.25, 1, -1)], 3)
    expect(list(min)).toEqual([0, -0.25, -1])
    expect(list(max)).toEqual([0.5, 0.25, 1])
  })

  it('covers every sample when they do not divide evenly', () => {
    const { max } = minMaxColumns([Float32Array.of(0.25, 0, 0, 0, 0.5)], 2)
    expect(list(max)).toEqual([0.25, 0.5])
  })

  it('takes the widest of all channels', () => {
    const { min, max } = minMaxColumns([Float32Array.of(0, 0), Float32Array.of(-0.5, 0.75)], 1)
    expect([list(min), list(max)]).toEqual([[-0.5], [0.75]])
  })

  it('repeats samples when there are more columns than samples', () => {
    const { max } = minMaxColumns([Float32Array.of(0.25, 0.5)], 4)
    expect(list(max)).toEqual([0.25, 0.25, 0.5, 0.5])
  })
})

describe('pixelsPerSecond', () => {
  it('is fixed, and shrinks only for files too long for a canvas', () => {
    expect(pixelsPerSecond(240)).toBe(40)
    expect(pixelsPerSecond(3600) * 3600).toBeCloseTo(32767)
  })
})
