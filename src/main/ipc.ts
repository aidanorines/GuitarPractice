// IPC handlers: the only door between the renderer and the disk. Every handler first checks who is
// asking, then validates any path against the saved library folder (see paths.ts and song-files.ts).

import { app, dialog, ipcMain, type BrowserWindow, type FileFilter, type IpcMainInvokeEvent } from 'electron'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { AUDIO_EXTENSIONS, GP_EXTENSIONS } from '../shared/formats'
import { scanLibrary } from './library'
import { resolveGpPath } from './paths'
import { isTrustedRendererUrl } from './sender'
import { loadSettings, saveSettings } from './settings'
import { attachAudio, loadSong, saveSidecarFor } from './song-files'

// The renderer reaches the Vite dev server only when running unpackaged.
const devServerUrl = (): string | undefined => (app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'])

const withoutDot = (ext: string): string => ext.slice(1)

const FILE_FILTERS: Record<'gp' | 'audio', FileFilter[]> = {
  gp: [{ name: 'Guitar Pro', extensions: GP_EXTENSIONS.map(withoutDot) }],
  audio: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS.map(withoutDot) }]
}

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  const settingsFile = (): string => path.join(app.getPath('userData'), 'settings.json')
  const cacheFile = (): string => path.join(app.getPath('userData'), 'library-cache.json')

  /** Rejects any caller that is not the main window's top frame showing our own renderer page. */
  function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
    const window = getWindow()
    const frame = event.senderFrame
    const trusted =
      window !== null &&
      event.sender === window.webContents &&
      frame !== null &&
      frame.parent === null &&
      isTrustedRendererUrl(frame.url, devServerUrl())
    if (!trusted) throw new Error('Untrusted IPC sender')
    return window
  }

  function handle(channel: string, fn: (window: BrowserWindow, ...args: unknown[]) => unknown): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => fn(trustedWindow(event), ...args))
  }

  async function libraryRoot(): Promise<string> {
    const { libraryRoot: root } = await loadSettings(settingsFile())
    if (root === null) throw new Error('No library folder chosen')
    return root
  }

  handle('library:getRoot', async () => (await loadSettings(settingsFile())).libraryRoot)

  handle('library:chooseRoot', async (window) => {
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null
    const root = result.filePaths[0]
    await saveSettings(settingsFile(), { libraryRoot: root })
    return root
  })

  handle('library:scan', async () => {
    const { libraryRoot: root } = await loadSettings(settingsFile())
    if (root === null) return { ok: false, reason: 'missing-folder' }
    return scanLibrary(root, cacheFile())
  })

  handle('song:read', async (_window, gpPath) => loadSong(await libraryRoot(), gpPath))

  handle('song:saveSidecar', async (_window, gpPath, sidecar) => saveSidecarFor(await libraryRoot(), gpPath, sidecar))

  handle('song:chooseAudio', async (window, gpPath) => {
    const root = await libraryRoot()
    const folder = path.dirname(resolveGpPath(root, gpPath))
    const result = await dialog.showOpenDialog(window, {
      defaultPath: folder,
      properties: ['openFile'],
      filters: FILE_FILTERS.audio
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const attached = await attachAudio(root, gpPath, result.filePaths[0])
    if ('audioFile' in attached) return attached.audioFile
    await dialog.showMessageBox(window, {
      type: 'info',
      message:
        attached.rejected === 'outside-library'
          ? 'Put the audio file inside your library folder'
          : 'That is not an audio file',
      detail:
        attached.rejected === 'outside-library'
          ? `Pick a file under ${root}, or copy the recording there first.`
          : `Pick one of: ${AUDIO_EXTENSIONS.join(' ')}`
    })
    return null
  })

  // Spike bench only (src/renderer/spike.ts). Removed together with the bench.
  handle('file:open', async (window, kind) => {
    if (kind !== 'gp' && kind !== 'audio') return null
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: FILE_FILTERS[kind] })
    if (result.canceled || result.filePaths.length === 0) return null
    const file = result.filePaths[0]
    return { name: path.basename(file), data: await readFile(file) }
  })
}
