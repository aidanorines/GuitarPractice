// Song file operations behind the IPC handlers. Plain functions over (library root, paths) so they
// run, and are tested, without Electron. Every renderer-supplied path (typed `unknown`) is checked
// before any disk access.

import { randomBytes } from 'node:crypto'
import { copyFile, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AUDIO_EXTENSIONS } from '../shared/formats'
import { defaultSidecar, parseSidecar, serializeSidecar, type Sidecar } from '../shared/sidecar'
import { locateAudio } from './library'
import { assertInside, isInside, resolveGpPath, SIDECAR_SUFFIX, sidecarPathFor } from './paths'

export interface LoadedSong {
  gp: Uint8Array
  audio: Uint8Array | null
  sidecar: Sidecar
  corrupt: boolean
}

export async function loadSong(root: string, gpPath: unknown): Promise<LoadedSong> {
  const gp = resolveGpPath(root, gpPath)
  const { sidecar, corrupt } = await readSidecarFile(sidecarPathFor(gp))
  // A hand-edited sidecar can name any file. locateAudio never touches one outside the library,
  // and the check below keeps the read honest if that ever changes.
  const audioPath = await locateAudio(root, gp, sidecar)
  const audio = audioPath !== null && isInside(root, audioPath) ? await readFile(audioPath) : null
  return { gp: await readFile(gp), audio, sidecar, corrupt }
}

/** Saves a sidecar sent by the renderer. The data is untrusted, so it is normalised before writing. */
export async function saveSidecarFor(root: string, gpPath: unknown, data: unknown): Promise<void> {
  const gp = resolveGpPath(root, gpPath)
  const { sidecar, corrupt } = parseSidecar(JSON.stringify(data))
  if (corrupt) throw new Error('Invalid sidecar data') // never replace a good sidecar with defaults
  if (sidecar.audioFile !== null) assertInside(root, path.resolve(path.dirname(gp), sidecar.audioFile))
  await writeSidecarSafe(sidecarPathFor(gp), sidecar)
}

export type AttachResult = { audioFile: string } | { rejected: 'outside-library' | 'not-audio' }

/**
 * Points the song at an audio file the user picked and saves that. Returns the stored path
 * (relative to the sidecar, forward slashes), or says why the pick was refused. A refused pick is
 * the user's mistake, not an error, so it is reported rather than thrown.
 */
export async function attachAudio(root: string, gpPath: unknown, pickedPath: string): Promise<AttachResult> {
  const gp = resolveGpPath(root, gpPath)
  if (!isInside(root, pickedPath)) return { rejected: 'outside-library' }
  if (!AUDIO_EXTENSIONS.includes(path.extname(pickedPath).toLowerCase())) return { rejected: 'not-audio' }

  const sidecarPath = sidecarPathFor(gp)
  const { sidecar } = await readSidecarFile(sidecarPath)
  const audioFile = path.relative(path.dirname(sidecarPath), pickedPath).split(path.sep).join('/')
  await writeSidecarSafe(sidecarPath, { ...sidecar, audioFile })
  return { audioFile }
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
