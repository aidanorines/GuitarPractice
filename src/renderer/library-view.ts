// The library screen: folder bar, search and the list of songs. All text goes in with
// textContent: titles and file names come from files on disk and are untrusted.

import type { SongEntry, SongStatus } from '../shared/songs'

const BADGES: Record<SongStatus, string> = {
  synced: 'Synced',
  'audio-not-synced': 'Audio, not synced',
  'tab-only': 'Tab only',
  unreadable: "Can't open"
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function fileName(gpPath: string): string {
  return gpPath.split(/[\\/]/).pop() ?? gpPath
}

function displayTitle(song: SongEntry): string {
  return song.title || fileName(song.gpPath)
}

function metaLine(song: SongEntry): string {
  // alphaTab names tunings like "Guitar Standard Tuning"; the prefix is noise in a list.
  const tuning = song.tuning.replace(/^Guitar /, '')
  return [song.artist, tuning].filter(Boolean).join(' · ')
}

function matches(song: SongEntry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [song.title, song.artist, fileName(song.gpPath)].some((s) => s.toLowerCase().includes(q))
}

function songRow(song: SongEntry, onOpen: (gpPath: string) => void): HTMLElement {
  // A real button, so Enter and Space open it from the keyboard.
  const row = el('button', 'song-row')
  row.type = 'button'
  const text = el('span', 'song-text')
  text.append(el('span', 'song-title', displayTitle(song)), el('span', 'song-meta', metaLine(song)))
  row.append(text, el('span', `badge badge-${song.status}`, BADGES[song.status]))
  row.addEventListener('click', () => onOpen(song.gpPath))
  return row
}

export async function renderLibrary(root: HTMLElement, onOpen: (gpPath: string) => void): Promise<void> {
  // Own container: if the caller swaps screens while a scan is pending, the late result lands
  // in this detached node instead of overwriting the new screen.
  const view = el('div', 'library')
  root.replaceChildren(view)

  function chooseButton(): HTMLButtonElement {
    const btn = el('button', 'button', 'Choose folder')
    btn.type = 'button'
    btn.addEventListener('click', () => void chooseFolder())
    return btn
  }

  function panel(message: string, detail?: string, ...actions: HTMLElement[]): void {
    const box = el('div', 'panel')
    box.append(el('p', 'panel-message', message))
    if (detail) box.append(el('p', 'panel-detail', detail))
    if (actions.length) box.append(...actions)
    view.replaceChildren(box)
  }

  function showError(err: unknown): void {
    const retry = el('button', 'button', 'Retry')
    retry.type = 'button'
    retry.addEventListener('click', () => void load())
    panel('Something went wrong', err instanceof Error ? err.message : String(err), retry, chooseButton())
  }

  function showSongs(rootPath: string, songs: SongEntry[]): void {
    const sorted = [...songs].sort((a, b) =>
      displayTitle(a).localeCompare(displayTitle(b), undefined, { sensitivity: 'base' })
    )

    const bar = el('div', 'topbar')
    const search = el('input', 'search')
    search.type = 'search'
    search.placeholder = 'Search title, artist or file'
    search.setAttribute('aria-label', 'Search songs')
    bar.append(el('span', 'folder-path', rootPath), chooseButton(), search)

    const list = el('div', 'song-list')
    const renderList = (): void => {
      const shown = sorted.filter((s) => matches(s, search.value))
      if (sorted.length === 0) {
        list.replaceChildren(el('p', 'empty', 'No Guitar Pro files in this folder'))
      } else if (shown.length === 0) {
        list.replaceChildren(el('p', 'empty', 'No matches'))
      } else {
        list.replaceChildren(...shown.map((s) => songRow(s, onOpen)))
      }
    }
    search.addEventListener('input', renderList)
    renderList()
    view.replaceChildren(bar, list)
  }

  async function load(): Promise<void> {
    view.replaceChildren(el('p', 'empty', 'Scanning…'))
    try {
      const rootPath = await window.api.getLibraryRoot()
      if (rootPath === null) {
        panel('Choose the folder that holds your Guitar Pro files', undefined, chooseButton())
        return
      }
      const result = await window.api.scanLibrary()
      if (!result.ok) {
        panel("Can't find this folder", rootPath, chooseButton())
        return
      }
      showSongs(rootPath, result.songs)
    } catch (err) {
      showError(err)
    }
  }

  async function chooseFolder(): Promise<void> {
    try {
      if ((await window.api.chooseLibraryRoot()) === null) return
    } catch (err) {
      showError(err)
      return
    }
    await load()
  }

  await load()
}
