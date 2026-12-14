import { app, BrowserWindow, dialog, ipcMain, net, protocol, type FileFilter } from 'electron'
import { readFile } from 'node:fs/promises'
import { basename, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AUDIO_EXTENSIONS, GP_EXTENSIONS } from '../shared/formats'

// The packaged renderer is served from app://renderer/ instead of file://.
// alphaTab needs fetch/XHR, module workers and an audio worklet, and none of those
// work reliably from a file:// origin. A standard, secure scheme behaves like https.
const APP_SCHEME = 'app'
const RENDERER_ROOT = join(__dirname, '../renderer')

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

const withoutDot = (ext: string): string => ext.slice(1)

const FILE_FILTERS: Record<'gp' | 'audio', FileFilter[]> = {
  gp: [{ name: 'Guitar Pro', extensions: GP_EXTENSIONS.map(withoutDot) }],
  audio: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS.map(withoutDot) }]
}

type FileKind = keyof typeof FILE_FILTERS

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    const { pathname } = new URL(request.url)
    const filePath = normalize(join(RENDERER_ROOT, decodeURIComponent(pathname)))
    if (!filePath.startsWith(RENDERER_ROOT + sep)) {
      return new Response('Forbidden', { status: 403 })
    }
    return net.fetch(pathToFileURL(filePath).toString())
  })
}

function registerIpc(): void {
  ipcMain.handle('file:open', async (event, kind: FileKind) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || !(kind in FILE_FILTERS)) return null
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: FILE_FILTERS[kind]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const path = result.filePaths[0]
    return { name: basename(path), data: await readFile(path) }
  })
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 850,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadURL(`${APP_SCHEME}://renderer/index.html`)
  }
}

app.whenReady().then(() => {
  registerAppProtocol()
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
