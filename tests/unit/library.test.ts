import * as alphaTab from '@coderline/alphatab'
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findAudio, scanLibrary, songStatus } from '../../src/main/library'
import { defaultSidecar, serializeSidecar } from '../../src/shared/sidecar'

// Builds a real Guitar Pro 7 file at test time, so no binary fixture is committed.
function buildGpBytes(opts: { title: string; artist: string; tuning: string }): Uint8Array {
  const tex = `\\title "${opts.title}"\n\\artist "${opts.artist}"\n\\tuning ${opts.tuning}\n.\n3.3.4*4 | 3.3.4*4`
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex)
  return new alphaTab.exporter.Gp7Exporter().export(score)
}

// A Guitar Pro 8 style file: embedded audio, optionally with sync points.
function buildEmbeddedAudioGpBytes(withSyncPoints: boolean): Uint8Array {
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex('\\title "Embedded"\n.\n3.3.4*4 | 3.3.4*4')
  score.backingTrack = new alphaTab.model.BackingTrack()
  score.backingTrack.rawAudioFile = new Uint8Array([1, 2, 3])
  if (withSyncPoints) {
    score.applyFlatSyncPoints([
      { barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 },
      { barIndex: 1, barPosition: 0, barOccurence: 0, millisecondOffset: 2000 }
    ])
  }
  return new alphaTab.exporter.Gp7Exporter().export(score)
}

const STANDARD = '(e4 b3 g3 d3 a2 e2)'
const DROP_D = '(e4 b3 g3 d3 a2 d2)'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'guitar-practice-lib-'))
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

const at = (...parts: string[]): string => path.join(root, ...parts)
const cacheFile = (): string => path.join(root, '.cache', 'library-cache.json')

async function put(rel: string, data: string | Uint8Array = 'x'): Promise<string> {
  const full = at(rel)
  await mkdir(path.dirname(full), { recursive: true })
  await writeFile(full, data)
  return full
}

describe('findAudio', () => {
  const gp = path.join('lib', 'Song.gp')
  const dir = 'lib'
  const exists = (...names: string[]): Set<string> => new Set(names.map((n) => path.resolve(dir, n)))

  it("prefers the sidecar's audioFile over a same-name audio file", () => {
    const sidecar = { ...defaultSidecar(), audioFile: 'Live.mp3' }
    expect(findAudio(gp, sidecar, exists('Live.mp3', 'Song.mp3'))).toBe(path.resolve(dir, 'Live.mp3'))
  })

  it("falls back to a same-name audio file when the sidecar's file is missing", () => {
    const sidecar = { ...defaultSidecar(), audioFile: 'Gone.mp3' }
    expect(findAudio(gp, sidecar, exists('Song.mp3'))).toBe(path.resolve(dir, 'Song.mp3'))
  })

  it('finds a same-name audio file when there is no sidecar', () => {
    expect(findAudio(gp, null, exists('Song.flac'))).toBe(path.resolve(dir, 'Song.flac'))
  })

  it('returns null when neither exists', () => {
    const sidecar = { ...defaultSidecar(), audioFile: 'Gone.mp3' }
    expect(findAudio(gp, sidecar, exists('Other.mp3', 'Song.txt'))).toBeNull()
    expect(findAudio(gp, null, exists())).toBeNull()
  })

  it('resolves a sidecar audioFile that is a path relative to the song folder', () => {
    const sidecar = { ...defaultSidecar(), audioFile: path.join('audio', 'Live.mp3') }
    const existing = new Set([path.resolve(dir, 'audio', 'Live.mp3')])
    expect(findAudio(gp, sidecar, existing)).toBe(path.resolve(dir, 'audio', 'Live.mp3'))
  })

  it('ignores upper and lower case, as Windows does', () => {
    expect(findAudio(gp, null, exists('song.Mp3'))).toBe(path.resolve(dir, 'song.Mp3'))
    const sidecar = { ...defaultSidecar(), audioFile: 'LIVE.mp3' }
    expect(findAudio(gp, sidecar, exists('Live.MP3', 'Song.mp3'))).toBe(path.resolve(dir, 'Live.MP3'))
  })
})

