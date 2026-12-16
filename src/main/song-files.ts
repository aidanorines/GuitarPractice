// Song file operations behind the IPC handlers. Plain functions over (library root, paths) so they
// run, and are tested, without Electron. Every renderer-supplied path (typed `unknown`) is checked
// before any disk access.

import { randomBytes } from 'node:crypto'
import { copyFile, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { PickedAudio, SongFiles } from '../shared/api'
import { AUDIO_EXTENSIONS } from '../shared/formats'
import { defaultSidecar, parseSidecar, serializeSidecar, type Sidecar } from '../shared/sidecar'
import { locateAudio } from './library'
import { assertInside, isInside, resolveGpPath, SIDECAR_SUFFIX, sidecarPathFor } from './paths'

export async function loadSong(root: string, gpPath: unknown): Promise<SongFiles> {
  const gp = resolveGpPath(root, gpPath)
  const { sidecar, corrupt } = await readSidecarFile(sidecarPathFor(gp))
  // A hand-edited sidecar can name any file. locateAudio never touches one outside the library,
  // and the check below keeps the read honest if that ever changes.
  const audioPath = await locateAudio(root, gp, sidecar)
  const found = audioPath !== null && isInside(root, audioPath)
  return {
    audio: found ? await readFile(audioPath) : null,
    audioFile: found ? audioFileFor(gp, audioPath) : null,
    gp: await readFile(gp),
    sidecar,
    corrupt
  }
}

/** How a sidecar names an audio file: relative to its own folder, with forward slashes. */
function audioFileFor(gp: string, audioPath: string): string {
  return path.relative(path.dirname(gp), audioPath).split(path.sep).join('/')
}

/** Saves a sidecar sent by the renderer. The data is untrusted, so it is normalised before writing. */
export async function saveSidecarFor(root: string, gpPath: unknown, data: unknown): Promise<void> {
  const gp = resolveGpPath(root, gpPath)
  const { sidecar, corrupt } = parseSidecar(JSON.stringify(data))
  if (corrupt) throw new Error('Invalid sidecar data') // never replace a good sidecar with defaults
  if (sidecar.audioFile !== null) assertInside(root, path.resolve(path.dirname(gp), sidecar.audioFile))
  await writeSidecarSafe(sidecarPathFor(gp), sidecar)
}

export type AttachResult = PickedAudio | { rejected: 'outside-library' | 'not-audio' }

/**
 * Points the song at an audio file the user picked and saves that. Stored sync points are kept, even if
 * they were made for another file. Says why if the pick was refused: that is the user's mistake, not an
 * error, so it is reported rather than thrown.
 */
export async function attachAudio(root: string, gpPath: unknown, pickedPath: string): Promise<AttachResult> {
  const gp = resolveGpPath(root, gpPath)
  if (!isInside(root, pickedPath)) return { rejected: 'outside-library' }
  if (!AUDIO_EXTENSIONS.includes(path.extname(pickedPath).toLowerCase())) return { rejected: 'not-audio' }

  const sidecarPath = sidecarPathFor(gp)
  const { sidecar } = await readSidecarFile(sidecarPath)
  const before = sidecar.audioFile
    ? path.resolve(path.dirname(gp), sidecar.audioFile)
    : await locateAudio(root, gp, sidecar)
  const sameFile = before !== null && path.relative(before, pickedPath) === '' // ignores case on Windows
  const audioFile = audioFileFor(gp, pickedPath)
  await writeSidecarSafe(sidecarPath, { ...sidecar, audioFile })
  return { audioFile, syncFromOtherFile: sidecar.syncPoints.length > 0 && !sameFile }
}

/**
 * Writes a sidecar without ever leaving a half-written file: temp file, then rename. A corrupt file
 * that is about to be replaced is first copied to `<path>.bak` so the user can recover it by hand.
 */
export async function writeSidecarSafe(sidecarPath: string, s: Sidecar): Promise<void> {
  if (!sidecarPath.endsWith(SIDECAR_SUFFIX)) throw new Error('Not a sidecar file')

  const existing = await readTextIfExists(sidecarPath)
  if (existing !== null && parseSidecar(existing).corrupt) await copyFile(sidecarPath, sidecarPath + '.bak')

  const temp = `${sidecarPath}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, serializeSidecar(s), 'utf8')
    await rename(temp, sidecarPath)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

async function readSidecarFile(sidecarPath: string): Promise<{ sidecar: Sidecar; corrupt: boolean }> {
  const text = await readTextIfExists(sidecarPath)
  return text === null ? { sidecar: defaultSidecar(), corrupt: false } : parseSidecar(text)
}

async function readTextIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
