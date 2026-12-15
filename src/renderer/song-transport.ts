// The bottom bar of the song screen: play, position, and what to play along to.

import type { PracticeState } from '../shared/sidecar'
import { button, el } from './dom'
import { formatTime } from './practice-logic'

export interface TransportActions {
  playPause(): void
  setSource(source: PracticeState['source']): void
  pairAudio(): void
  openSync(): void
}

export interface Transport {
  setReady(ready: boolean): void
  setPlaying(playing: boolean): void
  /** Both in song time, so the length does not change with the speed. `bar` is zero-based. */
  setPosition(ms: number, endMs: number, bar: number): void
  setSource(source: PracticeState['source']): void
}

/** `canPair` offers a file picker. A tab with audio of its own needs both that and the source switch if its paired file is gone. */
export function fillTransport(bar: HTMLElement, hasRecording: boolean, canPair: boolean, actions: TransportActions): Transport {
  const play = button('Play', actions.playPause, 'button play-button')
  const position = el('span', 'position')
  const spacer = el('span', 'spacer')

  const recording = button('Recording', () => actions.setSource('recording'))
  const tab = button('Tab sound', () => actions.setSource('tab'))
  const source = el('div', 'source-switch')
  source.setAttribute('role', 'group')
  source.setAttribute('aria-label', 'Play along to')
  source.append(recording, tab)

  const sync = button('Set up sync', actions.openSync)
  if (!hasRecording) {
    sync.disabled = true
    sync.title = 'Pair an audio file first'
  }
  bar.append(play, position, spacer)
  if (hasRecording) bar.append(source)
  if (canPair) bar.append(button('Pair audio…', actions.pairAudio))
  bar.append(sync)

  return {
    setReady(ready) {
      play.disabled = !ready
    },
    setPlaying(playing) {
      play.textContent = playing ? 'Pause' : 'Play'
    },
    setPosition(ms, endMs, barIndex) {
      position.textContent = `${formatTime(ms)} / ${formatTime(endMs)} · Bar ${barIndex + 1}`
    },
    setSource(value) {
      recording.setAttribute('aria-pressed', String(value === 'recording'))
      tab.setAttribute('aria-pressed', String(value === 'tab'))
    }
  }
}
