import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { barTimes, onePerBar, wholeMs } from '../../src/renderer/bar-times'
import type { FlatSyncPoint } from '../../src/shared/sidecar'

const load = (tex: string): alphaTab.model.Score => alphaTab.importer.ScoreLoader.loadAlphaTex(tex)

/** [bar, occurrence, ms] */
const rows = (points: FlatSyncPoint[]): number[][] => points.map((p) => [p.barIndex, p.barOccurence, p.millisecondOffset])
const point = (barIndex: number, barOccurence: number, millisecondOffset: number, barPosition = 0): FlatSyncPoint => ({
  barIndex,
  barOccurence,
  barPosition,
  millisecondOffset
})

// Bars 1-2 play twice. Bar 2 drops to 60 bpm halfway, bar 3 goes back to 120.
const REPEAT_AND_TEMPO = `
\\tempo 120
.
\\ts 4 4
\\ro 3.3.4*4 | \\rc 2 3.3.4 3.3.4 3.3.4 {tempo 60} 3.3.4 | \\tempo 120 3.3.4*4 | 3.3.4*4
`

describe('barTimes', () => {
  it('lists every bar in playing order, with repeats and tempo changes', () => {
    const points = barTimes(load(REPEAT_AND_TEMPO))
    expect(rows(points)).toEqual([
      [0, 0, 0],
      [1, 0, 2000],
      [0, 1, 5000], // bar 2 took 1 s at 120 and 2 s at 60
      [1, 1, 7000], // bar 1 carries the opening tempo, so the second pass is back at 120
      [2, 0, 10000],
      [3, 0, 12000]
    ])
    expect(points.every((p) => p.barPosition === 0)).toBe(true)
  })

  it("agrees with alphaTab's own clock", () => {
    const score = load(REPEAT_AND_TEMPO)
    const points = barTimes(score)
    score.applyFlatSyncPoints(points)
    const clock = alphaTab.midi.MidiFileGenerator.generateSyncPoints(score).slice(0, -1)
    expect(clock.map((p) => [p.masterBarIndex, p.masterBarOccurence, p.synthTime])).toEqual(rows(points))
  })
})

describe('onePerBar', () => {
  const bars = (score: alphaTab.model.Score, ...points: FlatSyncPoint[]): number[] => {
    score.applyFlatSyncPoints(points)
    return onePerBar(score, barTimes(score)).map((p) => p.millisecondOffset)
  }
  const fourBars = (): alphaTab.model.Score => load('\\tempo 120 . 3.3.4*4 | 3.3.4*4 | 3.3.4*4 | 3.3.4*4')

  it('keeps points that are one per bar already', () => {
    expect(bars(fourBars(), point(0, 0, 900), point(1, 0, 3100), point(2, 0, 5000), point(3, 0, 7300))).toEqual([900, 3100, 5000, 7300])
  })

  it('fills in the bars between sparse and mid-bar points', () => {
    // Bar 1 at 1 s, and the middle of bar 3 (5 s in the tab) at 11 s: twice as slow as the tab.
    expect(bars(fourBars(), point(0, 0, 1000), point(2, 0, 11000, 0.5))).toEqual([1000, 5000, 9000, 13000])
  })

  it('puts the points of repeated bars in playing order', () => {
    const score = load('\\tempo 120 . \\ro 3.3.4*4 | \\rc 2 3.3.4*4')
    const points = [point(0, 0, 0), point(0, 1, 4200), point(1, 0, 2100), point(1, 1, 6300)]
    score.applyFlatSyncPoints(points)
    expect(rows(onePerBar(score, barTimes(score)))).toEqual([
      [0, 0, 0],
      [1, 0, 2100],
      [0, 1, 4200],
      [1, 1, 6300]
    ])
  })

  it('never runs backwards or before the recording', () => {
    // Going on backwards from bars 3 and 4 would put bar 1 at -3 s.
    expect(bars(fourBars(), point(2, 0, 1000), point(3, 0, 3000))).toEqual([0, 1, 1000, 3000])
    const twiceOnBar1 = bars(fourBars(), point(0, 0, 0), point(0, 0, 500), point(1, 0, 400))
    expect(twiceOnBar1.every((ms, i) => ms > (twiceOnBar1[i - 1] ?? -1))).toBe(true)
  })

  it('finds nothing without points', () => {
    expect(bars(fourBars())).toEqual([])
  })
})

describe('wholeMs', () => {
  it('rounds and keeps times rising', () => {
    expect(rows(wholeMs([point(0, 0, -3), point(1, 0, 0.2), point(2, 0, 2666.67)]))).toEqual([
      [0, 0, 0],
      [1, 0, 1],
      [2, 0, 2667]
    ])
  })
})
