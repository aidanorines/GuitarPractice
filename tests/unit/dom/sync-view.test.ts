// @vitest-environment happy-dom
import * as alphaTab from '@coderline/alphatab'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Player } from '../../../src/renderer/player'
import { barLabel } from '../../../src/renderer/sync-markers'
import { renderSync } from '../../../src/renderer/sync-view'
import type { Api } from '../../../src/shared/api'
import { defaultSidecar, type Sidecar } from '../../../src/shared/sidecar'

type Song = Awaited<ReturnType<Api['readSong']>>

// alphaTab's player only runs in a real browser, so these tests use a stand-in around a real score.
const createPlayer = vi.hoisted(() => vi.fn())
vi.mock('../../../src/renderer/player', () => ({ createPlayer }))

let root: HTMLElement
let decoding: Promise<void> | undefined
let tempo = 120
let setPlaying: (playing: boolean) => void = () => {}
let playing = false
const audio = { currentTime: 0 }
const saveSidecar = vi.fn(async (_path: string, _sidecar: Sidecar) => {})
const onDone = vi.fn()
const player = {
  hasRecording: true,
  synced: false,
  recordingElement: () => audio,
  setSyncPoints: vi.fn(),
  setSpeed: vi.fn(),
  onPlayingChanged: (listener: (playing: boolean) => void) => (setPlaying = listener),
  playPause: vi.fn(() => {
    playing = !playing
    setPlaying(playing)
  }),
  destroy: vi.fn()
}

beforeEach(() => {
  root = document.createElement('div')
  document.body.replaceChildren(root)
  vi.clearAllMocks()
  decoding = undefined
  tempo = 120
  playing = false
  audio.currentTime = 0
  createPlayer.mockImplementation(async () => {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(`\\title "<b>Song</b>" \\tempo ${tempo} . \\ro 3.3.4*4 | \\rc 2 3.3.4*4`)
    const event = { on: (listener: () => void) => listener() }
    const silent = { on: () => {} }
    const api = { playerReady: event, playerPositionChanged: silent, error: silent, player: null }
    return { ...player, api, score } as unknown as Player
  })
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData(buffer: ArrayBuffer): Promise<unknown> {
        if (buffer.byteLength < 10) throw new Error('not audio')
        await decoding
        return { numberOfChannels: 1, duration: 10, getChannelData: () => new Float32Array(1000) }
      }
    }
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function button(label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((b) => b.textContent === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}

function open(song: Partial<Song>): Promise<() => Promise<void>> {
  const files: Song = { gp: new Uint8Array(1), audio: new Uint8Array(100), audioFile: 'Song.mp3', sidecar: defaultSidecar(), corrupt: false, ...song }
  window.api = { readSong: async () => files, saveSidecar } as unknown as Api
  return renderSync(root, 'C:\\Tabs\\Song.gp', onDone)
}

describe('renderSync without a usable recording', () => {
  async function expectDeadEnd(message: string, song: Partial<Song>): Promise<void> {
    const close = await open(song)
    expect(root.textContent).toContain(message)
    button('Back').click()
    expect(onDone).toHaveBeenCalledTimes(1)
    await close()
    expect(saveSidecar).not.toHaveBeenCalled()
  }

  it('says a paired file is missing', async () => {
    await expectDeadEnd("Can't find the recording", { audio: null, sidecar: { ...defaultSidecar(), audioFile: 'Gone.mp3' } })
    expect(root.textContent).toContain('Gone.mp3')
    expect(createPlayer).not.toHaveBeenCalled()
  })

  it('says there is no recording', async () => {
    createPlayer.mockResolvedValueOnce({ ...(await createPlayer()), hasRecording: false })
    await expectDeadEnd('This song has no recording', { audio: null })
    expect(player.destroy).toHaveBeenCalledTimes(1)
  })

  it('says the recording cannot be read', async () => {
    await expectDeadEnd("Can't read this recording", { audio: new Uint8Array(1) })
    expect(player.destroy).toHaveBeenCalledTimes(1)
  })

  it('closes the player when the screen cannot be set up', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('no canvas')
    })
    await expectDeadEnd("Can't open this file", {})
    expect(player.destroy).toHaveBeenCalledTimes(1)
  })

  it('says the tab cannot be opened', async () => {
    createPlayer.mockRejectedValueOnce(new Error('broken'))
    await expectDeadEnd("Can't open this file", {})
  })
})

