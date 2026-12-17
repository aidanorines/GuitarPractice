// The sync setup screen: the recording as a waveform with a marker for each played bar, over the tab.
// Moving markers, tapping or guessing changes the song's sync points, which are applied and saved at once.

import type { SongFiles } from '../shared/api'
import { endPoint, fitToScore, MAX_SPEED, MIN_SPEED, SPEED_STEP, type FlatSyncPoint, type Sidecar } from '../shared/sidecar'
import { applyTaps, guessFromTempo, moveMarker } from '../shared/tap'
import { barTimes, onePerBar, wholeMs } from './bar-times'
import { button, el, errorText, fileName, messagePanel } from './dom'
import { createPlayer } from './player'
import { debouncedSaver, formatTenths, ignoresShortcut } from './practice-logic'
import { barLabel, createMarkers } from './sync-markers'
import { decodeRecording, drawWaveform, pixelsPerSecond, type Recording } from './waveform'

const SAVE_DELAY_MS = 500
const PRE_ROLL_MS = 2000
const WAVEFORM_HEIGHT = 140

type Cleanup = () => Promise<void>
/** Puts a message in place of the screen. */
type Fail = (message: string, detail: string) => Cleanup

/** Resolves once the screen or a message is up, with a cleanup that settles when the last change is on disk. */
export async function renderSync(root: HTMLElement, gpPath: string, onDone: () => void): Promise<Cleanup> {
  const view = el('div', 'song')
  root.replaceChildren(view)
  view.replaceChildren(el('p', 'empty', 'Loading…'))
  const fail: Fail = (message, detail) => {
    view.replaceChildren(messagePanel(message, detail, onDone))
    return async () => {}
  }

  try {
    const files = await window.api.readSong(gpPath)
    const { audioFile } = files.sidecar
    // Even if the tab has audio of its own: the stored sync points belong to the missing file.
    if (audioFile !== null && files.audio === null) {
      return fail("Can't find the recording", `${audioFile} is not in your library folder. Put it back, or go back and choose “Pair audio…”.`)
    }
    return await openSync(view, gpPath, files, onDone, fail)
  } catch (error) {
    return fail("Can't open this file", `${fileName(gpPath)}: ${errorText(error)}`)
  }
}

