// @vitest-environment happy-dom
// The slider, Focus and saving a section, on the song screen.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderSong } from '../../../src/renderer/song-view'
import type { Api, SectionResult } from '../../../src/shared/api'
import { defaultSidecar, fitToScore, type PracticeState, type Sidecar } from '../../../src/shared/sidecar'

// alphaTab's player only runs in a real browser. This one has eight bars of two seconds each.
const fake = vi.hoisted(() => {
  const listeners: Record<string, (arg: unknown) => void> = {}
  const point = (barIndex: number) => ({ barIndex, barPosition: 0, barOccurence: 0, millisecondOffset: barIndex * 2000 })
  return {
    listeners,
    cutSection: vi.fn(),
    calls: [] as unknown[][],
    player: {
      hasRecording: true,
      synced: true,
      played: { bars: [0, 1, 2, 3, 4, 5, 6, 7].map(point), startTempos: [], endMs: 16_000 },
      onPlayingChanged: () => {},
      onRecordingError: () => {},
      barAt: () => 0,
      destroy: () => {},
      playPause: () => fake.calls.push(['playPause']),
      setSpeed: () => {},
      setLoop: (loop: unknown) => fake.calls.push(['setLoop', loop]),
      showBars: (bars: unknown) => fake.calls.push(['showBars', bars]),
      seek: (ms: number) => fake.calls.push(['seek', ms])
    }
  }
})
vi.mock('../../../src/renderer/section', () => ({ cutSection: fake.cutSection }))
vi.mock('../../../src/renderer/player', () => ({
  createPlayer: async (_el: HTMLElement, _gp: Uint8Array, _audio: Uint8Array | null, sidecar: Sidecar) => {
    const names = ['playerReady', 'playerPositionChanged', 'error', 'postRenderFinished', 'beatMouseDown', 'beatMouseMove', 'beatMouseUp']
    const events = names.map((name) => [name, { on: (listener: (arg: unknown) => void) => (fake.listeners[name] = listener) }])
    const visualBounds = { x: 10, y: 20, w: 100, h: 50 }
    return {
      ...fake.player,
      api: { ...Object.fromEntries(events), boundsLookup: { findMasterBarByIndex: () => ({ visualBounds }) } },
      score: { title: 'J-BOMB: <live>', artist: '', tracks: [{ index: 0, name: 'Lead' }] },
      sidecar: fitToScore(sidecar, 8, 1)
    }
  }
}))

const GP_PATH = 'C:\\Tabs\\Song.gp'
const beat = (index: number) => ({ voice: { bar: { masterBar: { index } } } })
const createSection = vi.fn<Api['createSection']>()
let root: HTMLElement

beforeEach(() => {
  root = document.createElement('div')
  document.body.replaceChildren(root)
  vi.clearAllMocks()
  fake.calls.length = 0
  fake.player.synced = true
})

async function open(practice: Partial<PracticeState> = {}): Promise<void> {
  const sidecar = { ...defaultSidecar(), practice: { ...defaultSidecar().practice, ...practice } }
  const readSong = async () => ({ gp: new Uint8Array(1), audio: new Uint8Array(1), audioFile: 'Song.mp3', sidecar, corrupt: false })
  window.api = { readSong, saveSidecar: async () => {}, createSection } as unknown as Api
  await renderSong(root, GP_PATH, vi.fn(), vi.fn())
  fake.listeners.playerReady(undefined)
}

function drag(from: number, to: number): void {
  fake.listeners.beatMouseDown(beat(from))
  fake.listeners.beatMouseMove(beat(to))
  fake.listeners.beatMouseUp(null)
}

const buttons = () => [...root.querySelectorAll('button')]
const button = (label: string): HTMLButtonElement => buttons().find((b) => b.textContent === label)!
const slider = (): HTMLInputElement => root.querySelector<HTMLInputElement>('.seek-slider')!
const position = (): string | null => root.querySelector('.position')!.textContent
const loopActions = (): HTMLElement => root.querySelector<HTMLElement>('.loop-actions')!
const key = (name: string): boolean => document.dispatchEvent(new KeyboardEvent('keydown', { key: name }))

function slide(ms: number, letGo = true): void {
  slider().value = String(ms)
  slider().dispatchEvent(new Event('input'))
  if (letGo) slider().dispatchEvent(new Event('change'))
}

describe('the slider', () => {
  it('follows the song, whatever the speed', async () => {
    await open({ speed: 0.5 })
    expect([slider().min, slider().max, slider().disabled]).toEqual(['0', '16000', false])
    fake.listeners.playerPositionChanged({ currentTick: 0, currentTime: 10_000, endTime: 32_000 })
    expect(slider().value).toBe('5000')
    expect(slider().getAttribute('aria-valuetext')).toBe('0:05, bar 3')
  })

  it('shows the time and bar while dragging, and jumps on letting go', async () => {
    await open()
    slide(9000, false)
    expect(position()).toBe('0:09 / 0:16 · Bar 5')
    fake.listeners.playerPositionChanged({ currentTick: 0, currentTime: 100, endTime: 16_000 })
    expect([position(), slider().value]).toEqual(['0:09 / 0:16 · Bar 5', '9000'])
    expect(fake.calls).toEqual([])
    slide(9000)
    expect(fake.calls).toEqual([['seek', 9000]])
  })

  it('keeps following after a drag that ends where it began', async () => {
    await open()
    slide(0, false)
    slider().dispatchEvent(new Event('pointerup'))
    fake.listeners.playerPositionChanged({ currentTick: 0, currentTime: 4000, endTime: 16_000 })
    expect(slider().value).toBe('4000')
  })

  it('keeps the loop for a jump inside it, and clears it for one outside', async () => {
    await open({ loop: { startBar: 2, endBar: 3 } }) // 4 s to 8 s
    slide(4000)
    slide(7900)
    expect(fake.calls).toEqual([['seek', 4000], ['seek', 7900]])
    slide(8000)
    expect(fake.calls.slice(2)).toEqual([['setLoop', null], ['seek', 8000]])
  })
})

