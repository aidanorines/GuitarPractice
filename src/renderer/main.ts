// App shell: one root element, one screen at a time.
import './styles.css'
import { button, el, fileName } from './dom'
import { renderLibrary } from './library-view'
import { renderSong } from './song-view'

type Cleanup = () => void | Promise<void>

const root = document.getElementById('app') as HTMLElement
const nothingToClean: Cleanup = () => {}

// Screens change one after another: the old one is cleaned up, its last save included, before the new one
// reads anything from disk.
let current: Promise<Cleanup> = Promise.resolve(nothingToClean)

function show(render: () => Cleanup | Promise<Cleanup>): void {
  current = current
    .then((cleanup) => cleanup())
    .catch((error: unknown) => console.error('Leaving the screen failed', error))
    .then(render)
    .catch((error: unknown) => {
      console.error('Showing the screen failed', error)
      return nothingToClean
    })
}

export function showLibrary(): void {
  show(() => {
    void renderLibrary(root, showSong)
    return nothingToClean
  })
}

export function showSong(gpPath: string): void {
  show(() => renderSong(root, gpPath, showLibrary, () => showSync(gpPath)))
}

// Task 7 replaces this placeholder with the sync screen.
export function showSync(gpPath: string): void {
  show(() => {
    root.replaceChildren(el('p', undefined, fileName(gpPath)), el('p', undefined, 'Coming soon'), button('Back', () => showSong(gpPath)))
    return nothingToClean
  })
}

showLibrary()
