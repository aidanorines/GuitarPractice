// Cuts bars out of a song into a Guitar Pro file of their own, with the sync points for that part of the recording.

import * as alphaTab from '@coderline/alphatab'
import type { FlatSyncPoint } from '../shared/sidecar'
import { onePerBar, playedBars } from './bar-times'
import { restoreTempos } from './gp-tempo'
import type { Loop } from './loop'

const { AutomationType, Automation, JsonConverter } = alphaTab.model
type Score = alphaTab.model.Score
type Json = Map<string, unknown>

export interface Section {
  gp: Uint8Array
  /** Empty if the song is not synced, or never plays these bars in one go. The section then has no recording. */
  syncPoints: FlatSyncPoint[]
}

/** `synced`: the sync points on `score` are real ones. `ownAudio`: the recording is inside the tab itself. */
export async function cutSection(
  score: Score,
  bars: Loop,
  title: string,
  { synced, ownAudio }: { synced: boolean; ownAudio: boolean }
): Promise<Section> {
  const song = playedBars(score)
  const order = song.bars.map((bar) => bar.barIndex)
  const firstTempo = song.startTempos[order.indexOf(bars.startBar)] ?? score.tempo

  let section = copyBars(score, bars, firstTempo, true)
  let played = playedBars(section).bars
  let at = findRun(order, played.map((bar) => bar.barIndex + bars.startBar))
  if (at === -1) {
    // Half of a repeat, say: it would play something the song does not.
    section = copyBars(score, bars, firstTempo, false)
    played = playedBars(section).bars
    at = findRun(order, played.map((bar) => bar.barIndex + bars.startBar))
  }

  let syncPoints: FlatSyncPoint[] = []
  if (synced && at !== -1) {
    const times = onePerBar(score, [...song.bars, { ...song.bars[order.length - 1], millisecondOffset: song.endMs }])
    const end = { ...played[played.length - 1], barPosition: 1 } // or the last bar would last as long as the recording does
    syncPoints = [...played, end].map((point, i) => ({ ...point, millisecondOffset: times[at + i].millisecondOffset }))
  }

  section.title = title
  section.applyFlatSyncPoints([]) // they go in the practice file
  section.backingTrack = ownAudio && syncPoints.length > 0 ? score.backingTrack : undefined
  const gp = new Uint8Array(new alphaTab.exporter.Gp7Exporter().export(section))
  const tempos = section.masterBars.flatMap((bar) => bar.tempoAutomations.map((change) => change.value))
  return { gp: await restoreTempos(gp, tempos), syncPoints }
}

function copyBars(score: Score, { startBar, endBar }: Loop, firstTempo: number, keepRepeats: boolean): Score {
  const json = JsonConverter.scoreToJsObject(score) as Json
  const cut = (owner: Json, key: string): Json[] => {
    const kept = (owner.get(key) as Json[]).slice(startBar, endBar + 1)
    owner.set(key, kept)
    return kept
  }
  for (const bar of cut(json, 'masterbars')) {
    if (!keepRepeats) for (const key of ['isrepeatstart', 'repeatcount', 'alternateendings', 'directions']) bar.delete(key)
  }
  ;(json.get('tracks') as Json[]).forEach((track, i) => {
    for (const staff of track.get('staves') as Json[]) cut(staff, 'bars')
    const { program, bank } = soundAt(score.tracks[i], startBar)
    const sound = track.get('playbackinfo') as Json
    sound.set('program', program)
    sound.set('bank', bank)
  })
  dropOutsideLinks(json.get('tracks'))

  const copy = JsonConverter.jsObjectToScore(json, new alphaTab.Settings())
  const { tempoAutomations } = copy.masterBars[0]
  if (!tempoAutomations.some((change) => change.ratioPosition === 0)) {
    tempoAutomations.unshift(Automation.buildTempoAutomation(false, 0, firstTempo, 2))
  }
  return copy
}

/** The instrument a track plays with when `bar` starts. */
function soundAt(track: alphaTab.model.Track, bar: number): { program: number; bank: number } {
  let { program, bank } = track.playbackInfo
  for (const before of track.staves.flatMap((staff) => staff.bars.slice(0, bar)).sort((a, b) => a.index - b.index)) {
    for (const change of before.voices.flatMap((voice) => voice.beats.flatMap((beat) => beat.automations))) {
      if (change.type === AutomationType.Instrument) program = change.value
      if (change.type === AutomationType.Bank) bank = change.value
    }
  }
  return { program, bank }
}

/** Ties, slurs and slides name the note at their other end. alphaTab fails on one that is not there. */
function dropOutsideLinks(tracks: unknown): void {
  const notes: Json[] = []
  const collect = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(collect)
    if (!(value instanceof Map)) return
    if (value.has('fret') && value.has('id')) notes.push(value)
    value.forEach(collect)
  }
  collect(tracks)
  const ids = new Set(notes.map((note) => note.get('id')))
  for (const note of notes) {
    for (const key of [...note.keys()]) if (key.endsWith('noteid') && !ids.has(note.get(key))) note.delete(key)
  }
}

function findRun(order: number[], run: number[]): number {
  return order.findIndex((_, start) => run.every((bar, i) => order[start + i] === bar))
}