describe('focus', () => {
  it('is offered only with a loop', async () => {
    await open()
    expect(loopActions().hidden).toBe(true)
    drag(5, 2)
    expect(loopActions().hidden).toBe(false)
    expect(fake.calls).toEqual([['setLoop', { startBar: 2, endBar: 5 }]])
    key('Escape')
    expect(loopActions().hidden).toBe(true)
  })

  it('shows only those bars, also on the slider, until Esc', async () => {
    await open({ loop: { startBar: 2, endBar: 5 } })
    button('Focus').click()
    expect(fake.calls).toEqual([['showBars', { startBar: 2, endBar: 5 }]])
    expect([slider().min, slider().max]).toEqual(['4000', '12000'])
    key('Escape')
    expect(fake.calls.slice(1)).toEqual([['showBars', null]]) // the loop stays
    expect([slider().min, slider().max]).toEqual(['0', '16000'])
    expect(button('Focus')).toBeDefined()
  })

  it('goes back to the bars in focus when a shorter loop is cleared, and to the whole song after that', async () => {
    await open({ loop: { startBar: 2, endBar: 5 } })
    button('Focus').click()
    drag(3, 4)
    button('Clear').click()
    button('Clear').click()
    expect(fake.calls.slice(1)).toEqual([
      ['setLoop', { startBar: 3, endBar: 4 }],
      ['setLoop', { startBar: 2, endBar: 5 }],
      ['showBars', null],
      ['setLoop', null]
    ])
  })

  it('does not let a click on its buttons reach the tab, or keep Space', async () => {
    await open({ loop: { startBar: 2, endBar: 5 } })
    button('Focus').focus()
    button('Focus').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(fake.calls).toEqual([['showBars', { startBar: 2, endBar: 5 }]])
    key(' ')
    expect(fake.calls[1]).toEqual(['playPause'])
  })
})

describe('saving a section', () => {
  const GP = new Uint8Array([1])
  const POINTS = [{ barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 4000 }]
  const name = (): HTMLInputElement => root.querySelector<HTMLInputElement>('.section-name')!
  const form = (): HTMLFormElement | null => root.querySelector('form')

  async function save(result: SectionResult | Error, syncPoints = POINTS, as?: string): Promise<void> {
    fake.cutSection.mockResolvedValue({ gp: GP, syncPoints })
    if (result instanceof Error) createSection.mockRejectedValueOnce(result)
    else createSection.mockResolvedValueOnce(result)
    button('Save as new tab…').click()
    if (as !== undefined) name().value = as
    form()!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(form()?.querySelector<HTMLButtonElement>('[type=submit]')?.disabled ?? false).toBe(false))
  }

  it('suggests a file name and keeps the settings, the recording and the loop', async () => {
    await open({ loop: { startBar: 2, endBar: 5 }, speed: 0.75, mutedTracks: [0], source: 'recording' })
    await save({ gpPath: 'x' })
    const title = 'J-BOMB live – bars 3–6'
    expect(fake.cutSection).toHaveBeenCalledWith(expect.anything(), { startBar: 2, endBar: 5 }, title, { synced: true, ownAudio: false })
    const practice = { ...defaultSidecar().practice, loop: { startBar: 0, endBar: 3 }, speed: 0.75, mutedTracks: [0], source: 'recording' }
    expect(createSection.mock.calls).toEqual([[GP_PATH, title, GP, { version: 1, audioFile: 'Song.mp3', syncPoints: POINTS, practice }]])
    expect(form()).toBeNull()
    expect(root.querySelector('.notice')!.textContent).toBe(`Saved “${title}” next to the song. You'll find it in your library.`)
  })

  it('has Tab sound only if the bars are not synced, and says so', async () => {
    fake.player.synced = false
    await open({ loop: { startBar: 2, endBar: 2 }, source: 'recording' })
    await save({ gpPath: 'x' }, [], ' Riff ')
    expect(fake.cutSection).toHaveBeenCalledWith(expect.anything(), { startBar: 2, endBar: 2 }, 'Riff', { synced: false, ownAudio: false })
    expect(createSection.mock.calls[0][3]).toMatchObject({ audioFile: null, syncPoints: [], practice: { source: 'tab' } })
    expect(root.querySelector('.notice')!.textContent).toContain('Tab sound only')
  })

  it.each([
    [{ rejected: 'name-taken' } as const, 'That name is taken'],
    [{ rejected: 'bad-name' } as const, "can't be used"],
    [new Error('disk full'), "Can't save it: disk full"]
  ])('stays open with the reason when it fails', async (result, message) => {
    await open({ loop: { startBar: 2, endBar: 5 } })
    await save(result, POINTS, 'Riff')
    expect(form()!.textContent).toContain(message)
    expect(name().value).toBe('Riff')
  })

  it('closes with Esc and leaves the loop', async () => {
    await open({ loop: { startBar: 2, endBar: 5 } })
    button('Save as new tab…').click()
    name().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(form()).toBeNull()
    expect(fake.calls).toEqual([])
  })
})
