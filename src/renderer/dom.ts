// DOM helpers shared by the screens. Text always goes in as textContent: titles, track names and file
// names come from files on disk and are untrusted.

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function button(text: string, onClick: () => void, className = 'button'): HTMLButtonElement {
  const node = el('button', className, text)
  node.type = 'button'
  node.addEventListener('click', onClick)
  return node
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Stands in for a screen that has nothing to show. */
export function messagePanel(message: string, detail: string, onBack: () => void): HTMLElement {
  const box = el('div', 'panel')
  box.append(el('p', 'panel-message', message), el('p', 'panel-detail', detail), button('Back', onBack))
  return box
}
