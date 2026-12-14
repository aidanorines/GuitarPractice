// Library scan (main process): walks the library folder for Guitar Pro files, pairs each with
// its audio, reads title/artist/tuning and works out each song's sync status.

import * as alphaTab from '@coderline/alphatab'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AUDIO_EXTENSIONS, GP_EXTENSIONS } from '../shared/formats'
import { parseSidecar, type Sidecar } from '../shared/sidecar'
import type { ScanResult, SongEntry, SongStatus } from '../shared/songs'
import { isInside, sidecarPathFor } from './paths'

export type { ScanResult, SongEntry, SongStatus }

const CACHE_VERSION = 1

/**
 * Picks the audio file for a song: the sidecar's audioFile if it exists, else a same-name audio
 * file next to the tab, else null. `existing` holds the files known to exist, as absolute paths
 * in `path.resolve` form. The sidecar's audioFile is resolved against the tab's folder.
 */
export function findAudio(gpPath: string, sidecar: Sidecar | null, existing: Set<string>): string | null {
  const dir = path.dirname(gpPath)
  if (sidecar?.audioFile) {
    const chosen = path.resolve(dir, sidecar.audioFile)
    if (existing.has(chosen)) return chosen
  }
  const stem = path.basename(gpPath, path.extname(gpPath))
  for (const ext of AUDIO_EXTENSIONS) {
    // Try the upper-case spelling too: `existing` comes from a directory listing, which is case-exact.
    for (const spelling of [ext, ext.toUpperCase()]) {
      const candidate = path.resolve(dir, stem + spelling)
      if (existing.has(candidate)) return candidate
    }
  }
  return null
}

/**
 * Finds one song's audio by checking the candidate files directly, for callers that have no folder
 * listing. Only candidates inside `root` are ever touched: a sidecar can be hand-edited to name a
 * network share or device path, and merely checking whether that exists would contact it.
 */
export async function locateAudio(root: string, gpPath: string, sidecar: Sidecar | null): Promise<string | null> {
  const dir = path.dirname(gpPath)
  const stem = path.basename(gpPath, path.extname(gpPath))
  const candidates = AUDIO_EXTENSIONS.flatMap((ext) =>
    [ext, ext.toUpperCase()].map((spelling) => path.resolve(dir, stem + spelling))
  )
  if (sidecar?.audioFile) candidates.push(path.resolve(dir, sidecar.audioFile))
  const existing = new Set<string>()
  for (const candidate of candidates) {
    if (isInside(root, candidate) && (await isFile(candidate))) existing.add(candidate)
  }
  return findAudio(gpPath, sidecar, existing)
}

/** 'unreadable' is not computed here: scanLibrary sets it when the tab fails to load. */
export function songStatus(audioPath: string | null, syncPointCount: number, embeddedSynced: boolean): SongStatus {
  if (embeddedSynced) return 'synced'
  if (audioPath === null) return 'tab-only'
  return syncPointCount > 0 ? 'synced' : 'audio-not-synced'
}

interface SongMeta {
  mtimeMs: number
  title: string
  artist: string
  tuning: string
  embeddedSynced: boolean
  unreadable: boolean
}

type MetaCache = Map<string, SongMeta>

export async function scanLibrary(root: string, cacheFile: string): Promise<ScanResult> {
  if (!(await isDirectory(root))) return { ok: false, reason: 'missing-folder' }

  const oldCache = await loadCache(cacheFile)
  const newCache: MetaCache = new Map()
  const songs: SongEntry[] = []
  let parsedAny = false

  for await (const folder of walk(root)) {
    const folderFiles = new Set(folder.files.map((name) => path.resolve(folder.dir, name)))
    for (const name of folder.files) {
      if (!GP_EXTENSIONS.includes(path.extname(name).toLowerCase())) continue
      const gpPath = path.resolve(folder.dir, name)
      const stem = path.basename(name, path.extname(name))
      const sidecarPath = sidecarPathFor(gpPath)

      const meta = await readMeta(gpPath, oldCache.get(gpPath))
      if (meta === null) continue // vanished mid-scan
      if (meta !== oldCache.get(gpPath)) parsedAny = true
      newCache.set(gpPath, meta)

      const sidecar = await readSidecar(sidecarPath)
      const existing = new Set(folderFiles)
      if (sidecar?.audioFile) {
        // The sidecar may name audio outside this folder, so it is not in the listing. Outside the
        // library it is not checked at all (see locateAudio).
        const chosen = path.resolve(folder.dir, sidecar.audioFile)
        if (isInside(root, chosen) && (await isFile(chosen))) existing.add(chosen)
      }
      const audioPath = findAudio(gpPath, sidecar, existing)

      songs.push({
        gpPath,
        audioPath,
        sidecarPath,
        title: meta.title || stem,
        artist: meta.artist,
        tuning: meta.tuning,
        status: meta.unreadable ? 'unreadable' : songStatus(audioPath, sidecar?.syncPoints.length ?? 0, meta.embeddedSynced)
      })
    }
  }

  // Entries for deleted files are dropped, so a changed key set also means the cache needs a rewrite.
  if (parsedAny || newCache.size !== oldCache.size) await saveCache(cacheFile, newCache)
  songs.sort((a, b) => a.gpPath.localeCompare(b.gpPath))
  return { ok: true, songs }
}

