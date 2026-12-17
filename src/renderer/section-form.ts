// Asks for the name of a section that is to be saved as a tab of its own.

import { button, el } from './dom'

/** `save` resolves with a message if the section could not be saved, and the form then stays open. */
export function sectionForm(suggestion: string, save: (name: string) => Promise<string | null>): HTMLFormElement {
  const form = el('form', 'sync-bar')
  form.setAttribute('aria-label', 'Save as new tab')
  const name = el('input', 'section-name')
  name.value = suggestion
  name.maxLength = 150
  const label = el('label', 'section-label', 'Name of the new tab')
  label.append(name)
  const problem = el('span')
  problem.setAttribute('role', 'alert')
  const submit = el('button', 'button', 'Save')
  submit.type = 'submit'
  form.append(label, submit, button('Cancel', () => form.remove()), problem)

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    submit.disabled = true // or a second press would find the name taken by the first
    problem.textContent = ''
    void save(name.value.trim()).then((message) => {
      submit.disabled = false
      if (message === null) return form.remove()
      problem.textContent = message
      name.focus()
    })
  })
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation() // it would clear the loop too
    form.remove()
  })
  return form
}

/** Leaves out what Windows does not allow in a file name. */
export function sectionName(song: string, startBar: number, endBar: number): string {
  const bars = startBar === endBar ? `bar ${startBar + 1}` : `bars ${startBar + 1}–${endBar + 1}`
  const clean = song.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 120)
  return clean ? `${clean} – ${bars}` : bars
}
