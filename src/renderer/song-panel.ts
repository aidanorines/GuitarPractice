// The left side of the song screen: the tracks, and the speed, loop and count-in settings.

import type { model } from '@coderline/alphatab'
import { MAX_SPEED, MIN_SPEED, SPEED_STEP, type PracticeState } from '../shared/sidecar'
import { button, el } from './dom'
import type { Loop } from './loop'

const percent = (speed: number): number => Math.round(speed * 100)

export interface SongPanelActions {
  showTrack(index: number): void
  muteTrack(index: number, muted: boolean): void
  soloTrack(index: number, solo: boolean): void
  setSpeed(speed: number): void
  clearLoop(): void
  setCountIn(on: boolean): void
}

/** Fills `panel` and returns a function that brings it in line with the practice state. */
export function fillSongPanel(
  panel: HTMLElement,
  tracks: model.Track[],
  actions: SongPanelActions
): (practice: PracticeState) => void {
  const rows = tracks.map((track) => trackRow(track, actions))
  const list = el('div', 'track-list')
  list.append(...rows.map((row) => row.element))
  const soundNote = el('p', 'panel-note', 'Mute and solo apply to Tab sound only')

  const slider = el('input', 'speed-slider')
  slider.type = 'range'
  slider.min = String(percent(MIN_SPEED))
  slider.max = String(percent(MAX_SPEED))
  slider.step = String(percent(SPEED_STEP))
  slider.addEventListener('input', () => actions.setSpeed(slider.valueAsNumber / 100))
  const speedValue = el('span')
  const speedLabel = el('label', 'setting')
  speedLabel.append('Speed', speedValue, slider)

  const loopText = el('span')
  const clearLoop = button('Clear', actions.clearLoop)
  clearLoop.setAttribute('aria-label', 'Clear loop')
  const loopRow = el('div', 'setting')
  loopRow.append(loopText, clearLoop)

  const countIn = el('input')
  countIn.type = 'checkbox'
  countIn.addEventListener('change', () => actions.setCountIn(countIn.checked))
  const countInLabel = el('label', 'setting')
  countInLabel.append('Count-in', countIn)

  panel.append(
    el('h2', 'panel-heading', 'Tracks'),
    list,
    soundNote,
    el('h2', 'panel-heading', 'Practice'),
    speedLabel,
    loopRow,
    countInLabel
  )

  return (practice) => {
    for (const row of rows) row.update(practice)
    soundNote.hidden = practice.source !== 'recording'
    slider.value = String(percent(practice.speed))
    speedValue.textContent = `${percent(practice.speed)}%`
    loopText.textContent = practice.loop ? describeLoop(practice.loop) : 'Drag across bars to loop them'
    clearLoop.hidden = practice.loop === null
    countIn.checked = practice.countIn
  }
}

function describeLoop({ startBar, endBar }: Loop): string {
  return startBar === endBar ? `Bar ${startBar + 1}` : `Bars ${startBar + 1}–${endBar + 1}`
}

function trackRow(
  track: model.Track,
  actions: SongPanelActions
): { element: HTMLElement; update(practice: PracticeState): void } {
  const { index } = track
  const label = track.name || `Track ${index + 1}`
  const name = button(label, () => actions.showTrack(index), 'track-name')
  const mute = button('M', () => actions.muteTrack(index, !isOn(mute)), 'track-toggle')
  const solo = button('S', () => actions.soloTrack(index, !isOn(solo)), 'track-toggle')
  mute.title = 'Mute'
  mute.setAttribute('aria-label', `Mute ${label}`)
  solo.title = 'Solo'
  solo.setAttribute('aria-label', `Solo ${label}`)
  const element = el('div', 'track-row')
  element.append(name, mute, solo)
  return {
    element,
    update(practice) {
      setOn(name, practice.shownTrack === index)
      setOn(mute, practice.mutedTracks.includes(index))
      setOn(solo, practice.soloTracks.includes(index))
    }
  }
}

function isOn(toggle: HTMLButtonElement): boolean {
  return toggle.getAttribute('aria-pressed') === 'true'
}

function setOn(toggle: HTMLButtonElement, on: boolean): void {
  toggle.setAttribute('aria-pressed', String(on))
}
