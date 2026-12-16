// App shell: one root element, one screen at a time.
import './styles.css'
import { renderLibrary } from './library-view'
import { renderSong } from './song-view'
import { renderSync } from './sync-view'

type Cleanup = () => void | Promise<void>

const root = document.getElementById('app') as HTMLElement
const nothingToClean: Cleanup = () => {}
const CLOSE_TIMEOUT_MS = 2000

// Screens change one after another: the old one is cleaned up, its last save included, before the new one
// reads anything from disk.
let current: Promise<Cleanup> = Promise.resolve(nothingToClean)
let needsCleanup = false

function show(render: () => Cleanup | Promise<Cleanup>): void {
  current = current
    .then((cleanup) => cleanup())
    .catch((error: unknown) => console.error('Leaving the screen failed', error))
    .then(render)
    .catch((error: unknown) => {
      console.error('Showing the screen failed', error)
      return nothingToClean
    })
    .then((cleanup) => {
      needsCleanup = cleanup !== nothingToClean
      return cleanup
    })
}

// Closing the window, or reloading it, leaves the open screen first, so that its last changes are saved. A save
// that hangs or fails must not keep the window open.
let leaving = false
let mayClose = false
window.addEventListener('beforeunload', (event) => {
  if (mayClose || (!needsCleanup && !leaving)) return
  event.preventDefault()
  if (leaving) return
  leaving = true
  show(() => nothingToClean)
  const timeout = new Promise((resolve) => setTimeout(resolve, CLOSE_TIMEOUT_MS))
  void Promise.race([current, timeout]).then(() => {
    mayClose = true
    setTimeout(() => window.close()) // Chromium ignores close() while this event is still being handled
  })
})

export function showLibrary(): void {
  show(() => {
    void renderLibrary(root, showSong)
    return nothingToClean
  })
}

export function showSong(gpPath: string): void {
  show(() => renderSong(root, gpPath, showLibrary, () => showSync(gpPath)))
}

export function showSync(gpPath: string): void {
  show(() => renderSync(root, gpPath, () => showSong(gpPath)))
}

showLibrary()
