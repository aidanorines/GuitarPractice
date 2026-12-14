// Throwaway playback test bench (deleted in Task 6). Lets a human settle the open
// questions in docs/research/alphatab-sync-and-playback.md by ear:
//   pitch at reduced speed, looping bars 2-4, count-in, and which player mode works.
import * as alphaTab from '@coderline/alphatab'
import type { PickedFile, SpikeApi } from '../preload/index'

declare global {
  interface Window {
    spike: SpikeApi
  }
}

type Mode = 'synth' | 'backing' | 'external'

const SPEEDS = [0.5, 0.75, 0.9, 1.0]
// "Loop bars 2-4" as zero-based bar indexes.
const LOOP_FIRST_BAR = 1
const LOOP_LAST_BAR = 3
// alphaTab's MIDI resolution (MidiUtils.QuarterTime).
const TICKS_PER_QUARTER = 960
const POSITION_PUSH_MS = 50

const PLAYER_MODES: Record<Mode, alphaTab.PlayerMode> = {
  synth: alphaTab.PlayerMode.EnabledSynthesizer,
  backing: alphaTab.PlayerMode.EnabledBackingTrack,
  external: alphaTab.PlayerMode.EnabledExternalMedia
}

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

const ui = {
  openGp: byId<HTMLButtonElement>('open-gp'),
  openAudio: byId<HTMLButtonElement>('open-audio'),
  speeds: byId<HTMLSpanElement>('speeds'),
  loop: byId<HTMLInputElement>('loop'),
  countIn: byId<HTMLInputElement>('count-in'),
  play: byId<HTMLButtonElement>('play'),
  readout: byId<HTMLSpanElement>('readout'),
  status: byId<HTMLDivElement>('status'),
  viewport: byId<HTMLDivElement>('viewport'),
  score: byId<HTMLDivElement>('score'),
  log: byId<HTMLPreElement>('log')
}

interface AudioSource {
  name: string
  bytes: Uint8Array
  // Plain element used only in external-media mode.
  element: HTMLAudioElement
}

const state = {
  mode: 'synth' as Mode,
  speed: 1,
  gp: null as PickedFile | null,
  audio: null as AudioSource | null,
  api: null as alphaTab.AlphaTabApi | null,
  // Tab-time to audio-time map from generateSyncPoints(score, true): one entry at the
  // start and one per tempo change. Used to turn bar ticks into audio milliseconds.
  tempoMap: [] as alphaTab.synth.BackingTrackSyncPoint[],
  currentBar: '-',
  readyForPlayback: false,
  externalTimer: 0
}

