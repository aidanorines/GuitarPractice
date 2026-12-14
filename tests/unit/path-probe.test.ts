import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSidecar, serializeSidecar } from '../../src/shared/sidecar'

// Pass-through spies: the real calls still run, and each call's path is recorded.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, stat: vi.fn(actual.stat), readFile: vi.fn(actual.readFile), readdir: vi.fn(actual.readdir) }
})

import * as fsPromises from 'node:fs/promises'
import { isInside } from '../../src/main/paths'
import { scanLibrary } from '../../src/main/library'
import { loadSong } from '../../src/main/song-files'

// A host that can never resolve (.invalid is reserved), so a failing run cannot reach a real machine.
const HOSTILE_AUDIO_FILES = ['\\\\guitar-test.invalid\\share\\a.mp3', '\\\\.\\pipe\\guitar-test', 'C:\\outside\\a.mp3']

describe('paths outside the library are never touched on disk', () => {
  let root: string
  let outside: string
  let gp: string
  let cacheFile: string // lives outside the library on purpose, like the real one in userData

  const touchedPaths = (): string[] =>
    [fsPromises.stat, fsPromises.readFile, fsPromises.readdir]
      .flatMap((spy) => vi.mocked(spy).mock.calls.map((call) => String(call[0])))

  const expectOnlyLibraryTouched = (): void => {
    const allowed = (p: string): boolean =>
      path.resolve(p) === path.resolve(root) || path.resolve(p) === path.resolve(cacheFile) || isInside(root, p)
    const strays = touchedPaths().filter((p) => !allowed(p))
    expect(strays).toEqual([])
  }

  const writeSidecarNaming = (audioFile: string): Promise<void> =>
    writeFile(path.join(root, 'Song.practice.json'), serializeSidecar({ ...defaultSidecar(), audioFile }))

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'probe-root-'))
    outside = await mkdtemp(path.join(tmpdir(), 'probe-outside-'))
    await mkdir(path.join(root, 'Band'))
    gp = path.join(root, 'Song.gp5')
    cacheFile = path.join(outside, 'cache.json')
    await writeFile(gp, Buffer.from([1, 2, 3]))
    vi.mocked(fsPromises.stat).mockClear()
    vi.mocked(fsPromises.readFile).mockClear()
    vi.mocked(fsPromises.readdir).mockClear()
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  for (const audioFile of HOSTILE_AUDIO_FILES) {
    it(`loadSong does not probe a sidecar audioFile of ${audioFile}`, async () => {
      await writeSidecarNaming(audioFile)
      expect((await loadSong(root, gp)).audio).toBeNull()
      expectOnlyLibraryTouched()
    })

    it(`scanLibrary does not probe a sidecar audioFile of ${audioFile}`, async () => {
      await writeSidecarNaming(audioFile)
      const result = await scanLibrary(root, cacheFile)
      expect(result.ok && result.songs[0].audioPath).toBeNull()
      expectOnlyLibraryTouched()
    })
  }

  it('does not probe an audioFile that climbs out of the library with ..', async () => {
    const escape = path.relative(root, path.join(outside, 'a.mp3'))
    await writeSidecarNaming(escape)
    await loadSong(root, gp)
    await scanLibrary(root, cacheFile)
    expectOnlyLibraryTouched()
  })
})
