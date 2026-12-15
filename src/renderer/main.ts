// App shell: one root element, one screen at a time. Each show* clears the root first.
import './styles.css'
import { renderLibrary } from './library-view'

const root = document.getElementById('app') as HTMLElement

function placeholder(gpPath: string): void {
  const name = document.createElement('p')
  name.textContent = gpPath.split(/[\\/]/).pop() ?? gpPath
  const soon = document.createElement('p')
  soon.textContent = 'Coming soon'
  const back = document.createElement('button')
  back.type = 'button'
  back.className = 'button'
  back.textContent = 'Back'
  back.addEventListener('click', showLibrary)
  root.replaceChildren(name, soon, back)
}

// Tasks 6 and 7 replace these two placeholders with the song and sync screens.
export function showSong(gpPath: string): void {
  placeholder(gpPath)
}

export function showSync(gpPath: string): void {
  placeholder(gpPath)
}

export function showLibrary(): void {
  void renderLibrary(root, showSong)
}

showLibrary()