async function openSync(view: HTMLElement, gpPath: string, files: SongFiles, onDone: () => void, fail: Fail): Promise<Cleanup> {
  const title = el('h1', 'song-heading')
  const header = el('header', 'topbar')
  header.append(button('Back', onDone), title)
  const notice = el('p', 'notice', 'Reading the recording…')
  notice.setAttribute('role', 'status')

  const guessButton = button('Guess from tab tempo', askToGuess)
  const tapButton = button('Tap along', toggleTapping)
  const playButton = button('Play from here', togglePlaying)
  const speedValue = el('span')
  const slider = el('input')
  slider.type = 'range'
  slider.min = String(MIN_SPEED * 100)
  slider.max = String(MAX_SPEED * 100)
  slider.step = String(SPEED_STEP * 100)
  slider.value = '100'
  slider.addEventListener('input', () => {
    player.setSpeed(slider.valueAsNumber / 100)
    showState()
  })
  const speedLabel = el('label', 'sync-speed')
  speedLabel.append('Speed', slider, speedValue)
  const songStart = el('span', 'position')
  const toolbar = el('div', 'sync-bar')
  toolbar.append(guessButton, tapButton, playButton, speedLabel, el('span', 'spacer'), songStart)
  toolbar.hidden = true // nothing works until the recording has been read

  const replaceButton = button('Replace', () => {
    closeQuestion()
    guess()
  })
  const question = el('div', 'sync-bar')
  question.setAttribute('role', 'group')
  question.setAttribute('aria-label', 'Replace all markers?')
  question.append(
    el('span', undefined, "Replace all markers with a guess from the tab's tempo? The first marker stays where it is."),
    replaceButton,
    button('Cancel', closeQuestion)
  )
  question.hidden = true
  const hint = el('p', 'sync-hint')

  const canvas = el('canvas', 'waveform-canvas')
  const markerLayer = el('div')
  const playhead = el('div', 'playhead')
  const waveform = el('div', 'waveform')
  waveform.append(canvas, markerLayer, playhead)
  const scroller = el('div', 'waveform-scroller')
  scroller.append(waveform)

  const viewport = el('div', 'song-tab sync-tab')
  const scoreElement = el('div')
  viewport.append(scoreElement)
  // In the page before the player exists, because alphaTab lays the tab out to the width it finds.
  view.replaceChildren(header, notice, toolbar, question, hint, scroller, viewport)

  // Only for this screen. The user's own practice settings are in `saved`.
  const practice = { ...files.sidecar.practice, source: 'recording' as const, speed: 1, loop: null, countIn: false }
  // A section saved as a tab of its own ends in the middle of its recording. Here it plays on, or a wrong end
  // would stop the tapping.
  const end = endPoint(files.sidecar.syncPoints)
  const syncPoints = files.sidecar.syncPoints.filter((point) => point !== end)
  const player = await createPlayer(scoreElement, files.gp, files.audio, { ...files.sidecar, syncPoints, practice })
  const { api, score } = player
  const saved: Sidecar = {
    ...fitToScore(files.sidecar, score.masterBars.length, score.tracks.length),
    audioFile: files.audioFile // the recording these points are for, even if it was only found by its name
  }

  let recording: Recording
  let tabTimes: FlatSyncPoint[]
  let points: FlatSyncPoint[]
  try {
    const audio = files.audio ?? score.backingTrack?.rawAudioFile
    if (!player.hasRecording || !audio) {
      player.destroy()
      return fail('This song has no recording', 'Go back and pair an audio file first.')
    }
    const decoded = await decodeRecording(audio).catch(() => null)
    if (!decoded) {
      player.destroy()
      return fail("Can't read this recording", `The audio for ${fileName(gpPath)} is damaged or in a format this app can't play.`)
    }
    recording = decoded
    drawWaveform(canvas, recording, WAVEFORM_HEIGHT)
    tabTimes = barTimes(score)
    points = player.synced ? onePerBar(score, tabTimes) : []
  } catch (error) {
    player.destroy()
    throw error
  }

  title.textContent = `Sync setup · ${score.title || fileName(gpPath)}`
  const lastBarMs = end && points.length > 0 ? Math.max(1, end.millisecondOffset - points[points.length - 1].millisecondOffset) : 1
  const pixelsPerMs = pixelsPerSecond(recording.seconds) / 1000
  let selected = 0
  let dragged: FlatSyncPoint[] | null = null
  let taps: { from: number; times: number[] } | null = null
  let playing = false
  let ready = false
  const saver = debouncedSaver<Sidecar>(
    (s) => window.api.saveSidecar(gpPath, s),
    SAVE_DELAY_MS,
    (error) => notify(`Can't save the sync: ${errorText(error)}`)
  )
  const markers = createMarkers(markerLayer, pixelsPerMs, {
    select(index) {
      selected = index
      showState()
    },
    drag(index, ms) {
      if (taps) return
      dragged = moved(index, ms)
      showState()
    },
    drop() {
      if (dragged) commit(dragged)
    },
    nudge(index, byMs) {
      if (!taps) commit(moved(index, points[index].millisecondOffset + byMs))
    }
  })

  function notify(message: string): void {
    notice.textContent = message
  }

  function showState(): void {
    const current = dragged ?? points
    markers.show(current, selected)
    songStart.textContent = current.length > 0 ? `Song starts at ${formatTenths(current[0].millisecondOffset)}` : ''
    speedValue.textContent = `${slider.value}%`
    guessButton.disabled = !ready || taps !== null
    tapButton.disabled = !ready || current.length === 0
    tapButton.textContent = taps ? 'Stop tapping' : 'Tap along'
    playButton.disabled = !ready || taps !== null
    playButton.textContent = playing && !taps ? 'Pause' : 'Play from here'
    hint.textContent = hintText()
  }

  function hintText(): string {
    if (taps) {
      const bar = barLabel(points[taps.from]).replace('Bar', 'bar')
      return `Tap T on the first beat of each bar, starting with ${bar}. Taps: ${taps.times.length}`
    }
    if (points.length === 0) return 'Start with a guess from the tab tempo. Then drag the first marker to where bar 1 begins.'
    if (isPlainGuess()) return 'Drag the first marker to where bar 1 begins. The others move along with it.'
    return 'Drag a marker to move that bar, or press the Left and Right arrow keys for small steps.'
  }

  /** True until a marker is moved on its own or tapped. Read from the times, so it also holds after a visit elsewhere. */
  function isPlainGuess(): boolean {
    const guess = guessAt(points[0].millisecondOffset)
    return points.every((point, i) => point.millisecondOffset === guess[i].millisecondOffset)
  }

  function guessAt(ms: number): FlatSyncPoint[] {
    return wholeMs(guessFromTempo(tabTimes, Math.max(0, Math.round(ms))))
  }

  /** The first marker of a plain guess sets where the song starts, so the rest go with it. */
  function moved(index: number, ms: number): FlatSyncPoint[] {
    return index === 0 && isPlainGuess() ? guessAt(ms) : wholeMs(moveMarker(points, index, ms))
  }

  /** The end stays as far from the last bar as it was. */
  function withEnd(bars: FlatSyncPoint[]): FlatSyncPoint[] {
    return end ? [...bars, { ...end, millisecondOffset: bars[bars.length - 1].millisecondOffset + lastBarMs }] : bars
  }

  function commit(next: FlatSyncPoint[]): void {
    points = next
    dragged = null
    // alphaTab moves the recording so that the tab stays on its bar. Stay at the sound instead.
    const audio = player.recordingElement()
    const position = audio?.currentTime ?? 0
    player.setSyncPoints(points)
    if (audio) audio.currentTime = position
    saver.schedule({ ...saved, syncPoints: withEnd(points) })
    showState()
  }

  function guess(): void {
    commit(guessAt(points[0]?.millisecondOffset ?? 0))
  }

  function askToGuess(): void {
    if (points.length === 0) {
      guess()
      return
    }
    question.hidden = false
    replaceButton.focus()
  }

  function closeQuestion(): void {
    question.hidden = true
    guessButton.focus()
  }

  function playFrom(ms: number): void {
    const audio = player.recordingElement()
    if (audio) audio.currentTime = Math.max(0, ms) / 1000
    if (!playing) player.playPause()
  }

  function togglePlaying(): void {
    if (playing) player.playPause()
    else playFrom(points[selected]?.millisecondOffset ?? 0)
  }

  function toggleTapping(): void {
    if (taps) {
      player.playPause() // the taps are applied when playback stops, however it does
      return
    }
    question.hidden = true
    taps = { from: selected, times: [] }
    playFrom(points[selected].millisecondOffset - PRE_ROLL_MS)
    showState()
  }

  function finishTapping(): void {
    if (!taps) return
    const { from, times } = taps
    taps = null
    if (times.length > 0) commit(wholeMs(applyTaps(points, from, times)))
  }

  function showPosition(): void {
    const x = (player.recordingElement()?.currentTime ?? 0) * 1000 * pixelsPerMs
    playhead.style.left = `${x}px`
    const { scrollLeft, clientWidth } = scroller
    if (playing && !dragged && (x < scrollLeft || x > scrollLeft + clientWidth)) scroller.scrollLeft = x - 40
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (taps && event.key.toLowerCase() === 't') {
      // A position in the recording, so tapping works at any speed.
      const audio = player.recordingElement()
      if (audio && !event.repeat) taps.times.push(audio.currentTime * 1000)
      showState()
    } else if (event.key === ' ') {
      const focused = document.activeElement as HTMLElement | null
      // A marker does nothing with Space, and it keeps the focus after a click.
      if (!focused?.classList.contains('marker') && ignoresShortcut(focused, ' ')) return
      if (!event.repeat) player.playPause()
    } else {
      return
    }
    event.preventDefault()
  }

  // A control clicked with the mouse would keep the focus and swallow Space. A marker keeps it for the arrow keys.
  function onClick(event: MouseEvent): void {
    const focused = document.activeElement as HTMLElement | null
    if (event.detail > 0 && !focused?.classList.contains('marker')) focused?.blur()
  }

  player.onPlayingChanged((value) => {
    playing = value
    if (!playing) finishTapping()
    showState()
  })
  // Fires at once if it is ready already. The player sets itself up in a microtask of its own, queued before this one.
  api.playerReady.on(() =>
    queueMicrotask(() => {
      // Otherwise alphaTab stops where the sync points say the tab ends. While they are still wrong, that can
      // be well before the recording does, with bars left to tap.
      if (api.player) api.player.playbackRange = { startTick: 0, endTick: Number.MAX_SAFE_INTEGER }
      ready = true
      showState()
    })
  )
  api.playerPositionChanged.on(showPosition)
  api.error.on((error) => notify(`Something went wrong in the player: ${errorText(error)}`))
  notify(files.corrupt ? "This song's saved settings can't be read. Your next change keeps the old file as a .bak copy." : '')
  toolbar.hidden = false
  showState()
  // A section can start anywhere in its recording.
  if (points.length > 0) scroller.scrollLeft = points[0].millisecondOffset * pixelsPerMs - 40
  document.addEventListener('keydown', onKeyDown)
  view.addEventListener('click', onClick)

  return () => {
    document.removeEventListener('keydown', onKeyDown)
    view.removeEventListener('click', onClick)
    finishTapping() // leaving while tapping keeps the taps
    player.destroy()
    return saver.flush()
  }
}
