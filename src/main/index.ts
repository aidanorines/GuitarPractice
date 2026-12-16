import { app, BrowserWindow, Menu, net, protocol } from 'electron'
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CONTENT_SECURITY_POLICY } from './csp'
import { registerIpc } from './ipc'
import { isInside } from './paths'
import { isTrustedRendererUrl } from './sender'

// The packaged renderer is served from app://renderer/ instead of file://.
// alphaTab needs fetch/XHR, module workers and an audio worklet, and none of those
// work reliably from a file:// origin. A standard, secure scheme behaves like https.
const APP_SCHEME = 'app'
const APP_HOST = 'renderer'
const RENDERER_ROOT = resolve(__dirname, '../renderer')

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

let mainWindow: BrowserWindow | null = null

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 })

    let pathname: string
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    const filePath = resolve(join(RENDERER_ROOT, pathname))
    if (filePath !== RENDERER_ROOT && !isInside(RENDERER_ROOT, filePath)) return new Response('Forbidden', { status: 403 })
    if (!(await isFile(filePath))) return new Response('Not found', { status: 404 }) // also rejects directories
    const response = await net.fetch(pathToFileURL(filePath).toString())
    if (!filePath.endsWith('.html')) return response
    // Fetched headers are read-only, so build a new response around the same body.
    const headers = new Headers(response.headers)
    headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
    return new Response(response.body, { status: response.status, headers })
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
  window.on('closed', () => {
    mainWindow = null
  })
  mainWindow = window

  const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  window.webContents.on('will-navigate', (event) => {
    if (!isTrustedRendererUrl(event.url, devServerUrl)) event.preventDefault()
  })
  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`)
  }
}

// Every save writes the whole practice file, so two running copies would undo each other's changes.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  app.whenReady().then(() => {
    if (app.isPackaged) Menu.setApplicationMenu(null) // the default menu can reload the page
    registerAppProtocol()
    registerIpc(() => mainWindow)
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
} else {
  app.quit()
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
