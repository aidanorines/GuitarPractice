// Plays one song through alphaTab and hides how. "Recording" plays the user's audio as alphaTab's backing
// track; "Tab sound" plays the score through its synthesizer. alphaTab can only do one at a time, so
// changing the source swaps its player underneath and the settings are applied again once that is ready.

import * as alphaTab from '@coderline/alphatab'
import { fitToScore, type FlatSyncPoint, type Sidecar } from '../shared/sidecar'
import { barRangeToTicks, type Loop } from './loop'
import { countInClicks } from './practice-logic'

export interface Player {
  api: alphaTab.AlphaTabApi
  score: alphaTab.model.Score
  /** The sidecar passed in, with anything that does not fit this score dropped. Save this one, not the original. */
  sidecar: Sidecar
  /** True if audio was passed in, or the file has its own (Guitar Pro 8). */
  hasRecording: boolean
  /** False if there were no sync points to use, so the recording just follows the tab's own tempo. */
  synced: boolean
  /** 'recording' needs hasRecording and is ignored without it. */
  setSource(source: 'recording' | 'tab'): void
  /** An empty list means "not synced": the recording then follows the tab's own tempo from 0:00. */
  setSyncPoints(points: FlatSyncPoint[]): void
  setSpeed(speed: number): void
  setLoop(loop: Loop | null): void
  setCountIn(on: boolean): void
  setTrackMute(index: number, muted: boolean): void
  setTrackSolo(index: number, solo: boolean): void
  showTrack(index: number): void
  /** Use this instead of api.playPause(), which knows nothing about the count-in before a recording. */
  playPause(): void
  /** Called when playback starts or stops. The count-in counts as playing. */
  onPlayingChanged(listener: (playing: boolean) => void): void
  /** Called if the recording is in a format that cannot be played, or is damaged. */
  onRecordingError(listener: () => void): void
  /** The bar played at a tick, or null outside the song or the loop. */
  barAt(tick: number): number | null
  /** The element that plays the recording. Null with Tab sound, or before the player has loaded. */
  recordingElement(): HTMLAudioElement | null
  destroy(): void
}

const { PlayerMode } = alphaTab

