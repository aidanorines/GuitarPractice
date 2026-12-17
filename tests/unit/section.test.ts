import * as alphaTab from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { onePerBar, playedBars } from '../../src/renderer/bar-times'
import { cutSection } from '../../src/renderer/section'

const { ScoreLoader } = alphaTab.importer
const tab = (tex: string): alphaTab.model.Score => ScoreLoader.loadAlphaTex(tex)
const UNSYNCED = { synced: false, ownAudio: false }
const SYNCED = { synced: true, ownAudio: false }

async function cut(score: alphaTab.model.Score, startBar: number, endBar: number, options = UNSYNCED) {
  const { gp, syncPoints } = await cutSection(score, { startBar, endBar }, 'Riff', options)
  return { syncPoints, score: ScoreLoader.loadScoreFromBytes(gp) }
}

const beats = (score: alphaTab.model.Score) => score.tracks[0].staves[0].bars.map((bar) => bar.voices[0].beats)
const frets = (score: alphaTab.model.Score): number[][] => beats(score).map((bar) => bar.flatMap((beat) => beat.notes.map((note) => note.fret)))
const order = (score: alphaTab.model.Score): number[] => playedBars(score).bars.map((bar) => bar.barIndex)

/** Puts a sync point on every played bar, each `factor` times as long as in the tab, from `startMs` on. */
function sync(score: alphaTab.model.Score, startMs: number, factor: number): void {
  score.applyFlatSyncPoints(playedBars(score).bars.map((bar) => ({ ...bar, millisecondOffset: startMs + bar.millisecondOffset * factor })))
}

describe('cutSection', () => {
  it('keeps only the chosen bars, under the new title, and leaves the song alone', async () => {
    const song = tab('\\title "Song" \\artist "Band" . 1.3.4*4 | 2.3.4*4 | 3.3.4*4 | 4.3.4*4')
    const { score, syncPoints } = await cut(song, 1, 2)
    expect(frets(score)).toEqual([[2, 2, 2, 2], [3, 3, 3, 3]])
    expect([score.title, score.artist]).toEqual(['Riff', 'Band'])
    expect(syncPoints).toEqual([])
    expect(frets(song)).toHaveLength(4)
    expect(song.title).toBe('Song')
  })

  it('starts with the tempo that applies there, decimals included', async () => {
    const { score } = await cut(tab('\\tempo 145 . 1.3.1 | \\tempo 91.3 2.3.1 | 3.3.1 | \\tempo 120 4.3.1 | \\tempo 100.25 5.3.1'), 2, 4)
    expect(score.masterBars.map((bar) => bar.tempoAutomations.map((change) => change.value))).toEqual([[91.3], [120], [100.25]])
    expect(score.tempo).toBe(91.3)
  })

  it('starts with the instrument that was playing there', async () => {
    const song = tab('\\instrument 30 . 1.3.1 | 2.3.1 { instrument 25 } | 3.3.1 | 4.3.1 { instrument 27 }')
    const instruments = async (start: number, end: number): Promise<number[]> => {
      const { score } = await cut(song, start, end)
      return beats(score).flat().flatMap((beat) => beat.automations.filter((a) => a.type === alphaTab.model.AutomationType.Instrument).map((a) => a.value))
    }
    expect(await instruments(0, 0)).toEqual([30])
    expect(await instruments(2, 3)).toEqual([25, 27])
  })

  it('cuts through ties and slides', async () => {
    const song = tab('1.3.1 | -.3.1 | 3.3{sl}.1 | 5.3.1 | 6.3{h}.1 | 7.3.1')
    for (let start = 0; start < 6; start++) {
      for (let end = start; end < 6; end++) {
        const { score } = await cut(song, start, end)
        expect(frets(score)).toEqual(frets(song).slice(start, end + 1))
      }
    }
  })

  it('keeps a whole repeat, and drops half of one', async () => {
    const song = tab('1.3.1 | \\ro 2.3.1 | \\rc 2 3.3.1 | 4.3.1')
    expect(order(song)).toEqual([0, 1, 2, 1, 2, 3])
    expect(order((await cut(song, 1, 2)).score)).toEqual([0, 1, 0, 1])
    expect(order((await cut(song, 2, 3)).score)).toEqual([0, 1])
    expect(order((await cut(song, 0, 1)).score)).toEqual([0, 1])
  })
})

describe('the sync points of a section', () => {
  const point = (barIndex: number, millisecondOffset: number, barOccurence = 0, barPosition = 0) => ({ barIndex, barPosition, barOccurence, millisecondOffset })

  it('are the times of its bars in the recording, with one for its end', async () => {
    const song = tab('\\tempo 120 . 1.3.1 | 2.3.1 | 3.3.1 | 4.3.1') // 2 s a bar
    sync(song, 10_000, 1.5)
    expect((await cut(song, 1, 2, SYNCED)).syncPoints).toEqual([point(0, 13_000), point(1, 16_000), point(1, 19_000, 0, 1)])
    expect((await cut(song, 3, 3, SYNCED)).syncPoints).toEqual([point(0, 19_000), point(0, 22_000, 0, 1)])
  })

  it('come from the pass in which the song plays those bars in a row', async () => {
    const song = tab('\\tempo 120 . 1.3.1 | \\ro 2.3.1 | \\rc 2 3.3.1 | 4.3.1')
    sync(song, 0, 1)
    expect((await cut(song, 1, 2, SYNCED)).syncPoints.map((p) => p.millisecondOffset)).toEqual([2000, 4000, 6000, 8000, 10_000])
    expect((await cut(song, 2, 3, SYNCED)).syncPoints).toEqual([point(0, 8000), point(1, 10_000), point(1, 12_000, 0, 1)])
  })

  it('are left out if the song never plays those bars in a row', async () => {
    const song = tab('\\ro 1.3.1 | \\ae 1 \\rc 2 2.3.1 | \\ae 2 3.3.1 | 4.3.1')
    sync(song, 0, 1)
    expect(order(song)).toEqual([0, 1, 0, 2, 3])
    const { score, syncPoints } = await cut(song, 1, 2, SYNCED)
    expect(syncPoints).toEqual([])
    expect(frets(score)).toEqual([[2], [3]])
  })

  it('make alphaTab end the section where the recording does', async () => {
    const song = tab('\\tempo 120 . 1.3.1 | 2.3.1 | 3.3.1 | 4.3.1')
    sync(song, 10_000, 1.5)
    const { score, syncPoints } = await cut(song, 1, 2, SYNCED)
    score.applyFlatSyncPoints(syncPoints)
    const known = alphaTab.midi.MidiFileGenerator.generateSyncPoints(score)
    expect(known.map((p) => [p.synthTime, p.syncTime])).toEqual([[0, 13_000], [2000, 16_000], [4000, 19_000]])
    expect(onePerBar(score, playedBars(score).bars)).toEqual(syncPoints.slice(0, 2))
  })

  it('keep the audio inside the tab only if it is the recording', async () => {
    const song = tab('1.3.1 | 2.3.1')
    song.backingTrack = new alphaTab.model.BackingTrack()
    song.backingTrack.rawAudioFile = new Uint8Array([1, 2, 3])
    sync(song, 500, 1)
    expect([...(await cut(song, 1, 1, { synced: true, ownAudio: true })).score.backingTrack!.rawAudioFile!]).toEqual([1, 2, 3])
    expect((await cut(song, 1, 1, SYNCED)).score.backingTrack?.rawAudioFile).toBeUndefined()
  })
})