function log(message: string): void {
  const stamp = new Date().toLocaleTimeString()
  ui.log.textContent += `[${stamp}] ${message}\n`
  ui.log.scrollTop = ui.log.scrollHeight
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function renderStatus(): void {
  const parts = [
    `mode: ${state.mode}`,
    `tab: ${state.gp?.name ?? 'none'}`,
    `audio: ${state.audio ? `${state.audio.name} (${state.audio.element.duration.toFixed(1)} s)` : 'none'}`,
    `ready for playback: ${state.readyForPlayback ? 'yes' : 'no'}`
  ]
  if (state.mode !== 'synth' && !state.audio) parts.push('WARNING: this mode needs an audio file')
  ui.status.textContent = parts.join('  |  ')
}

// alphaTab reports position and length in wall-clock time, so they stretch as the speed drops.
// Multiplying by the speed gives the position in the song.
function renderReadout(currentMs: number, endMs: number): void {
  const song = (ms: number): string => ((ms * state.speed) / 1000).toFixed(1)
  const media = state.mode === 'external' && state.audio ? `, media ${state.audio.element.currentTime.toFixed(1)} s` : ''
  ui.readout.textContent =
    `song ${song(currentMs)} / ${song(endMs)} s, bar ${state.currentBar}, ` +
    `speed ${state.speed}, clock ${(currentMs / 1000).toFixed(1)} s${media}`
}

// playedBeatChanged does not fire for the backing-track and external-media players, so the bar
// comes from the tick lookup, the same one that drives the cursor.
function updateCurrentBar(api: alphaTab.AlphaTabApi, tick: number): void {
  const tracks = new Set(api.tracks.map((track) => track.index))
  const found = api.tickCache?.findBeat(tracks, tick)
  if (found) state.currentBar = String(found.beat.voice.bar.masterBar.index + 1)
}

// --- sync points ---------------------------------------------------------------

// Seeds sync points that map the recording 1:1 onto the tab's own tempo map (audio time
// equals tab time). Real sync points come later; this only lets the recording play.
// generateSyncPoints(score, true) returns BackingTrackSyncPoints (start, each tempo change,
// then a closing end marker). The flat form is what the score stores, so convert them.
function seedSyncPoints(score: alphaTab.model.Score): void {
  const generated = alphaTab.midi.MidiFileGenerator.generateSyncPoints(score, true)
  state.tempoMap = generated
  // The last entry is the end-of-song marker; alphaTab regenerates it on its own.
  const flat: alphaTab.model.FlatSyncPoint[] = generated.slice(0, -1).map((point) => ({
    barIndex: point.masterBarIndex,
    barOccurence: point.masterBarOccurence,
    barPosition:
      score.masterBars[point.masterBarIndex].tempoAutomations.find((a) => a.value === point.synthBpm)?.ratioPosition ?? 0,
    millisecondOffset: point.syncTime
  }))
  score.applyFlatSyncPoints(flat)
  log(`sync points: ${generated.length} from generateSyncPoints(score, true), ${flat.length} applied`)
}

function audioMsAtTick(tick: number): number {
  const anchor = [...state.tempoMap].reverse().find((p) => p.synthTick <= tick) ?? state.tempoMap[0]
  if (!anchor) return 0
  const msPerTick = 60000 / (anchor.synthBpm * TICKS_PER_QUARTER)
  return anchor.syncTime + (tick - anchor.synthTick) * msPerTick
}

// --- loop bars 2-4 ---------------------------------------------------------------

function loopTickRange(api: alphaTab.AlphaTabApi): alphaTab.synth.PlaybackRange | null {
  const score = api.score
  const lookup = api.tickCache
  if (!score || !lookup) return null
  const bars = score.masterBars
  const first = bars[Math.min(LOOP_FIRST_BAR, bars.length - 1)]
  const last = bars[Math.min(LOOP_LAST_BAR, bars.length - 1)]
  // getMasterBar describes the first time a bar is played; good enough for this bench.
  const range = new alphaTab.synth.PlaybackRange()
  range.startTick = lookup.getMasterBar(first).start
  range.endTick = lookup.getMasterBar(last).end
  return range
}

function applyLoop(): void {
  const api = state.api
  if (!api) return
  if (!ui.loop.checked) {
    api.isLooping = false
    api.playbackRange = null
    return
  }
  const range = loopTickRange(api)
  if (!range) {
    log('loop: score not ready yet, toggle it again after playback is ready')
    return
  }
  if (state.mode === 'external') {
    // Our own code wraps the media element (see externalTick), alphaTab sees no range.
    api.isLooping = false
    api.playbackRange = null
  } else {
    api.playbackRange = range
    api.isLooping = true
  }
  api.tickPosition = range.startTick
  const audioSpan = state.tempoMap.length > 0 ? `, audio ${audioMsAtTick(range.startTick).toFixed(0)}-${audioMsAtTick(range.endTick).toFixed(0)} ms` : ''
  log(`loop on: ticks ${range.startTick}-${range.endTick}${audioSpan}`)
}

// --- external media mode -----------------------------------------------------------

class MediaElementHandler implements alphaTab.synth.IExternalMediaHandler {
  constructor(private readonly media: HTMLAudioElement) {}

  get backingTrackDuration(): number {
    return Number.isFinite(this.media.duration) ? this.media.duration * 1000 : 0
  }
  get playbackRate(): number {
    return this.media.playbackRate
  }
  set playbackRate(value: number) {
    this.media.playbackRate = value
  }
  get masterVolume(): number {
    return this.media.volume
  }
  set masterVolume(value: number) {
    this.media.volume = value
  }
  seekTo(time: number): void {
    this.media.currentTime = time / 1000
  }
  play(): void {
    this.media.play().catch((e) => log(`media play failed: ${describeError(e)}`))
  }
  pause(): void {
    this.media.pause()
  }
}

function externalOutput(api: alphaTab.AlphaTabApi): alphaTab.synth.IExternalMediaSynthOutput {
  return api.player!.output as alphaTab.synth.IExternalMediaSynthOutput
}

// Pushes the media element's time into alphaTab and wraps the loop.
function externalTick(api: alphaTab.AlphaTabApi, media: HTMLAudioElement): void {
  if (ui.loop.checked) {
    const range = loopTickRange(api)
    if (range) {
      const endMs = audioMsAtTick(range.endTick)
      if (media.currentTime * 1000 >= endMs) media.currentTime = audioMsAtTick(range.startTick) / 1000
    }
  }
  externalOutput(api).updatePosition(media.currentTime * 1000)
}

function attachExternalMedia(api: alphaTab.AlphaTabApi): void {
  const audio = state.audio
  if (!audio || !api.player) return
  const media = audio.element
  media.preservesPitch = true
  externalOutput(api).handler = new MediaElementHandler(media)
  const push = (): void => externalTick(api, media)
  media.onplay = () => {
    window.clearInterval(state.externalTimer)
    state.externalTimer = window.setInterval(push, POSITION_PUSH_MS)
  }
  media.onpause = () => window.clearInterval(state.externalTimer)
  media.onseeked = push
  log(`external media attached, preservesPitch=${media.preservesPitch}`)
}

function detachExternalMedia(): void {
  window.clearInterval(state.externalTimer)
  const media = state.audio?.element
  if (!media) return
  media.pause()
  media.onplay = media.onpause = media.onseeked = null
}

// --- alphaTab setup ----------------------------------------------------------------

function applyPlayerControls(api: alphaTab.AlphaTabApi): void {
  api.playbackSpeed = state.speed
  api.countInVolume = ui.countIn.checked ? 1 : 0
  applyLoop()
}

function createApi(): alphaTab.AlphaTabApi {
  const settings = new alphaTab.Settings()
  // Fonts and soundfont ship next to index.html (see electron.vite.config.ts), in dev and packaged.
  settings.core.fontDirectory = new URL('font/', document.baseURI).href
  settings.player.playerMode = PLAYER_MODES[state.mode]
  settings.player.soundFont = new URL('soundfont/sonivox.sf2', document.baseURI).href
  settings.player.scrollElement = ui.viewport

  const api = new alphaTab.AlphaTabApi(ui.score, settings)

  api.scoreLoaded.on((score) => {
    log(`score loaded: ${score.title || '(untitled)'}, ${score.masterBars.length} bars, tempo ${score.tempo}`)
    if (state.mode === 'synth' || !state.audio) return
    if (state.mode === 'backing') {
      score.backingTrack = new alphaTab.model.BackingTrack()
      score.backingTrack.rawAudioFile = state.audio.bytes
    }
    seedSyncPoints(score)
    api.updateSyncPoints()
  })
  api.renderFinished.on(() => log('render finished'))
  api.soundFontLoaded.on(() => log('soundfont loaded'))
  api.playerReady.on(() => {
    state.readyForPlayback = true
    ui.play.disabled = false
    renderStatus()
    applyPlayerControls(api)
    log('player ready')
  })
  api.playerStateChanged.on((e) => {
    ui.play.textContent = e.state === alphaTab.synth.PlayerState.Playing ? 'Pause' : 'Play'
  })
  api.playerPositionChanged.on((e) => {
    updateCurrentBar(api, e.currentTick)
    renderReadout(e.currentTime, e.endTime)
  })
  api.error.on((e) => log(`alphaTab error: ${describeError(e)}`))
  return api
}

// alphaTab 1.9.0 freezes the page if count-in is on while a backing track or external media plays:
// MidiFileSequencer.fillMidiEventQueueToEndTime loops on the main state's time while the count-in
// state is the one advancing. So the toggle only works with the synthesizer (see the Task 1 report).
function updateCountInAvailability(): void {
  const available = state.mode === 'synth'
  if (!available) ui.countIn.checked = false
  ui.countIn.disabled = !available
  ui.countIn.title = available ? '' : 'alphaTab 1.9.0 freezes with count-in in this mode'
}

function rebuild(): void {
  updateCountInAvailability()
  detachExternalMedia()
  state.api?.destroy()
  state.api = null
  state.readyForPlayback = false
  state.currentBar = '-'
  ui.play.disabled = true
  ui.play.textContent = 'Play'
  renderStatus()
  if (!state.gp) return
  const api = createApi()
  state.api = api
  if (state.mode === 'external') attachExternalMedia(api)
  api.load(state.gp.data)
}

// --- controls ----------------------------------------------------------------------

async function loadAudioElement(file: PickedFile): Promise<AudioSource> {
  const element = new Audio()
  element.preservesPitch = true
  element.src = URL.createObjectURL(new Blob([file.data]))
  await new Promise<void>((resolve, reject) => {
    element.onloadedmetadata = () => resolve()
    element.onerror = () => reject(new Error('could not decode audio file'))
  })
  return { name: file.name, bytes: file.data, element }
}

async function pick(kind: 'gp' | 'audio'): Promise<void> {
  try {
    const file = await window.spike.openFile(kind)
    if (!file) return
    if (kind === 'gp') {
      state.gp = file
    } else {
      detachExternalMedia()
      if (state.audio) URL.revokeObjectURL(state.audio.element.src)
      state.audio = await loadAudioElement(file)
    }
    log(`opened ${kind}: ${file.name} (${file.data.byteLength} bytes)`)
    rebuild()
  } catch (e) {
    log(`open ${kind} failed: ${describeError(e)}`)
  }
}

ui.openGp.onclick = () => void pick('gp')
ui.openAudio.onclick = () => void pick('audio')

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
  radio.onchange = () => {
    state.mode = radio.value as Mode
    log(`mode: ${state.mode}`)
    rebuild()
  }
}

const speedButtons = SPEEDS.map((speed) => {
  const button = document.createElement('button')
  button.textContent = String(speed)
  button.onclick = () => {
    state.speed = speed
    if (state.api) state.api.playbackSpeed = speed
    for (const other of speedButtons) other.classList.toggle('active', other === button)
    log(`speed ${speed}`)
  }
  ui.speeds.append(button)
  return button
})
speedButtons[SPEEDS.indexOf(state.speed)].classList.add('active')

ui.loop.onchange = applyLoop
ui.countIn.onchange = () => {
  if (state.api) state.api.countInVolume = ui.countIn.checked ? 1 : 0
  log(`count-in ${ui.countIn.checked ? 'on' : 'off'}`)
}
ui.play.onclick = () => state.api?.playPause()

renderStatus()
renderReadout(0, 0)