/** Renders into `el`, whose parent must be the element that scrolls. Rejects if the file is not a readable score. */
export async function createPlayer(
  el: HTMLElement,
  gp: Uint8Array,
  audio: Uint8Array | null,
  sidecar: Sidecar
): Promise<Player> {
  const settings = new alphaTab.Settings()
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(gp, settings)
  if (score.masterBars.length === 0 || score.tracks.length === 0) throw new Error('This file has no music in it')

  const fitted = fitToScore(sidecar, score.masterBars.length, score.tracks.length)
  const { practice } = fitted
  const muted = new Set(practice.mutedTracks)
  const soloed = new Set(practice.soloTracks)
  const allTracks = new Set(score.tracks.map((track) => track.index))

  if (audio) {
    score.backingTrack = new alphaTab.model.BackingTrack()
    score.backingTrack.rawAudioFile = audio
  }
  const hasRecording = (score.backingTrack?.rawAudioFile?.length ?? 0) > 0
  const synced = applyFirstSyncPoints(score, fitted, audio !== null)

  let recording = hasRecording && practice.source === 'recording'
  let speed = practice.speed
  let loop = practice.loop
  let countIn = practice.countIn
  let playing = false
  let playingListener: (playing: boolean) => void = () => {}
  let recordingErrorListener: () => void = () => {}
  let restorePosition: (() => void) | null = null
  let cancelClicks: (() => void) | null = null
  let audioContext: AudioContext | null = null
  let destroyed = false

  // Fonts and soundfont ship next to index.html (see electron.vite.config.ts), in dev and packaged.
  settings.core.fontDirectory = new URL('font/', document.baseURI).href
  settings.player.soundFont = new URL('soundfont/sonivox.sf2', document.baseURI).href
  settings.player.scrollElement = el.parentElement ?? el
  settings.player.enablePlaybackRangeSelection = false // it loops from beat to beat; we loop whole bars
  settings.player.playerMode = playerMode()

  const api = new alphaTab.AlphaTabApi(el, settings)
  api.playerStateChanged.on((e) => {
    if (e.state === alphaTab.synth.PlayerState.Paused) {
      if (!e.stopped) restorePosition?.()
      restorePosition = null
    }
    setPlaying(e.state === alphaTab.synth.PlayerState.Playing)
  })
  // alphaTab rewinds to the start right after it reports ready, so wait for that to finish.
  api.playerReady.on(() => queueMicrotask(applyToPlayer))
  api.playbackSpeed = speed
  applyCountIn()
  try {
    api.renderScore(score, [practice.shownTrack])
  } catch (error) {
    destroy()
    throw error
  }

  function playerMode(): alphaTab.PlayerMode {
    return recording ? PlayerMode.EnabledBackingTrack : PlayerMode.EnabledSynthesizer
  }

  function setPlaying(value: boolean): void {
    if (value === playing) return
    playing = value
    playingListener(value)
  }

  // On every pause alphaTab goes to the start of the beat, the first time that beat plays. During a repeat that
  // is the wrong pass. So remember the position, and go back to it once alphaTab has moved.
  function rememberPosition(): void {
    const audio = recordingElement()
    if (audio) {
      const { currentTime } = audio
      restorePosition = () => (audio.currentTime = currentTime)
    } else {
      const { tickPosition } = api
      restorePosition = () => (api.tickPosition = tickPosition)
    }
  }

  function applyToPlayer(): void {
    if (destroyed) return
    for (const track of score.tracks) {
      api.changeTrackMute([track], muted.has(track.index))
      api.changeTrackSolo([track], soloed.has(track.index))
    }
    applyLoop()
    const audio = recordingElement() // a new one each time the source changes
    if (!audio) return
    audio.addEventListener('ended', onRecordingEnded)
    audio.addEventListener('error', onRecordingFailed)
    if (audio.error) recordingErrorListener() // it failed before we listened
  }

  function onRecordingEnded(): void {
    const audio = recordingElement()
    if (playing && audio) afterRecordingEnd(api, audio)
  }

  function onRecordingFailed(): void {
    if (!destroyed && recording) recordingErrorListener()
  }

  // alphaTab 1.9.0 freezes the page if its count-in is on while a backing track plays: an endless loop in
  // MidiFileSequencer.fillMidiEventQueueToEndTime. A recording gets our own clicks instead (playPause).
  function applyCountIn(): void {
    api.countInVolume = countIn && !recording ? 1 : 0
  }

  // Sets the range on the player and lookup directly. api.playbackRange would also draw alphaTab's own beat
  // selection, which spills into the next bar and throws when a beat is not on screen.
  function applyLoop(): void {
    const lookup = api.tickCache
    if (!lookup || !api.player) return // applied again when the player is ready
    const range = loop === null ? null : loopRange(lookup, loop)
    lookup.playbackRange = range
    api.player.playbackRange = range
    api.isLooping = range !== null
  }

  // Ticks run in playing order, so a repeated bar has several. A loop covers the first time its bars play:
  // passing no bars after the last one makes it end there, not after the repeats.
  function loopRange(
    lookup: alphaTab.midi.MidiTickLookup,
    bars: Loop
  ): alphaTab.synth.PlaybackRange | null {
    const played = score.masterBars.slice(0, bars.endBar + 1).map((bar) => lookup.getMasterBar(bar))
    const { startTick, endTick } = barRangeToTicks(played.map((bar) => bar.start), played[bars.endBar].end, bars)
    if (endTick <= startTick) return null // bars the song jumps over never play
    const range = new alphaTab.synth.PlaybackRange()
    range.startTick = startTick
    range.endTick = endTick
    return range
  }

  function playAfterClicks(): void {
    const tick = api.tickPosition
    const bar = api.tickCache?.findBeat(allTracks, tick)?.masterBar
    if (!bar) {
      api.play()
      return
    }
    const tempo = bar.tempoChanges.findLast((change) => change.tick <= tick)?.tempo ?? score.tempo
    const { timeSignatureNumerator, timeSignatureDenominator } = bar.masterBar
    const { clicks, seconds } = countInClicks(timeSignatureNumerator, timeSignatureDenominator, tempo, speed)

    audioContext ??= new AudioContext()
    void audioContext.resume()
    const startsAt = audioContext.currentTime + 0.05
    const sounds = clicks.map((click) => scheduleClick(audioContext!, startsAt + click.atSeconds, click.accent))
    const timer = setTimeout(
      () => {
        cancelClicks = null
        if (!api.play()) setPlaying(false)
      },
      (0.05 + seconds) * 1000
    )
    cancelClicks = () => {
      clearTimeout(timer)
      for (const sound of sounds) sound.stop()
      cancelClicks = null
    }
    setPlaying(true)
  }

  function recordingElement(): HTMLAudioElement | null {
    const output = api.player?.output
    return output && 'audioElement' in output ? (output.audioElement as HTMLAudioElement) : null
  }

  /** alphaTab never revokes the blob URL it plays a recording from, so each one would keep the audio in memory. */
  function takeRecordingUrl(): string | null {
    return recordingElement()?.src ?? null
  }

  function destroy(): void {
    destroyed = true
    cancelClicks?.()
    const url = takeRecordingUrl()
    api.destroy()
    if (url) URL.revokeObjectURL(url)
    void audioContext?.close()
  }

  return {
    api,
    score,
    sidecar: fitted,
    hasRecording,
    synced,
    setSource(source) {
      const wantsRecording = source === 'recording'
      if (wantsRecording === recording || (wantsRecording && !hasRecording)) return
      cancelClicks?.()
      recording = wantsRecording
      applyCountIn() // before the swap, so a backing track never sees a count-in
      const url = takeRecordingUrl()
      settings.player.playerMode = playerMode()
      api.updateSettings()
      if (url) URL.revokeObjectURL(url)
      setPlaying(false)
    },
    setSyncPoints(points) {
      score.applyFlatSyncPoints(points.length > 0 ? points : tabTempoPoints(score))
      if (api.isReadyForPlayback) api.updateSyncPoints() // before that, loading takes them from the score
    },
    setSpeed(value) {
      speed = value
      api.playbackSpeed = value
    },
    setLoop(value) {
      loop = value
      applyLoop()
    },
    setCountIn(on) {
      countIn = on
      applyCountIn()
    },
    setTrackMute(index, value) {
      if (value) muted.add(index)
      else muted.delete(index)
      api.changeTrackMute([score.tracks[index]], value)
    },
    setTrackSolo(index, value) {
      if (value) soloed.add(index)
      else soloed.delete(index)
      api.changeTrackSolo([score.tracks[index]], value)
    },
    showTrack(index) {
      api.renderTracks([score.tracks[index]])
    },
    playPause() {
      if (cancelClicks) {
        cancelClicks()
        setPlaying(false)
      } else if (!api.isReadyForPlayback) {
        return
      } else if (recording && countIn && !playing) {
        playAfterClicks()
      } else {
        if (playing) rememberPosition()
        api.playPause()
      }
    },
    onPlayingChanged(listener) {
      playingListener = listener
    },
    onRecordingError(listener) {
      recordingErrorListener = listener
    },
    barAt(tick) {
      return api.tickCache?.findBeat(allTracks, tick)?.masterBar.masterBar.index ?? null
    },
    recordingElement,
    destroy
  }
}

