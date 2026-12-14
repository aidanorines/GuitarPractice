// Decides whether an IPC message comes from our own renderer page.

/** True for pages of the packaged renderer (app://renderer/) and, in dev, the Vite dev server origin. */
export function isTrustedRendererUrl(url: string, devServerUrl: string | undefined): boolean {
  const parsed = parseUrl(url)
  if (parsed === null) return false
  if (parsed.protocol === 'app:') return parsed.host === 'renderer' && parsed.username === '' && parsed.password === ''
  const dev = devServerUrl ? parseUrl(devServerUrl) : null
  return dev !== null && parsed.origin === dev.origin
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}
