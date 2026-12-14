import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadSettings, saveSettings } from '../../src/main/settings'

const SONGS = path.resolve('songs-folder')

describe('settings', () => {
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'settings-'))
    file = path.join(dir, 'settings.json')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('defaults to no library folder when the file is missing', async () => {
    expect(await loadSettings(file)).toEqual({ libraryRoot: null })
  })

  it('defaults when the file is corrupt or the wrong shape', async () => {
    for (const text of ['{ broken', '[]', 'null', '{"libraryRoot": 5}', '{}']) {
      await writeFile(file, text)
      expect(await loadSettings(file)).toEqual({ libraryRoot: null })
    }
  })

  it('defaults when the saved folder is not an absolute path', async () => {
    for (const root of ['', 'Songs', '..\\Songs', './songs']) {
      await writeFile(file, JSON.stringify({ libraryRoot: root }))
      expect(await loadSettings(file)).toEqual({ libraryRoot: null })
    }
  })

  it('round-trips the library folder and leaves no temp file', async () => {
    await saveSettings(file, { libraryRoot: SONGS })
    expect(await loadSettings(file)).toEqual({ libraryRoot: SONGS })
    expect(await readdir(dir)).toEqual(['settings.json'])
  })

  it('creates the folder if needed and replaces older settings', async () => {
    const nested = path.join(dir, 'userData', 'settings.json')
    await saveSettings(nested, { libraryRoot: SONGS })
    await saveSettings(nested, { libraryRoot: null })
    expect(JSON.parse(await readFile(nested, 'utf8'))).toEqual({ libraryRoot: null })
  })
})
