import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSidecar, parseSidecar, serializeSidecar } from '../../src/shared/sidecar'

// Pass-through mock so one test can make the final rename fail.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, rename: vi.fn(actual.rename) }
})

import * as fsPromises from 'node:fs/promises'
import { writeSidecarSafe } from '../../src/main/song-files'

describe('writeSidecarSafe', () => {
  let dir: string
  let target: string

  const withAudio = (audioFile: string) => ({ ...defaultSidecar(), audioFile })
  const listing = async (): Promise<string[]> => (await readdir(dir)).sort()

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'sidecar-write-'))
    target = path.join(dir, 'song.practice.json')
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(dir, { recursive: true, force: true })
  })

  it('creates the file when none exists, with no backup', async () => {
    await writeSidecarSafe(target, withAudio('a.mp3'))
    expect(parseSidecar(await readFile(target, 'utf8'))).toEqual({ sidecar: withAudio('a.mp3'), corrupt: false })
    expect(await listing()).toEqual(['song.practice.json'])
  })

  it('overwrites a valid file without making a backup', async () => {
    await writeFile(target, serializeSidecar(withAudio('old.mp3')))
    await writeSidecarSafe(target, withAudio('new.mp3'))
    expect(parseSidecar(await readFile(target, 'utf8')).sidecar.audioFile).toBe('new.mp3')
    expect(await listing()).toEqual(['song.practice.json'])
  })

  it('copies a corrupt file to .bak before replacing it', async () => {
    await writeFile(target, '{ "audioFile": "precious.mp3", oops')
    await writeSidecarSafe(target, withAudio('new.mp3'))
    expect(await readFile(target + '.bak', 'utf8')).toBe('{ "audioFile": "precious.mp3", oops')
    expect(parseSidecar(await readFile(target, 'utf8')).sidecar.audioFile).toBe('new.mp3')
    expect(await listing()).toEqual(['song.practice.json', 'song.practice.json.bak'])
  })

  it('overwrites an older .bak', async () => {
    await writeFile(target + '.bak', 'ancient')
    await writeFile(target, 'not json')
    await writeSidecarSafe(target, defaultSidecar())
    expect(await readFile(target + '.bak', 'utf8')).toBe('not json')
  })

  it('leaves no temp files behind after a write', async () => {
    await writeSidecarSafe(target, defaultSidecar())
    await writeSidecarSafe(target, withAudio('b.mp3'))
    expect((await listing()).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('removes its temp file and keeps the old sidecar when the rename fails', async () => {
    await writeFile(target, serializeSidecar(withAudio('old.mp3')))
    vi.mocked(fsPromises.rename).mockRejectedValueOnce(new Error('disk says no'))
    await expect(writeSidecarSafe(target, withAudio('new.mp3'))).rejects.toThrow('disk says no')
    expect(parseSidecar(await readFile(target, 'utf8')).sidecar.audioFile).toBe('old.mp3')
    expect(await listing()).toEqual(['song.practice.json'])
  })

  it('fails when the folder is missing, rather than creating it', async () => {
    await expect(writeSidecarSafe(path.join(dir, 'nope', 'song.practice.json'), defaultSidecar())).rejects.toThrow()
    expect(await listing()).toEqual([])
  })

  it('refuses to write anything but a .practice.json file', async () => {
    const gp = path.join(dir, 'song.gp5')
    await writeFile(gp, 'tab bytes')
    await expect(writeSidecarSafe(gp, defaultSidecar())).rejects.toThrow('Not a sidecar file')
    expect(await readFile(gp, 'utf8')).toBe('tab bytes')
  })

  it('does not touch sibling folders', async () => {
    await mkdir(path.join(dir, 'other'))
    await writeSidecarSafe(target, defaultSidecar())
    expect(await readdir(path.join(dir, 'other'))).toEqual([])
  })
})
