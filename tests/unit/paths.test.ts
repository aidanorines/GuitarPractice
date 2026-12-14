import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isInside, resolveGpPath, sidecarPathFor } from '../../src/main/paths'

describe.runIf(process.platform === 'win32')('isInside (Windows paths)', () => {
  it('accepts a file below the root', () => {
    expect(isInside('C:\\Lib', 'C:\\Lib\\a\\b.gp')).toBe(true)
  })
  it('rejects a path that climbs out with ..', () => {
    expect(isInside('C:\\Lib', 'C:\\Lib\\..\\x.gp')).toBe(false)
  })
  it('rejects a sibling folder that merely starts with the root name', () => {
    expect(isInside('C:\\Lib', 'C:\\Library2\\x.gp')).toBe(false)
  })
  it('ignores case, as the file system does', () => {
    expect(isInside('C:\\Lib', 'c:\\lib\\A.gp')).toBe(true)
  })
  it('rejects another drive', () => {
    expect(isInside('C:\\Lib', 'D:\\Lib\\a.gp')).toBe(false)
  })
})

describe('isInside', () => {
  const root = path.resolve('lib-root')

  it('accepts nested files and normalises .. that stays inside', () => {
    expect(isInside(root, path.join(root, 'a', 'b.gp'))).toBe(true)
    expect(isInside(root, path.join(root, 'a', '..', 'b.gp'))).toBe(true)
  })
  it('rejects the root itself, its parent and a lookalike sibling', () => {
    expect(isInside(root, root)).toBe(false)
    expect(isInside(root, path.dirname(root))).toBe(false)
    expect(isInside(root, root + '2')).toBe(false)
  })
  it('rejects .. escapes', () => {
    expect(isInside(root, path.join(root, '..', 'x.gp'))).toBe(false)
    expect(isInside(root, path.join(root, 'a', '..', '..', 'x.gp'))).toBe(false)
  })
  it('does not mistake a name that starts with two dots for an escape', () => {
    expect(isInside(root, path.join(root, '..notes', 'a.gp'))).toBe(true)
  })
  it('resolves a relative root and a relative path the same way', () => {
    expect(isInside('lib-root', path.join('lib-root', 'a.gp'))).toBe(true)
  })
})

describe('resolveGpPath', () => {
  let root: string
  let outside: string

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'gp-root-'))
    outside = await mkdtemp(path.join(tmpdir(), 'gp-outside-'))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  it('returns the resolved path of a guitar pro file inside the root', () => {
    const p = path.join(root, 'sub', '..', 'song.gp5')
    expect(resolveGpPath(root, p)).toBe(path.join(root, 'song.gp5'))
  })
  it('accepts every guitar pro extension, in any case', () => {
    for (const name of ['a.gp', 'a.gp3', 'a.gp4', 'a.gp5', 'a.gpx', 'A.GP5']) {
      expect(resolveGpPath(root, path.join(root, name))).toBe(path.join(root, name))
    }
  })
  it('rejects a .. path that leaves the root', () => {
    expect(() => resolveGpPath(root, path.join(root, '..', 'song.gp'))).toThrow('Path is outside the library folder')
  })
  it('rejects an absolute path outside the root', () => {
    expect(() => resolveGpPath(root, path.join(outside, 'song.gp'))).toThrow('Path is outside the library folder')
  })
  it('rejects a file that is not a guitar pro file', () => {
    for (const name of ['notes.txt', 'song.gp.txt', 'song.mp3', 'song.practice.json', 'song']) {
      expect(() => resolveGpPath(root, path.join(root, name))).toThrow('Not a Guitar Pro file')
    }
  })
  it('rejects a stream suffix, which would address an alternate data stream of the file', () => {
    expect(() => resolveGpPath(root, path.join(root, 'Song.gp5:x.gp5'))).toThrow('Invalid path')
    expect(() => resolveGpPath(root, path.join(root, 'Song.gp5:x:$DATA.gp5'))).toThrow('Invalid path')
    expect(() => resolveGpPath(root, path.join(root, 'sub:dir', 'Song.gp5'))).toThrow('Invalid path')
  })
  it('rejects anything but a string', () => {
    expect(() => resolveGpPath(root, 42 as unknown as string)).toThrow('Path is outside the library folder')
    expect(() => resolveGpPath(root, undefined as unknown as string)).toThrow('Path is outside the library folder')
  })
})

describe('sidecarPathFor', () => {
  it('sits next to the tab, named after it', () => {
    const gp = path.join('lib', 'Band', 'Song.gp5')
    expect(sidecarPathFor(gp)).toBe(path.join('lib', 'Band', 'Song.practice.json'))
  })
})
