// App settings, stored as JSON in the user-data folder. A missing or corrupt file means defaults.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

export interface Settings {
  libraryRoot: string | null
}

export async function loadSettings(file: string): Promise<Settings> {
  try {
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (
      typeof raw === 'object' &&
      raw !== null &&
      'libraryRoot' in raw &&
      typeof raw.libraryRoot === 'string' &&
      path.isAbsolute(raw.libraryRoot) // a relative folder would resolve against whatever the working directory is
    ) {
      return { libraryRoot: raw.libraryRoot }
    }
  } catch {
    // missing or corrupt: fall through to the defaults
  }
  return { libraryRoot: null }
}

/** Writes to a temp file and renames it over the target, so a crash never leaves half a file. */
export async function saveSettings(file: string, settings: Settings): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, JSON.stringify(settings, null, 2), 'utf8')
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}
