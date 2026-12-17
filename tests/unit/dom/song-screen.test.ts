// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderSong } from '../../../src/renderer/song-view'
import type { Api } from '../../../src/shared/api'
import { defaultSidecar, fitToScore, type FlatSyncPoint, type Sidecar } from '../../../src/shared/sidecar'

// alphaTab's player only runs in a real browser. This one has four bars, two tracks and audio from the tab itself.
const player = vi.hoisted(() => ({
  hasRecording: true,
  onPlayingChanged: () => {},
  onRecordingError: (listener: () => void) => (player.failRecording = listener),
  failRecording: () => {},
  setTrackMute: () => {},
  setSyncPoints: vi.fn(),
  played: { bars: [0, 1, 2, 3].map((barIndex) => ({ barIndex, barPosition: 0, barOccurence: 0, millisecondOffset: barIndex * 2000 })), startTempos: [], endMs: 8000 },
  destroy: () => {}
}))
vi.mock('../../../src/renderer/player', () => ({
  createPlayer: async (_el: HTMLElement, _gp: Uint8Array, _audio: Uint8Array | null, sidecar: Sidecar) => {
    const event = { on: () => {} }
    const events = ['playerReady', 'playerPositionChanged', 'error', 'postRenderFinished', 'beatMouseDown', 'beatMouseMove', 'beatMouseUp']
    const tracks = [
      { index: 0, name: 'Lead' },
      { index: 1, name: 'Bass' }
    ]
    return {
      ...player,
      api: Object.fromEntries(events.map((name) => [name, event])),
      score: { title: 'Song', artist: '', tracks },
      sidecar: fitToScore(sidecar, 4, 2)
    }
  }
}))

const GP_PATH = 'C:\\Tabs\\Song.gp'
const point = (barIndex: number): FlatSyncPoint => ({ barIndex, barPosition: 0, barOccurence: 0, millisecondOffset: barIndex * 2000 })
const POINTS = [point(0), point(9)] // the second is past the end of this tab

let root: HTMLElement
let disk: Sidecar
let audio: Uint8Array | null
const saveSidecar = vi.fn(async (_path: string, sidecar: Sidecar) => {
  disk = sidecar
})
const chooseAudio = vi.fn<Api['chooseAudio']>()

beforeEach(() => {
  root = document.createElement('div')
  document.body.replaceChildren(root)
  disk = defaultSidecar()
  audio = new Uint8Array(1)
  vi.clearAllMocks()
  const readSong = async () => ({ gp: new Uint8Array(1), audio, audioFile: disk.audioFile, sidecar: disk, corrupt: false })
  window.api = { readSong, saveSidecar, chooseAudio } as unknown as Api
})

afterEach(() => {
  vi.useRealTimers()
})

const open = (): Promise<() => Promise<void>> => renderSong(root, GP_PATH, vi.fn(), vi.fn())

function button(label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}

it.each([
  ['missing', 'Gone.mp3', null, 'Pair audio…'],
  ['found', 'Song.mp3', new Uint8Array(1), 'Change audio…'],
  ['never chosen', null, null, 'Pair audio…']
])('always offers to pick a recording, here with a paired file that is %s', async (_case, audioFile, found, label) => {
  disk = { ...defaultSidecar(), audioFile }
  audio = found
  const close = await open()
  expect(button(label).disabled).toBe(false)
  expect(root.textContent).toContain('Recording')
  await close()
})

describe('saving', () => {
  it('saves a changed control, with the sync points as they were loaded', async () => {
    vi.useFakeTimers()
    disk = { ...defaultSidecar(), audioFile: 'Song.mp3', syncPoints: POINTS }
    const close = await open()
    button('Mute Bass').click()
    await vi.advanceTimersByTimeAsync(500)
    expect(saveSidecar.mock.calls).toEqual([
      [GP_PATH, { ...defaultSidecar(), audioFile: 'Song.mp3', syncPoints: POINTS, practice: { ...defaultSidecar().practice, mutedTracks: [1] } }]
    ])
    await close()
    expect(saveSidecar).toHaveBeenCalledTimes(1)
  })

  it('saves nothing if nothing changed', async () => {
    await (await open())()
    expect(saveSidecar).not.toHaveBeenCalled()
  })
})

describe('changing the recording', () => {
  const QUESTION = 'Keep the sync markers'
  const asks = (): boolean => [...root.querySelectorAll('button')].some((b) => b.textContent === QUESTION)

  /** Picks New.mp3 through the dialog, as the main process would report it, and waits for the song to load again. */
  async function pick(syncFromOtherFile: boolean): Promise<() => Promise<void>> {
    chooseAudio.mockImplementationOnce(async () => {
      disk = { ...disk, audioFile: 'New.mp3' }
      return { audioFile: 'New.mp3', syncFromOtherFile }
    })
    const close = await open()
    button('Mute Bass').click()
    const before = root.querySelector('header')
    button('Change audio…').click()
    await vi.waitFor(() => {
      const header = root.querySelector('header')
      if (!header || header === before) throw new Error('not loaded again yet')
      button('Change audio…')
    })
    return close
  }

  beforeEach(() => {
    disk = { ...defaultSidecar(), audioFile: 'Old.mp3', syncPoints: POINTS }
  })

  it('asks nothing if the sync points still fit', async () => {
    const close = await pick(false)
    expect(asks()).toBe(false)
    await close()
    expect(disk).toMatchObject({ audioFile: 'New.mp3', syncPoints: POINTS, practice: { mutedTracks: [1] } })
  })

  it('keeps the points if the question is not answered', async () => {
    const close = await pick(true)
    expect(asks()).toBe(true)
    await close()
    expect(disk).toMatchObject({ audioFile: 'New.mp3', syncPoints: POINTS })
  })

  it('keeps the points if asked to', async () => {
    const close = await pick(true)
    button(QUESTION).click()
    expect(asks()).toBe(false)
    await close()
    expect(player.setSyncPoints).not.toHaveBeenCalled()
    expect(disk.syncPoints).toEqual(POINTS)
  })

  it('starts fresh without touching the practice settings', async () => {
    const close = await pick(true)
    button('Start fresh').click()
    expect(asks()).toBe(false)
    expect(player.setSyncPoints.mock.calls).toEqual([[[]]])
    await close()
    expect(disk).toMatchObject({ audioFile: 'New.mp3', syncPoints: [], practice: { mutedTracks: [1] } })
  })

  it('does not put the old file back when an earlier save had failed', async () => {
    saveSidecar.mockRejectedValueOnce(new Error('busy'))
    const close = await pick(false)
    await close()
    expect(disk).toMatchObject({ audioFile: 'New.mp3', practice: { mutedTracks: [1] } })
  })

  it('changes nothing if the dialog is cancelled', async () => {
    chooseAudio.mockResolvedValueOnce(null)
    const close = await open()
    button('Change audio…').click()
    await vi.waitFor(() => expect(chooseAudio).toHaveBeenCalledWith(GP_PATH))
    await close()
    expect(saveSidecar).not.toHaveBeenCalled()
  })
})

it('says so when the recording cannot be played', async () => {
  const close = await open()
  player.failRecording()
  expect(root.querySelector('.notice')?.textContent).toBe("Can't play this recording. Switch to Tab sound or choose another file.")
  await close()
})
