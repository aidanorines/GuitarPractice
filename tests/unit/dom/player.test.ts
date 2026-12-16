import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { applyFirstSyncPoints } from '../../../src/renderer/player'
import { defaultSidecar, type Sidecar } from '../../../src/shared/sidecar'

const point = (barIndex: number, millisecondOffset: number) => ({ barIndex, barPosition: 0, barOccurence: 0, millisecondOffset })
const STORED = [point(0, 500), point(1, 2700)]
const EMBEDDED = [point(0, 100), point(1, 2300)]

describe('applyFirstSyncPoints', () => {
  function start(sidecar: Partial<Sidecar>, audioFound: boolean, embedded = EMBEDDED): { synced: boolean; times: number[] } {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex('\\tempo 120 . 3.3.4*4 | 3.3.4*4')
    score.applyFlatSyncPoints(embedded)
    const synced = applyFirstSyncPoints(score, { ...defaultSidecar(), ...sidecar }, audioFound)
    return { synced, times: score.exportFlatSyncPoints().map((p) => p.millisecondOffset) }
  }

  it("prefers the stored points, then the file's own, then the tab's tempo", () => {
    expect(start({ audioFile: 'a.mp3', syncPoints: STORED }, true)).toEqual({ synced: true, times: [500, 2700] })
    expect(start({ syncPoints: STORED }, false)).toEqual({ synced: true, times: [500, 2700] })
    expect(start({}, false)).toEqual({ synced: true, times: [100, 2300] })
    expect(start({}, true, [])).toEqual({ synced: false, times: [0] })
  })

  it("does not put the file's own points on a separately paired recording", () => {
    expect(start({ audioFile: 'a.mp3' }, true)).toEqual({ synced: false, times: [0] })
  })

  it('does not put the points of a missing paired file on other audio', () => {
    const sidecar = { audioFile: 'gone.mp3', syncPoints: STORED }
    expect(start(sidecar, false)).toEqual({ synced: true, times: [100, 2300] })
    expect(start(sidecar, false, [])).toEqual({ synced: false, times: [0] })
  })
})