describe('renderSync', () => {
  const mine: Sidecar = {
    ...defaultSidecar(),
    audioFile: 'Song.mp3',
    practice: { speed: 0.7, loop: { startBar: 0, endBar: 1 }, mutedTracks: [0], soloTracks: [], shownTrack: 0, countIn: true, source: 'tab' }
  }
  const times = (): number[] => saveSidecar.mock.calls.at(-1)![1].syncPoints.map((p) => p.millisecondOffset)
  const focusMarker = (index: number): Element => {
    const marker = root.querySelectorAll<HTMLElement>('.marker')[index]
    marker.focus()
    return marker
  }
  const press = (target: Element, key: string): boolean => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

  it("plays with its own settings and saves the user's", async () => {
    const close = await open({ sidecar: mine })
    expect(createPlayer.mock.calls[0][3].practice).toMatchObject({ speed: 1, loop: null, countIn: false, source: 'recording', mutedTracks: [0] })
    button('Guess from tab tempo').click()
    await close()
    expect(saveSidecar).toHaveBeenCalledTimes(1)
    const [path, sidecar] = saveSidecar.mock.calls[0]
    expect(path).toBe('C:\\Tabs\\Song.gp')
    expect(sidecar).toMatchObject({ audioFile: 'Song.mp3', practice: mine.practice })
    expect(sidecar.syncPoints.map((p) => [p.barIndex, p.barOccurence, p.millisecondOffset])).toEqual([
      [0, 0, 0],
      [1, 0, 2000],
      [0, 1, 4000],
      [1, 1, 6000]
    ])
  })

  it.each(['Song.mp3', null])('saves which recording the points were made for: %s', async (audioFile) => {
    const close = await open({ audioFile }) // found by its name, so the sidecar does not name it yet
    button('Guess from tab tempo').click()
    await close()
    expect(saveSidecar.mock.calls[0][1].audioFile).toBe(audioFile)
  })

  it('offers nothing to click until the recording is read', async () => {
    let finishDecoding = (): void => {}
    decoding = new Promise((resolve) => (finishDecoding = resolve))
    const opening = open({})
    const toolbar = (): HTMLElement => button('Tap along').parentElement!
    await vi.waitFor(toolbar)
    expect(toolbar().hidden).toBe(true)
    finishDecoding()
    const close = await opening
    expect(toolbar().hidden).toBe(false)
    await close()
  })

  it('saves nothing if nothing changed', async () => {
    const close = await open({ sidecar: mine })
    await close()
    expect(saveSidecar).not.toHaveBeenCalled()
  })

  it('labels repeats, and shows names as plain text', async () => {
    const close = await open({})
    button('Guess from tab tempo').click()
    expect([...root.querySelectorAll('.marker')].map((m) => m.textContent)).toEqual(['Bar 1', 'Bar 2', 'Bar 1 (2nd)', 'Bar 2 (2nd)'])
    expect(root.querySelector('b')).toBeNull()
    await close()
  })

  it('moves every marker with the first one, until another has been moved', async () => {
    const close = await open({})
    button('Guess from tab tempo').click()
    press(focusMarker(0), 'ArrowRight')
    expect(root.textContent).toContain('Song starts at 0:00.0')
    press(focusMarker(2), 'ArrowLeft')
    press(focusMarker(0), 'ArrowRight')
    await close()
    expect(times()).toEqual([20, 2010, 4000, 6010])
  })

  /** The waveform is 40 px per second, so 1 px is 25 ms. */
  function drag(index: number, ...distances: number[]): void {
    const marker = root.querySelectorAll<HTMLElement>('.marker')[index]
    marker.setPointerCapture = () => {}
    const fire = (type: string, clientX: number): boolean => marker.dispatchEvent(new PointerEvent(type, { clientX, button: 0 }))
    fire('pointerdown', 100)
    for (const distance of distances) fire('pointermove', 100 + distance)
    fire('lostpointercapture', 0)
  }

  it('keeps a guess together after a drag by part of a pixel', async () => {
    tempo = 110 // bars of 2181.8 ms
    const close = await open({})
    button('Guess from tab tempo').click()
    drag(0, 50.67)
    press(focusMarker(0), 'ArrowRight')
    await close()
    expect(times()).toEqual([1277, 3459, 5641, 7822])
  })

  it('applies and saves a drag once, when it is dropped', async () => {
    const close = await open({})
    button('Guess from tab tempo').click()
    drag(1, 2) // a shaky click
    expect(player.setSyncPoints).toHaveBeenCalledTimes(1)
    drag(1, 10, 20, 40)
    expect(player.setSyncPoints).toHaveBeenCalledTimes(2)
    await close()
    expect(saveSidecar).toHaveBeenCalledTimes(1)
    expect(times()).toEqual([0, 3000, 4000, 6000])
  })

  describe('tapping', () => {
    const tapAt = (ms: number, repeat = false): void => {
      audio.currentTime = ms / 1000
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true, repeat }))
    }
    async function startAt(index: number): Promise<() => Promise<void>> {
      const close = await open({})
      button('Guess from tab tempo').click()
      focusMarker(index)
      button('Tap along').click()
      return close
    }

    it('starts 2 s before the marker, but not before the recording', async () => {
      let close = await startAt(2)
      expect(audio.currentTime).toBe(2)
      expect(playing).toBe(true)
      expect(root.textContent).toContain('starting with bar 1 (2nd)')
      await close()
      playing = false
      close = await startAt(0)
      expect(audio.currentTime).toBe(0)
      await close()
    })

    it('puts the taps on the marker and the ones after it when stopped', async () => {
      const close = await startAt(1)
      tapAt(2100)
      tapAt(2400, true) // the key is held down
      tapAt(4300)
      expect(player.setSyncPoints).toHaveBeenCalledTimes(1) // only the guess so far
      button('Stop tapping').click()
      expect(playing).toBe(false)
      await close()
      expect(times()).toEqual([0, 2100, 4300, 6300])
    })

    it('changes nothing without a tap', async () => {
      const close = await startAt(1)
      button('Stop tapping').click()
      tapAt(2500) // too late
      await close()
      expect(player.setSyncPoints).toHaveBeenCalledTimes(1)
      expect(times()).toEqual([0, 2000, 4000, 6000])
    })

    it('keeps the taps when leaving', async () => {
      const close = await startAt(3)
      tapAt(6500)
      await close()
      expect(times()).toEqual([0, 2000, 4000, 6500])
    })
  })

  it('asks before it replaces markers', async () => {
    const close = await open({})
    button('Guess from tab tempo').click()
    press(focusMarker(1), 'ArrowRight')
    button('Guess from tab tempo').click()
    button('Cancel').click()
    expect(player.setSyncPoints).toHaveBeenCalledTimes(2)
    button('Guess from tab tempo').click()
    button('Replace').click()
    await close()
    expect(times()).toEqual([0, 2000, 4000, 6000])
  })
})

