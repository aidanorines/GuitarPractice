// Turns a score into one sync point per played bar, which is what the sync screen's markers and tapping need.

import * as alphaTab from '@coderline/alphatab'
import type { FlatSyncPoint } from '../shared/sidecar'

const TICKS_PER_QUARTER = 960 // alphaTab's MidiUtils.QuarterTime, which it does not export

/** When each bar starts in the tab's own tempo. In playing order: a repeated bar is listed each time it plays. */
export function barTimes(score: alphaTab.model.Score): FlatSyncPoint[] {
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile())
  const generator = new alphaTab.midi.MidiFileGenerator(score, null, handler)
  generator.generate()

  const timesPlayed = new Map<number, number>()
  let millisecondOffset = 0
  return generator.tickLookup.masterBars.map(({ masterBar, start, end, tempoChanges }) => {
    const barIndex = masterBar.index
    const barOccurence = timesPlayed.get(barIndex) ?? 0
    timesPlayed.set(barIndex, barOccurence + 1)
    const point = { barIndex, barPosition: 0, barOccurence, millisecondOffset }
    tempoChanges.forEach(({ tick, tempo }, i) => {
      const until = tempoChanges[i + 1]?.tick ?? end
      millisecondOffset += ((until - Math.max(tick, start)) * 60_000) / (tempo * TICKS_PER_QUARTER)
    })
    return point
  })
}

/**
 * The sync points on `score`, as one per played bar. Files from Guitar Pro 8 may have them only here and
 * there, or in the middle of a bar. Bars in between are timed the way alphaTab plays them.
 */
export function onePerBar(score: alphaTab.model.Score, bars: FlatSyncPoint[]): FlatSyncPoint[] {
  // Adds an end marker, drops points on bars that never play, and sorts by playing order.
  const known = alphaTab.midi.MidiFileGenerator.generateSyncPoints(score).filter(
    (point, i, all) => i === 0 || point.synthTime > all[i - 1].synthTime
  )
  if (known.length === 0) return []
  return wholeMs(
    bars.map((bar) => {
      const after = known.findIndex((point) => point.synthTime > bar.millisecondOffset + 0.01) // 0.01: float noise
      const next = Math.max(1, after === -1 ? known.length - 1 : after)
      const a = known[next - 1]
      const b = known[next] as alphaTab.synth.BackingTrackSyncPoint | undefined
      const rate = b ? (b.syncTime - a.syncTime) / (b.synthTime - a.synthTime) : 1
      return { ...bar, millisecondOffset: a.syncTime + (bar.millisecondOffset - a.synthTime) * rate }
    })
  )
}

/** Rounds times to whole milliseconds, from 0 and at least 1 ms apart. */
export function wholeMs(points: FlatSyncPoint[]): FlatSyncPoint[] {
  let previous = -1
  return points.map((point) => {
    previous = Math.max(previous + 1, Math.round(point.millisecondOffset))
    return { ...point, millisecondOffset: previous }
  })
}
