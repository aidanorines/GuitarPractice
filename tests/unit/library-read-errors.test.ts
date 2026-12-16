import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Pass-through spies: the real calls run unless a test makes one fail.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, readFile: vi.fn(actual.readFile), readdir: vi.fn(actual.readdir) }
})

import * as alphaTab from '@coderline/alphatab'
import * as fsPromises from 'node:fs/promises'
import { scanLibrary } from '../../src/main/library'

let root: string
let cacheFile: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'read-errors-'))
  cacheFile = path.join(root, '.cache', 'library-cache.json')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/** The next call of `spy` for `target` fails. Other calls run as usual. */
function failOnce(spy: typeof fsPromises.readFile | typeof fsPromises.readdir, target: string): void {
  const mock = vi.mocked(spy as (...args: unknown[]) => Promise<unknown>)
  const real = mock.getMockImplementation()!
  mock.mockImplementation((...args) => {
    if (args[0] !== target) return real(...args)
    mock.mockImplementation(real)
    return Promise.reject(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }))
  })
}

it('tries a tab again after it could not be read', async () => {
  const gp = path.join(root, 'Song.gp')
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex('\\title "Song"\n.\n3.3.4*4')
  await writeFile(gp, new alphaTab.exporter.Gp7Exporter().export(score))
  failOnce(fsPromises.readFile, gp)
  const statuses = []
  for (let i = 0; i < 2; i++) {
    const result = await scanLibrary(root, cacheFile)
    statuses.push(result.ok && result.songs.map((song) => song.status))
  }
  expect(statuses).toEqual([['unreadable'], ['tab-only']])
})

it('fails if the library folder itself cannot be read', async () => {
  failOnce(fsPromises.readdir, root)
  await expect(scanLibrary(root, cacheFile)).rejects.toThrow('EBUSY')
})

it('skips a subfolder that cannot be read', async () => {
  await mkdir(path.join(root, 'locked'))
  await writeFile(path.join(root, 'locked', 'a.gp'), 'x')
  await writeFile(path.join(root, 'b.gp'), 'x')
  failOnce(fsPromises.readdir, path.join(root, 'locked'))
  const result = await scanLibrary(root, cacheFile)
  expect(result.ok && result.songs.map((song) => path.basename(song.gpPath))).toEqual(['b.gp'])
})
