// Path guard. Every path that arrives from the renderer is checked here before main touches the disk.

import path from 'node:path'
import { GP_EXTENSIONS } from '../shared/formats'

export const SIDECAR_SUFFIX = '.practice.json'

const OUTSIDE_MESSAGE = 'Path is outside the library folder'

/** True if `p` is strictly below `root` (the root itself is not inside). Case-insensitive on Windows. */
export function isInside(root: string, p: string): boolean {
  const relative = path.relative(comparable(root), comparable(p))
  if (relative === '' || path.isAbsolute(relative)) return false // same folder, or another drive
  return relative !== '..' && !relative.startsWith('..' + path.sep)
}

function comparable(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Throws unless `p` is inside `root`. Returns the resolved path. */
export function assertInside(root: string, p: unknown): string {
  if (typeof p !== 'string' || !isInside(root, p)) throw new Error(OUTSIDE_MESSAGE)
  return path.resolve(p)
}

/** Validates a Guitar Pro path from the renderer: inside the library and a known tab extension. */
export function resolveGpPath(root: string, gpPath: unknown): string {
  const resolved = assertInside(root, gpPath)
  if (!GP_EXTENSIONS.includes(path.extname(resolved).toLowerCase())) throw new Error('Not a Guitar Pro file')
  return resolved
}

/** `<folder>/<name>.practice.json` for the tab `<folder>/<name>.<ext>`. */
export function sidecarPathFor(gpPath: string): string {
  const stem = path.basename(gpPath, path.extname(gpPath))
  return path.join(path.dirname(gpPath), stem + SIDECAR_SUFFIX)
}
