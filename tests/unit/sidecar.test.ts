import { describe, expect, it } from 'vitest'
import {
  defaultSidecar,
  fitToScore,
  parseSidecar,
  serializeSidecar,
  type FlatSyncPoint,
  type Sidecar
} from '../../src/shared/sidecar'

const sp = (barIndex: number, ms: number, barOccurence = 0): FlatSyncPoint => ({
  barIndex,
  barPosition: 0,
  barOccurence,
  millisecondOffset: ms
})

const withPractice = (practice: Partial<Sidecar['practice']>): Sidecar => {
  const s = defaultSidecar()
  return { ...s, practice: { ...s.practice, ...practice } }
}

describe('defaultSidecar', () => {
  it('has the documented defaults', () => {
    expect(defaultSidecar()).toEqual({
      version: 1,
      audioFile: null,
      syncPoints: [],
      practice: {
        speed: 1,
        loop: null,
        mutedTracks: [],
        soloTracks: [],
        shownTrack: 0,
        countIn: false,
        source: 'tab'
      }
    })
  })

  it('returns a fresh object each call', () => {
    expect(defaultSidecar()).not.toBe(defaultSidecar())
    expect(defaultSidecar().syncPoints).not.toBe(defaultSidecar().syncPoints)
  })
})

describe('serializeSidecar / parseSidecar', () => {
  it('round trips a populated sidecar', () => {
    const s: Sidecar = {
      version: 1,
      audioFile: 'song.mp3',
      syncPoints: [sp(0, 0), sp(4, 8123.5), sp(4, 9000, 1)],
      practice: {
        speed: 0.75,
        loop: { startBar: 2, endBar: 5 },
        mutedTracks: [1],
        soloTracks: [0, 2],
        shownTrack: 2,
        countIn: true,
        source: 'recording'
      }
    }
    const result = parseSidecar(serializeSidecar(s))
    expect(result.corrupt).toBe(false)
    expect(result.sidecar).toEqual(s)
  })

  it('serializes as 2-space pretty JSON', () => {
    expect(serializeSidecar(defaultSidecar())).toContain('\n  "version": 1')
  })

  it('treats invalid JSON as corrupt and returns the default', () => {
    expect(parseSidecar('{nope')).toEqual({ sidecar: defaultSidecar(), corrupt: true })
  })

  it('treats non-object JSON as corrupt', () => {
    for (const text of ['null', '[]', '42', '"hi"']) {
      expect(parseSidecar(text)).toEqual({ sidecar: defaultSidecar(), corrupt: true })
    }
  })

  it('fills missing fields from defaults and drops unknown fields', () => {
    const text = JSON.stringify({ audioFile: 'a.wav', extra: 1, practice: { speed: 0.8, bogus: true } })
    const { sidecar, corrupt } = parseSidecar(text)
    expect(corrupt).toBe(false)
    expect(sidecar).toEqual({ ...defaultSidecar(), audioFile: 'a.wav', practice: { ...defaultSidecar().practice, speed: 0.8 } })
    expect(sidecar).not.toHaveProperty('extra')
    expect(sidecar.practice).not.toHaveProperty('bogus')
  })

  it('clamps speed to 0.5..1 and snaps to 0.05', () => {
    const speedOf = (speed: number) => parseSidecar(JSON.stringify({ practice: { speed } })).sidecar.practice.speed
    expect(speedOf(0.3)).toBe(0.5)
    expect(speedOf(1.7)).toBe(1)
    expect(speedOf(0.62)).toBe(0.6)
  })

  it('falls back to defaults for wrongly typed fields', () => {
    const text = JSON.stringify({
      audioFile: 7,
      syncPoints: 'x',
      practice: { speed: 'fast', loop: { startBar: 'a' }, mutedTracks: [1, 'b', -1, 1.5], shownTrack: -2, countIn: 'yes', source: 'cd' }
    })
    const { sidecar, corrupt } = parseSidecar(text)
    expect(corrupt).toBe(false)
    expect(sidecar).toEqual({ ...defaultSidecar(), practice: { ...defaultSidecar().practice, mutedTracks: [1] } })
  })

  it('keeps valid sync points and drops malformed ones', () => {
    const text = JSON.stringify({
      syncPoints: [sp(0, 0), { barIndex: 1 }, null, { ...sp(2, 10), millisecondOffset: 'x' }, sp(9, 900, -1), sp(3, 20)]
    })
    expect(parseSidecar(text).sidecar.syncPoints).toEqual([sp(0, 0), sp(3, 20)])
  })

  it('drops a loop whose end is before its start', () => {
    const text = JSON.stringify({ practice: { loop: { startBar: 5, endBar: 2 } } })
    expect(parseSidecar(text).sidecar.practice.loop).toBeNull()
  })
})

describe('fitToScore', () => {
  it('drops sync points past the last bar and keeps the rest in order', () => {
    const s: Sidecar = { ...defaultSidecar(), syncPoints: [sp(0, 0), sp(9, 900), sp(10, 1000), sp(15, 1500), sp(3, 300)] }
    expect(fitToScore(s, 10, 1).syncPoints).toEqual([sp(0, 0), sp(9, 900), sp(3, 300)])
  })

  it('drops sync points with a negative occurrence (alphaTab end marker)', () => {
    const s: Sidecar = { ...defaultSidecar(), syncPoints: [sp(0, 0), sp(9, 5000, -1), sp(5, 500)] }
    expect(fitToScore(s, 10, 1).syncPoints).toEqual([sp(0, 0), sp(5, 500)])
  })

  it('nulls a loop that ends past the last bar and keeps one that fits', () => {
    expect(fitToScore(withPractice({ loop: { startBar: 2, endBar: 10 } }), 10, 1).practice.loop).toBeNull()
    expect(fitToScore(withPractice({ loop: { startBar: 2, endBar: 9 } }), 10, 1).practice.loop).toEqual({ startBar: 2, endBar: 9 })
  })

  it('removes out-of-range tracks and resets shownTrack', () => {
    const s = withPractice({ mutedTracks: [0, 3], soloTracks: [2, 5], shownTrack: 4 })
    const { practice } = fitToScore(s, 10, 3)
    expect(practice.mutedTracks).toEqual([0])
    expect(practice.soloTracks).toEqual([2])
    expect(practice.shownTrack).toBe(0)
  })

  it('keeps shownTrack when it is in range', () => {
    expect(fitToScore(withPractice({ shownTrack: 2 }), 10, 3).practice.shownTrack).toBe(2)
  })

  it('does not mutate its input', () => {
    const s: Sidecar = { ...defaultSidecar(), syncPoints: [sp(12, 0)] }
    fitToScore(s, 10, 1)
    expect(s.syncPoints).toHaveLength(1)
  })
})
