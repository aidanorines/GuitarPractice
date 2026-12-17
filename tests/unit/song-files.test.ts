import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { attachAudio, createSection, loadSong, saveSidecarFor } from '../../src/main/song-files'
import { defaultSidecar, parseSidecar, serializeSidecar, type Sidecar } from '../../src/shared/sidecar'

const OUTSIDE = 'Path is outside the library folder'

describe('song files', () => {
  let root: string
  let outside: string
  let gp: string
  let sidecar: string

  const readSidecarOnDisk = async () => parseSidecar(await readFile(sidecar, 'utf8')).sidecar

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'song-root-'))
    outside = await mkdtemp(path.join(tmpdir(), 'song-outside-'))
    await mkdir(path.join(root, 'Band'))
    gp = path.join(root, 'Band', 'Song.gp5')
    sidecar = path.join(root, 'Band', 'Song.practice.json')
    await writeFile(gp, Buffer.from([1, 2, 3]))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  describe('createSection', () => {
    const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 9])
    const section: Sidecar = { ...defaultSidecar(), audioFile: 'Song.mp3', syncPoints: [{ barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 500 }] }
    const files = async (): Promise<string[]> => (await readdir(path.join(root, 'Band'))).sort()

    it('writes the tab and its practice file next to the song', async () => {
      const gpPath = path.join(root, 'Band', 'Song – bars 1–4.gp')
      expect(await createSection(root, gp, 'Song – bars 1–4', ZIP, section)).toEqual({ gpPath })
      expect(new Uint8Array(await readFile(gpPath))).toEqual(ZIP)
      expect(parseSidecar(await readFile(gpPath.replace(/gp$/, 'practice.json'), 'utf8')).sidecar).toEqual(section)
      expect(await files()).toEqual(['Song – bars 1–4.gp', 'Song – bars 1–4.practice.json', 'Song.gp5'])
      expect([...(await readFile(gp))]).toEqual([1, 2, 3])
    })

    it.each(['Riff.gp', 'riff.GP5', 'Riff.mp3', 'Riff.practice.json'])('never takes the name of %s', async (existing) => {
      await writeFile(path.join(root, 'Band', existing), 'mine')
      expect(await createSection(root, gp, 'Riff', ZIP, section)).toEqual({ rejected: 'name-taken' })
      expect(await files()).toEqual([existing, 'Song.gp5'].sort())
      expect(await readFile(path.join(root, 'Band', existing), 'utf8')).toBe('mine')
    })

    it.each(['', ' Riff', 'Riff ', '../Riff', 'a\\b', 'a:b', 'a?', 'CON', 'nul.x', 'x'.repeat(151), 7, null])('refuses the name %j', async (name) => {
      expect(await createSection(root, gp, name, ZIP, section)).toEqual({ rejected: 'bad-name' })
      expect(await files()).toEqual(['Song.gp5'])
    })

    it('refuses songs outside the library, other bytes, and audio outside the library', async () => {
      await expect(createSection(root, path.join(outside, 'Song.gp'), 'Riff', ZIP, section)).rejects.toThrow(OUTSIDE)
      await expect(createSection(root, gp, 'Riff', new Uint8Array([1, 2, 3, 4]), section)).rejects.toThrow('Not a Guitar Pro file')
      await expect(createSection(root, gp, 'Riff', 'PK', section)).rejects.toThrow('Not a Guitar Pro file')
      await expect(createSection(root, gp, 'Riff', ZIP, { ...section, audioFile: '../../x.mp3' })).rejects.toThrow(OUTSIDE)
      await expect(createSection(root, gp, 'Riff', ZIP, 'nonsense')).rejects.toThrow('Invalid sidecar data')
      expect(await files()).toEqual(['Song.gp5'])
    })
  })

  describe('loadSong', () => {
    it('returns the tab bytes with a default sidecar and no audio when nothing else exists', async () => {
      const song = await loadSong(root, gp)
      expect([...song.gp]).toEqual([1, 2, 3])
      expect(song.audio).toBeNull()
      expect(song.audioFile).toBeNull()
      expect(song.sidecar).toEqual(defaultSidecar())
      expect(song.corrupt).toBe(false)
    })

    it('finds same-name audio next to the tab', async () => {
      await writeFile(path.join(root, 'Band', 'Song.mp3'), Buffer.from([9, 8]))
      const song = await loadSong(root, gp)
      expect([...song.audio!]).toEqual([9, 8])
      expect(song.audioFile).toBe('Song.mp3')
      expect(song.sidecar.audioFile).toBeNull()
    })

    it('uses the audio file the sidecar names, relative to the song folder', async () => {
      await mkdir(path.join(root, 'audio'))
      await writeFile(path.join(root, 'audio', 'take.wav'), Buffer.from([7]))
      await writeFile(sidecar, serializeSidecar({ ...defaultSidecar(), audioFile: '../audio/take.wav' }))
      const song = await loadSong(root, gp)
      expect([...song.audio!]).toEqual([7])
      expect(song.audioFile).toBe('../audio/take.wav')
      expect(song.sidecar.audioFile).toBe('../audio/take.wav')
    })

    it('reports a corrupt sidecar and falls back to defaults', async () => {
      await writeFile(sidecar, '{ broken')
      const song = await loadSong(root, gp)
      expect(song.corrupt).toBe(true)
      expect(song.sidecar).toEqual(defaultSidecar())
    })

    it('returns audio null, without throwing, when the sidecar points outside with ..', async () => {
      await writeFile(path.join(outside, 'secret.mp3'), Buffer.from([1]))
      const relative = path.relative(path.join(root, 'Band'), path.join(outside, 'secret.mp3'))
      await writeFile(sidecar, serializeSidecar({ ...defaultSidecar(), audioFile: relative }))
      expect((await loadSong(root, gp)).audio).toBeNull()
    })

    it('returns audio null when the sidecar names an absolute path outside the root', async () => {
      const secret = path.join(outside, 'secret.mp3')
      await writeFile(secret, Buffer.from([1]))
      await writeFile(sidecar, serializeSidecar({ ...defaultSidecar(), audioFile: secret }))
      expect((await loadSong(root, gp)).audio).toBeNull()
    })

    it('rejects a tab path outside the root and a non-guitar-pro file', async () => {
      await writeFile(path.join(outside, 'x.gp'), 'x')
      await expect(loadSong(root, path.join(outside, 'x.gp'))).rejects.toThrow(OUTSIDE)
      await writeFile(path.join(root, 'notes.txt'), 'x')
      await expect(loadSong(root, path.join(root, 'notes.txt'))).rejects.toThrow('Not a Guitar Pro file')
    })
  })

  describe('saveSidecarFor', () => {
    it('writes the sidecar next to the tab', async () => {
      await saveSidecarFor(root, gp, { ...defaultSidecar(), audioFile: 'Song.mp3' })
      expect((await readSidecarOnDisk()).audioFile).toBe('Song.mp3')
    })

    it('normalises untrusted data instead of writing it as given', async () => {
      const hostile = { audioFile: null, evil: 'x', syncPoints: 'nope', practice: { speed: 99, extra: 1 } }
      await saveSidecarFor(root, gp, hostile as never)
      const text = await readFile(sidecar, 'utf8')
      expect(text).not.toContain('evil')
      expect(text).not.toContain('extra')
      expect((await readSidecarOnDisk()).practice.speed).toBe(1)
    })

    it('rejects an audioFile that resolves outside the root', async () => {
      const escape = path.relative(path.join(root, 'Band'), path.join(outside, 'a.mp3'))
      await expect(saveSidecarFor(root, gp, { ...defaultSidecar(), audioFile: escape })).rejects.toThrow(OUTSIDE)
      await expect(
        saveSidecarFor(root, gp, { ...defaultSidecar(), audioFile: path.join(outside, 'a.mp3') })
      ).rejects.toThrow(OUTSIDE)
      expect(await readdir(path.join(root, 'Band'))).toEqual(['Song.gp5'])
    })

    it('throws on data that is not a sidecar, leaving the existing file unchanged', async () => {
      const existing = serializeSidecar({ ...defaultSidecar(), audioFile: 'keep.mp3' })
      await writeFile(sidecar, existing)
      for (const bad of [undefined, null, 'text', 42, [1, 2]]) {
        await expect(saveSidecarFor(root, gp, bad)).rejects.toThrow('Invalid sidecar data')
      }
      expect(await readFile(sidecar, 'utf8')).toBe(existing)
      expect(await readdir(path.join(root, 'Band'))).toEqual(['Song.gp5', 'Song.practice.json'])
    })

    it('rejects a tab path outside the root', async () => {
      await expect(saveSidecarFor(root, path.join(outside, 'x.gp'), defaultSidecar())).rejects.toThrow(OUTSIDE)
      expect(await readdir(outside)).toEqual([])
    })

    it('backs up a corrupt sidecar before replacing it', async () => {
      await writeFile(sidecar, '{ broken')
      await saveSidecarFor(root, gp, defaultSidecar())
      expect(await readFile(sidecar + '.bak', 'utf8')).toBe('{ broken')
    })
  })

  describe('attachAudio', () => {
    it('stores the path relative to the sidecar, with forward slashes, and returns it', async () => {
      await mkdir(path.join(root, 'Band', 'takes'))
      const picked = path.join(root, 'Band', 'takes', 'a.mp3')
      await writeFile(picked, 'x')
      expect(await attachAudio(root, gp, picked)).toEqual({ audioFile: 'takes/a.mp3', syncFromOtherFile: false })
      expect((await readSidecarOnDisk()).audioFile).toBe('takes/a.mp3')
    })

    it('can point at audio in a parent folder that is still inside the root', async () => {
      const picked = path.join(root, 'a.mp3')
      await writeFile(picked, 'x')
      expect(await attachAudio(root, gp, picked)).toEqual({ audioFile: '../a.mp3', syncFromOtherFile: false })
    })

    it('keeps the rest of an existing sidecar', async () => {
      const existing = { ...defaultSidecar(), syncPoints: [{ barIndex: 1, barPosition: 0, barOccurence: 0, millisecondOffset: 500 }] }
      await writeFile(sidecar, serializeSidecar(existing))
      const picked = path.join(root, 'Band', 'a.mp3')
      await writeFile(picked, 'x')
      await attachAudio(root, gp, picked)
      expect((await readSidecarOnDisk()).syncPoints).toEqual(existing.syncPoints)
    })

    describe('with stored sync points', () => {
      const syncPoints = [{ barIndex: 1, barPosition: 0, barOccurence: 0, millisecondOffset: 500 }]

      /** Picks Band/<name> for a song whose sidecar names `stored`, and says if the points are for another file. */
      async function otherFile(stored: string | null, name: string): Promise<boolean> {
        await writeFile(sidecar, serializeSidecar({ ...defaultSidecar(), audioFile: stored, syncPoints }))
        const result = await attachAudio(root, gp, path.join(root, 'Band', name))
        expect((await readSidecarOnDisk()).syncPoints).toEqual(syncPoints)
        return 'audioFile' in result && result.syncFromOtherFile
      }

      it('tells another file from the one the points were made for', async () => {
        expect(await otherFile('a.mp3', 'b.mp3')).toBe(true)
        expect(await otherFile('a.mp3', 'A.MP3')).toBe(false)
        expect(await otherFile('./takes/../a.mp3', 'a.mp3')).toBe(false)
      })

      it('counts a recording paired by its name as the one they were made for', async () => {
        expect(await otherFile(null, 'Song.mp3')).toBe(true) // it does not exist, so the points are for the tab's own audio
        await writeFile(path.join(root, 'Band', 'Song.mp3'), 'x')
        expect(await otherFile(null, 'Song.mp3')).toBe(false)
        expect(await otherFile(null, 'b.mp3')).toBe(true)
        expect(await otherFile('Gone.mp3', 'Song.mp3')).toBe(true)
      })
    })

    it('rejects, without throwing or writing, a file outside the root', async () => {
      const picked = path.join(outside, 'a.mp3')
      await writeFile(picked, 'x')
      expect(await attachAudio(root, gp, picked)).toEqual({ rejected: 'outside-library' })
      expect(await readdir(path.join(root, 'Band'))).toEqual(['Song.gp5'])
    })

    it('rejects, without throwing or writing, a file that is not audio', async () => {
      const picked = path.join(root, 'Band', 'notes.txt')
      await writeFile(picked, 'x')
      expect(await attachAudio(root, gp, picked)).toEqual({ rejected: 'not-audio' })
      expect((await readdir(path.join(root, 'Band'))).sort()).toEqual(['Song.gp5', 'notes.txt'])
    })

    it('reports a file that is both outside the root and not audio as outside', async () => {
      const picked = path.join(outside, 'notes.txt')
      await writeFile(picked, 'x')
      expect(await attachAudio(root, gp, picked)).toEqual({ rejected: 'outside-library' })
    })

    it('backs up a corrupt sidecar before attaching', async () => {
      await writeFile(sidecar, '{ broken')
      const picked = path.join(root, 'Band', 'a.mp3')
      await writeFile(picked, 'x')
      await attachAudio(root, gp, picked)
      expect(await readFile(sidecar + '.bak', 'utf8')).toBe('{ broken')
      expect((await readSidecarOnDisk()).audioFile).toBe('a.mp3')
    })
  })
})
