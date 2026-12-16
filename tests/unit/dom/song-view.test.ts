// @vitest-environment happy-dom
import type { model } from '@coderline/alphatab'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fillSongPanel, type SongPanelActions } from '../../../src/renderer/song-panel'
import { fillTransport, type TransportActions } from '../../../src/renderer/song-transport'
import { renderSong } from '../../../src/renderer/song-view'
import type { Api } from '../../../src/shared/api'
import { defaultSidecar, type PracticeState } from '../../../src/shared/sidecar'

let root: HTMLElement

beforeEach(() => {
  root = document.createElement('div')
  document.body.replaceChildren(root)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function button(label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}

describe('renderSong with a file it cannot open', () => {
  async function open(readSong: Api['readSong']): Promise<{ onBack: ReturnType<typeof vi.fn>; saveSidecar: ReturnType<typeof vi.fn> }> {
    const onBack = vi.fn()
    const saveSidecar = vi.fn()
    window.api = { readSong, saveSidecar } as unknown as Api
    const cleanup = await renderSong(root, 'C:\\Tabs\\Broken.gp', onBack, vi.fn())
    button('Back').click()
    await cleanup()
    return { onBack, saveSidecar }
  }

  it('says so and offers a way back when reading fails', async () => {
    const { onBack } = await open(async () => {
      throw new Error('gone')
    })
    expect(root.textContent).toContain("Can't open this file")
    expect(root.textContent).toContain('Broken.gp')
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('does the same when the bytes are not a score, and never touches the sidecar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // alphaTab logs the parse error
    const gp = new TextEncoder().encode('this is not a guitar pro file')
    const { onBack, saveSidecar } = await open(async () => ({ gp, audio: null, audioFile: null, sidecar: defaultSidecar(), corrupt: false }))
    expect(root.textContent).toContain("Can't open this file")
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(saveSidecar).not.toHaveBeenCalled()
  })
})

describe('fillSongPanel', () => {
  const tracks = [
    { index: 0, name: '<b>Lead</b>' },
    { index: 1, name: '' }
  ] as model.Track[]

  function fill(practice: Partial<PracticeState>): SongPanelActions {
    const actions: SongPanelActions = {
      showTrack: vi.fn(),
      muteTrack: vi.fn(),
      soloTrack: vi.fn(),
      setSpeed: vi.fn(),
      clearLoop: vi.fn(),
      setCountIn: vi.fn()
    }
    fillSongPanel(root, tracks, actions)({ ...defaultSidecar().practice, ...practice })
    return actions
  }

  it('shows the saved state, with bars counted from 1 and names as plain text', () => {
    fill({ speed: 0.75, loop: { startBar: 11, endBar: 15 }, mutedTracks: [1], shownTrack: 0, countIn: true })
    expect(root.textContent).toContain('75%')
    expect(root.textContent).toContain('Bars 12–16')
    expect(root.querySelector('b')).toBeNull()
    expect(button('<b>Lead</b>').getAttribute('aria-pressed')).toBe('true')
    expect(button('Mute Track 2').getAttribute('aria-pressed')).toBe('true')
    expect(button('Mute <b>Lead</b>').getAttribute('aria-pressed')).toBe('false')
    expect(root.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
  })

  it('asks for the opposite of what a toggle shows', () => {
    const actions = fill({ mutedTracks: [1] })
    button('Mute Track 2').click()
    button('Solo Track 2').click()
    expect(actions.muteTrack).toHaveBeenCalledWith(1, false)
    expect(actions.soloTrack).toHaveBeenCalledWith(1, true)
  })

  it('explains that mute and solo do nothing to a recording', () => {
    const note = (): HTMLElement | undefined =>
      [...root.querySelectorAll('p')].find((p) => p.textContent === 'Mute and solo apply to Tab sound only')
    fill({ source: 'recording' })
    expect(note()?.hidden).toBe(false)
    root.replaceChildren()
    fill({ source: 'tab' })
    expect(note()?.hidden).toBe(true)
  })
})

describe('fillTransport', () => {
  const actions: TransportActions = { playPause: vi.fn(), setSource: vi.fn(), chooseAudio: vi.fn(), openSync: vi.fn() }
  const labels = (): Array<string | null> => [...root.querySelectorAll('button')].map((b) => b.textContent)

  it('offers the source switch and pairing when the tab has audio of its own', () => {
    fillTransport(root, true, false, actions)
    expect(labels()).toEqual(['Play', 'Recording', 'Tab sound', 'Pair audio…', 'Set up sync'])
    button('Pair audio…').click()
    expect(actions.chooseAudio).toHaveBeenCalledTimes(1)
  })

  it('offers to change a paired recording, and to pair one without', () => {
    fillTransport(root, true, true, actions)
    expect(labels()).toEqual(['Play', 'Recording', 'Tab sound', 'Change audio…', 'Set up sync'])
    root.replaceChildren()
    fillTransport(root, false, false, actions)
    expect(labels()).toEqual(['Play', 'Pair audio…', 'Set up sync'])
    expect(button('Set up sync').disabled).toBe(true)
  })
})