/**
 * Yields every folder under root with the names of its plain files. Hidden folders (leading dot)
 * are skipped, and symlinks and junctions are never followed, so the walk cannot loop or escape.
 */
async function* walk(dir: string): AsyncGenerator<{ dir: string; files: string[] }> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return // unreadable folder: skip it rather than fail the whole scan
  }
  const files: string[] = []
  const subfolders: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isFile()) files.push(entry.name)
    else if (entry.isDirectory()) subfolders.push(entry.name)
  }
  yield { dir, files }
  for (const name of subfolders) yield* walk(path.join(dir, name))
}

/** Returns the cached entry if the file is unchanged, else parses it. Null if the file is gone. */
async function readMeta(gpPath: string, cached: SongMeta | undefined): Promise<SongMeta | null> {
  let mtimeMs: number
  try {
    mtimeMs = (await stat(gpPath)).mtimeMs
  } catch {
    return null
  }
  if (cached && cached.mtimeMs === mtimeMs) return cached

  try {
    const bytes = await readFile(gpPath)
    return { mtimeMs, ...extractMeta(bytes) }
  } catch {
    return { mtimeMs, title: '', artist: '', tuning: '', embeddedSynced: false, unreadable: true }
  }
}

function extractMeta(bytes: Uint8Array): Omit<SongMeta, 'mtimeMs'> {
  const settings = new alphaTab.Settings()
  settings.core.logLevel = alphaTab.LogLevel.None // a broken file is reported through its status, not the console
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings)
  return {
    title: score.title.trim(),
    artist: score.artist.trim(),
    tuning: tuningName(score),
    embeddedSynced:
      score.backingTrack !== undefined && score.masterBars.some((bar) => (bar.syncPoints?.length ?? 0) > 0),
    unreadable: false
  }
}

function tuningName(score: alphaTab.model.Score): string {
  const staff = score.tracks[0]?.staves[0]
  if (!staff || !staff.isStringed) return ''
  return staff.tuningName || alphaTab.model.Tuning.findTuning(staff.tuning)?.name || ''
}

async function readSidecar(sidecarPath: string): Promise<Sidecar | null> {
  let text: string
  try {
    text = await readFile(sidecarPath, 'utf8')
  } catch {
    return null // no sidecar yet
  }
  return parseSidecar(text).sidecar // a corrupt sidecar reads as defaults: no audio, no sync points
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

async function loadCache(cacheFile: string): Promise<MetaCache> {
  const cache: MetaCache = new Map()
  try {
    const raw: unknown = JSON.parse(await readFile(cacheFile, 'utf8'))
    if (!isRecord(raw) || raw.version !== CACHE_VERSION || !isRecord(raw.entries)) return cache
    for (const [gpPath, value] of Object.entries(raw.entries)) {
      if (isSongMeta(value)) cache.set(gpPath, value)
    }
  } catch {
    // missing or corrupt cache: start empty
  }
  return cache
}

async function saveCache(cacheFile: string, cache: MetaCache): Promise<void> {
  const body = JSON.stringify({ version: CACHE_VERSION, entries: Object.fromEntries(cache) })
  const temp = cacheFile + '.tmp'
  try {
    await mkdir(path.dirname(cacheFile), { recursive: true })
    await writeFile(temp, body, 'utf8')
    await rename(temp, cacheFile)
  } catch {
    // The cache is only an optimisation; failing to write it must not fail the scan.
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isSongMeta(v: unknown): v is SongMeta {
  return (
    isRecord(v) &&
    typeof v.mtimeMs === 'number' &&
    typeof v.title === 'string' &&
    typeof v.artist === 'string' &&
    typeof v.tuning === 'string' &&
    typeof v.embeddedSynced === 'boolean' &&
    typeof v.unreadable === 'boolean'
  )
}