describe('barLabel', () => {
  it('counts the times a bar has played', () => {
    const label = (barOccurence: number): string => barLabel({ barIndex: 4, barPosition: 0, barOccurence, millisecondOffset: 0 })
    expect([0, 1, 2, 3, 10, 20].map(label)).toEqual(['Bar 5', 'Bar 5 (2nd)', 'Bar 5 (3rd)', 'Bar 5 (4th)', 'Bar 5 (11th)', 'Bar 5 (21st)'])
  })
})

it('keeps the end of a section as far from its last bar as it was', async () => {
  const point = (barIndex: number, barOccurence: number, millisecondOffset: number, barPosition = 0) => ({ barIndex, barPosition, barOccurence, millisecondOffset })
  const syncPoints = [point(0, 0, 1000), point(1, 0, 3000), point(0, 1, 5000), point(1, 1, 7000), point(1, 1, 8500, 1)]
  createPlayer.mockImplementationOnce(async () => {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex('\\tempo 120 . \\ro 3.3.4*4 | \\rc 2 3.3.4*4')
    score.applyFlatSyncPoints(syncPoints)
    const event = { on: (listener: () => void) => listener() }
    const silent = { on: () => {} }
    return { ...player, synced: true, api: { playerReady: event, playerPositionChanged: silent, error: silent, player: null }, score } as unknown as Player
  })
  const close = await open({ sidecar: { ...defaultSidecar(), audioFile: 'Song.mp3', syncPoints } })
  const markers = root.querySelectorAll<HTMLElement>('.marker')
  expect(markers).toHaveLength(4)
  markers[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await close()
  const saved = saveSidecar.mock.calls.at(-1)![1].syncPoints
  expect(saved.map((p) => p.millisecondOffset)).toEqual([1000, 3000, 5000, 7010, 8510])
  expect(saved.at(-1)).toMatchObject({ barIndex: 1, barOccurence: 1, barPosition: 1 })
  expect(player.setSyncPoints).toHaveBeenLastCalledWith(saved.slice(0, 4)) // here the recording plays on
  expect(createPlayer.mock.lastCall![3].syncPoints).toHaveLength(4)
})
