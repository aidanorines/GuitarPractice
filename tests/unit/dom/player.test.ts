import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it, vi } from 'vitest'
import { afterRecordingEnd, applyFirstSyncPoints } from '../../../src/renderer/player'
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

describe('afterRecordingEnd', () => {
  /** A 10 s recording that just ended. One tick is one millisecond, and a position past the end stays at the end. */
  function end(loopStart: number | null): { seconds: number; played: number; stopped: number } {
    const audio = { duration: 10, currentTime: 10, play: vi.fn(async () => {}) }
    const api = {
      isLooping: loopStart !== null,
      player: { playbackRange: { startTick: loopStart ?? 0, endTick: 20_000 } },
      set tickPosition(tick: number) {
        audio.currentTime = Math.min(tick / 1000, audio.duration)
      },
      stop: vi.fn()
    }
    afterRecordingEnd(api as unknown as alphaTab.AlphaTabApi, audio as unknown as HTMLAudioElement)
    return { seconds: audio.currentTime, played: audio.play.mock.calls.length, stopped: api.stop.mock.calls.length }
  }

  it('stops without a loop', () => {
    expect(end(null)).toMatchObject({ played: 0, stopped: 1 })
  })

  it('plays on from the start of the loop', () => {
    expect(end(4000)).toEqual({ seconds: 4, played: 1, stopped: 0 })
  })

  it('stops if the loop starts where the recording has ended, or it would never stop ending', () => {
    expect(end(12_000)).toMatchObject({ played: 0, stopped: 1 })
    expect(end(9_990)).toMatchObject({ played: 0, stopped: 1 })
  })
})