describe('songStatus', () => {
  it('is tab-only without audio', () => {
    expect(songStatus(null, 0, false)).toBe('tab-only')
  })
  it('is audio-not-synced with audio but no sync points', () => {
    expect(songStatus('a.mp3', 0, false)).toBe('audio-not-synced')
  })
  it('is synced with audio and sync points', () => {
    expect(songStatus('a.mp3', 3, false)).toBe('synced')
  })
  it('is synced when the score carries embedded synced audio', () => {
    expect(songStatus(null, 0, true)).toBe('synced')
  })
  it('does not count embedded sync for a separately paired file', () => {
    expect(songStatus('a.mp3', 0, true)).toBe('audio-not-synced')
    expect(songStatus('a.mp3', 3, true)).toBe('synced')
  })
})

describe('scanLibrary', () => {
  it('finds every Guitar Pro extension in nested folders and ignores other files', async () => {
    await put('a.gp', buildGpBytes({ title: 'A', artist: 'X', tuning: STANDARD }))
    await put('deep/er/b.gp5', 'not really a gp5')
    await put('c.gp3', 'not really a gp3')
    await put('deep/d.gp4', 'not really a gp4')
    await put('e.gpx', 'not really a gpx')
    await put('upper/F.GP5', 'not really a gp5')
    await put('notes.txt')
    await put('a.mp3')
    await put('a.aac')
    await put('a.practice.json', serializeSidecar(defaultSidecar()))
    const res = await scanLibrary(root, cacheFile())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.songs.map((s) => path.relative(root, s.gpPath)).sort()).toEqual(
      ['a.gp', 'c.gp3', path.join('deep', 'd.gp4'), path.join('deep', 'er', 'b.gp5'), 'e.gpx', path.join('upper', 'F.GP5')].sort()
    )
  })

  it('reads title, artist and tuning, and pairs same-name audio', async () => {
    await put('Song.gp', buildGpBytes({ title: 'My Song', artist: 'My Band', tuning: DROP_D }))
    await put('Song.mp3')
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs).toEqual([
      {
        gpPath: at('Song.gp'),
        audioPath: at('Song.mp3'),
        sidecarPath: at('Song.practice.json'),
        title: 'My Song',
        artist: 'My Band',
        tuning: 'Guitar Dropped D Tuning',
        status: 'audio-not-synced'
      }
    ])
  })

  it('falls back to the file name when the score has no title', async () => {
    await put('Untitled Riff.gp', buildGpBytes({ title: '', artist: '', tuning: STANDARD }))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs[0].title).toBe('Untitled Riff')
    expect(res.songs[0].tuning).toBe('Guitar Standard Tuning')
  })

  it('reports synced when the sidecar has sync points and audio exists', async () => {
    await put('Song.gp', buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD }))
    await put('Take.mp3')
    const sidecar = {
      ...defaultSidecar(),
      audioFile: 'Take.mp3',
      syncPoints: [{ barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 }]
    }
    await put('Song.practice.json', serializeSidecar(sidecar))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs[0].audioPath).toBe(at('Take.mp3'))
    expect(res.songs[0].status).toBe('synced')
  })

  it('reports synced for a file with embedded audio and sync points, but not without sync points', async () => {
    await put('embedded.gp', buildEmbeddedAudioGpBytes(true))
    await put('unsynced.gp', buildEmbeddedAudioGpBytes(false))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs.find((s) => s.gpPath === at('embedded.gp'))?.status).toBe('synced')
    expect(res.songs.find((s) => s.gpPath === at('unsynced.gp'))?.status).toBe('tab-only')
  })

  it('reports synced for embedded audio the user synced, unless the points are for a missing paired file', async () => {
    const syncPoints = [{ barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 }]
    await put('mine.gp', buildEmbeddedAudioGpBytes(false))
    await put('mine.practice.json', serializeSidecar({ ...defaultSidecar(), syncPoints }))
    await put('gone.gp', buildEmbeddedAudioGpBytes(false))
    await put('gone.practice.json', serializeSidecar({ ...defaultSidecar(), audioFile: 'Gone.mp3', syncPoints }))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs.map((s) => [s.title, s.status])).toEqual([
      ['Embedded', 'tab-only'],
      ['Embedded', 'synced']
    ])
  })

  it('returns a corrupt .gp as unreadable without throwing', async () => {
    await put('broken.gp', Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) % 256))
    await put('good.gp', buildGpBytes({ title: 'Good', artist: 'A', tuning: STANDARD }))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    const broken = res.songs.find((s) => s.gpPath === at('broken.gp'))
    expect(broken?.status).toBe('unreadable')
    expect(broken?.title).toBe('broken')
    expect(res.songs.find((s) => s.gpPath === at('good.gp'))?.title).toBe('Good')
  })

  it('treats a sidecar pointing at a deleted audio file, with no same-name audio, as tab-only', async () => {
    await put('Song.gp', buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD }))
    const sidecar = {
      ...defaultSidecar(),
      audioFile: 'Song.mp3',
      syncPoints: [{ barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 }]
    }
    await put('Song.practice.json', serializeSidecar(sidecar))
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs[0].audioPath).toBeNull()
    expect(res.songs[0].status).toBe('tab-only')
  })

  it('survives a corrupt sidecar', async () => {
    await put('Song.gp', buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD }))
    await put('Song.practice.json', '{ not json')
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs[0].status).toBe('tab-only')
  })

  it('returns missing-folder for a root that does not exist', async () => {
    expect(await scanLibrary(at('nope'), cacheFile())).toEqual({ ok: false, reason: 'missing-folder' })
  })

  it('returns missing-folder when the root is a file', async () => {
    const file = await put('file.txt')
    expect(await scanLibrary(file, cacheFile())).toEqual({ ok: false, reason: 'missing-folder' })
  })

  it('skips hidden folders and does not follow symlinks or junctions', async () => {
    const bytes = buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD })
    await put('.hidden/h.gp', bytes)
    await put('real/r.gp', bytes)
    await symlink(at('real'), at('link'), 'junction')
    const res = await scanLibrary(root, cacheFile())
    if (!res.ok) throw new Error('scan failed')
    expect(res.songs.map((s) => path.relative(root, s.gpPath))).toEqual([path.join('real', 'r.gp')])
  })

  it('does not re-parse unchanged files on a second scan, and re-parses a changed one', async () => {
    const gp = await put('Song.gp', buildGpBytes({ title: 'Old', artist: 'A', tuning: STANDARD }))
    const spy = vi.spyOn(alphaTab.importer.ScoreLoader, 'loadScoreFromBytes')
    const first = await scanLibrary(root, cacheFile())
    expect(spy).toHaveBeenCalledTimes(1)
    const second = await scanLibrary(root, cacheFile())
    expect(spy).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first)

    await writeFile(gp, buildGpBytes({ title: 'New', artist: 'A', tuning: STANDARD }))
    const future = new Date(Date.now() + 60_000)
    await utimes(gp, future, future)
    const third = await scanLibrary(root, cacheFile())
    expect(spy).toHaveBeenCalledTimes(2)
    if (!third.ok) throw new Error('scan failed')
    expect(third.songs[0].title).toBe('New')
  })

  it('does not re-parse an unreadable file whose mtime is unchanged', async () => {
    await put('broken.gp', 'garbage garbage garbage')
    const spy = vi.spyOn(alphaTab.importer.ScoreLoader, 'loadScoreFromBytes')
    await scanLibrary(root, cacheFile())
    await scanLibrary(root, cacheFile())
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('treats a corrupt cache file as empty and rewrites it', async () => {
    await put('Song.gp', buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD }))
    await put('.cache/library-cache.json', '{ broken')
    const res = await scanLibrary(root, cacheFile())
    expect(res.ok && res.songs[0].title).toBe('S')
    expect(() => JSON.parse(readFileSync(cacheFile(), 'utf8'))).not.toThrow()
  })

  it('drops cache entries for files that no longer exist', async () => {
    const gp = await put('Song.gp', buildGpBytes({ title: 'S', artist: 'A', tuning: STANDARD }))
    await scanLibrary(root, cacheFile())
    await rm(gp)
    await scanLibrary(root, cacheFile())
    expect(await readFile(cacheFile(), 'utf8')).not.toContain('Song.gp')
    expect(existsSync(cacheFile() + '.tmp')).toBe(false)
  })
})