const MIN_LOOP_SECONDS = 0.1

/**
 * Goes back to the start of the loop, or stops. alphaTab only looks at the position in the tab, so when the
 * recording ends before the tab or the loop does, it would wait in silence for ever.
 */
export function afterRecordingEnd(api: alphaTab.AlphaTabApi, audio: HTMLAudioElement): void {
  const loopStart = api.isLooping ? api.player?.playbackRange?.startTick : undefined
  if (loopStart !== undefined) {
    api.tickPosition = loopStart
    // If the loop starts at or past the end too, the recording would end again at once, over and over.
    if (audio.duration - audio.currentTime >= MIN_LOOP_SECONDS) {
      void audio.play().catch(() => {}) // fails if it is paused right away, which is fine
      return
    }
  }
  api.stop()
}

/**
 * Puts the sync points to start with on the score: the stored ones, else the file's own, else the tab's tempo.
 * Returns false for the last. Stored points made for a paired file that is gone do not fit the file's own audio,
 * and the file's own points do not fit a paired file.
 */
export function applyFirstSyncPoints(score: alphaTab.model.Score, sidecar: Sidecar, audioFound: boolean): boolean {
  const pairedFileMissing = sidecar.audioFile !== null && !audioFound
  if (sidecar.syncPoints.length > 0 && !pairedFileMissing) score.applyFlatSyncPoints(sidecar.syncPoints)
  else if (audioFound) score.applyFlatSyncPoints([])
  const synced = score.exportFlatSyncPoints().length > 0
  if (!synced) score.applyFlatSyncPoints(tabTempoPoints(score))
  return synced
}

/**
 * Maps the recording 1:1 onto the tab's own tempo, which is alphaTab's default timing. It needs real points
 * for that: with none, alphaTab 1.9.0 leaves the speed out when it converts audio time to song time, so the
 * cursor and loops go wrong below 100%.
 */
function tabTempoPoints(score: alphaTab.model.Score): FlatSyncPoint[] {
  return alphaTab.midi.MidiFileGenerator.generateSyncPoints(score, true)
    .slice(0, -1) // the last one marks the end of the song and must not be stored
    .map((point) => ({
      barIndex: point.masterBarIndex,
      barOccurence: point.masterBarOccurence,
      barPosition:
        score.masterBars[point.masterBarIndex].tempoAutomations.find((a) => a.value === point.synthBpm)?.ratioPosition ?? 0,
      millisecondOffset: point.syncTime
    }))
}

function scheduleClick(context: AudioContext, at: number, accent: boolean): OscillatorNode {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.frequency.value = accent ? 1500 : 1000
  gain.gain.setValueAtTime(0.5, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(at)
  oscillator.stop(at + 0.05)
  return oscillator
}
