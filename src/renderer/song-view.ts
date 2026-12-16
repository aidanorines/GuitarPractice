// The song screen: tracks and practice settings on the left, the tab on the right, transport below.
// Every practice setting is kept in the song's sidecar, so the next visit starts where this one stopped.

import type { SongFiles } from '../shared/api'
import type { PracticeState, Sidecar } from '../shared/sidecar'
import { button, el, errorText, fileName, messagePanel } from './dom'
import type { Loop } from './loop'
import { createLoopSelection } from './loop-selection'
import { createPlayer } from './player'
import { debouncedSaver, ignoresShortcut, stepSpeed } from './practice-logic'
import { fillSongPanel } from './song-panel'
import { fillTransport } from './song-transport'

const SAVE_DELAY_MS = 500

interface Actions {
  back(): void
  sync(): void
  /** The song now has another audio file, so it must be loaded again. `askAboutSync`: its sync points are for the old one. */
  reload(askAboutSync: boolean): void
}

/**
 * Resolves once the song is open, or the error panel is up, with a cleanup to run before another screen is
 * shown. The cleanup's promise settles when the last change is on disk.
 */
export async function renderSong(
  root: HTMLElement,
  gpPath: string,
  onBack: () => void,
  onSync: () => void
): Promise<() => Promise<void>> {
  const view = el('div', 'song')
  root.replaceChildren(view)
  let close: () => Promise<void> = async () => {}
  let left = false

  async function load(askAboutSync = false): Promise<void> {
    await close()
    close = async () => {}
    if (left) return
    view.replaceChildren(el('p', 'empty', 'Loading…'))
    try {
      const files = await window.api.readSong(gpPath)
      if (left) return
      const actions: Actions = { back: onBack, sync: onSync, reload: (ask) => void load(ask) }
      const closeSong = await openSong(view, gpPath, files, actions, askAboutSync)
      if (left) await closeSong()
      else close = closeSong
    } catch (error) {
      view.replaceChildren(messagePanel("Can't open this file", `${fileName(gpPath)}: ${errorText(error)}`, onBack))
    }
  }

  await load()
  return () => {
    left = true
    return close()
  }
}

async function openSong(
  view: HTMLElement,
  gpPath: string,
  files: SongFiles,
  actions: Actions,
  askAboutSync: boolean
): Promise<() => Promise<void>> {
  const title = el('h1', 'song-heading')
  const header = el('header', 'topbar')
  header.append(button('Back', actions.back), title)
  const notice = el('p', 'notice')
  notice.setAttribute('role', 'status')
  const panel = el('aside', 'song-panel')
  const viewport = el('div', 'song-tab')
  const scoreElement = el('div')
  viewport.append(scoreElement)
  const body = el('div', 'song-body')
  body.append(panel, viewport)
  const footer = el('footer', 'transport')
  // In the page before the player exists, because alphaTab lays the tab out to the width it finds.
  view.replaceChildren(header, notice, body, footer)

  const player = await createPlayer(scoreElement, files.gp, files.audio, files.sidecar)
  const { api, score, hasRecording } = player
  title.textContent = [score.title || fileName(gpPath), score.artist].filter(Boolean).join(' · ')

  // Sync points past this tab's last bar are kept: they may belong to another tab with the same name.
  let sidecar: Sidecar = { ...player.sidecar, syncPoints: files.sidecar.syncPoints }
  let lastLoop: Loop | null = sidecar.practice.loop
  let bar = 0
  const saver = debouncedSaver<Sidecar>(
    (s) => window.api.saveSidecar(gpPath, s),
    SAVE_DELAY_MS,
    (error) => notify(`Can't save your practice settings: ${errorText(error)}`)
  )

  function notify(message: string): void {
    notice.textContent = message
  }

  /** The state as it plays: a song whose recording is missing plays Tab sound, but keeps the saved choice. */
  function current(): PracticeState {
    return hasRecording ? sidecar.practice : { ...sidecar.practice, source: 'tab' }
  }

  function change(patch: Partial<PracticeState>): void {
    sidecar = { ...sidecar, practice: { ...sidecar.practice, ...patch } }
    saver.schedule(sidecar)
    showState()
  }

  function showState(): void {
    const practice = current()
    updatePanel(practice)
    transport.setSource(practice.source)
    selection.show(practice.loop)
  }

  function setSpeed(speed: number): void {
    if (speed === sidecar.practice.speed) return
    change({ speed }) // first, because a recording reports its position again from inside setSpeed
    player.setSpeed(speed)
  }

  function setLoop(loop: Loop | null): void {
    if (loop) lastLoop = loop
    player.setLoop(loop)
    change({ loop })
  }

  function setSource(source: PracticeState['source']): void {
    if (source === current().source) return
    transport.setReady(false)
    player.setSource(source)
    change({ source })
  }

  async function chooseAudio(): Promise<void> {
    await saver.flush() // the main process adds the audio file to the sidecar on disk
    try {
      const picked = await window.api.chooseAudio(gpPath)
      if (picked === null) return
      // Also here, or a failed save that is tried again would put the old file back.
      sidecar = { ...sidecar, audioFile: picked.audioFile }
      change({})
      actions.reload(picked.syncFromOtherFile)
    } catch (error) {
      notify(`Can't pair that file: ${errorText(error)}`)
    }
  }

  const updatePanel = fillSongPanel(panel, score.tracks, {
    showTrack(index) {
      player.showTrack(index)
      change({ shownTrack: index })
    },
    muteTrack(index, muted) {
      player.setTrackMute(index, muted)
      change({ mutedTracks: withIndex(sidecar.practice.mutedTracks, index, muted) })
    },
    soloTrack(index, solo) {
      player.setTrackSolo(index, solo)
      change({ soloTracks: withIndex(sidecar.practice.soloTracks, index, solo) })
    },
    setSpeed,
    clearLoop: () => setLoop(null),
    setCountIn(countIn) {
      player.setCountIn(countIn)
      change({ countIn })
    }
  })
  const transport = fillTransport(footer, hasRecording, files.audio !== null, {
    playPause: player.playPause,
    setSource,
    chooseAudio: () => void chooseAudio(),
    openSync: actions.sync
  })
  const selection = createLoopSelection(api, scoreElement, viewport, setLoop)

  transport.setReady(false)
  transport.setPosition(0, 0, 0)
  player.onPlayingChanged(transport.setPlaying)
  player.onRecordingError(() => notify("Can't play this recording. Switch to Tab sound or choose another file."))
  api.playerReady.on(() => transport.setReady(true)) // fires at once if it is ready already
  api.playerPositionChanged.on((e) => {
    bar = player.barAt(e.currentTick) ?? bar
    // alphaTab's times are wall-clock, so they stretch as the speed drops.
    const { speed } = sidecar.practice
    transport.setPosition(e.currentTime * speed, e.endTime * speed, bar)
  })
  api.error.on((error) => notify(`Something went wrong in the player: ${errorText(error)}`))
  if (files.corrupt) {
    notify("This song's saved settings can't be read, so it starts fresh. Your next change keeps the old file as a .bak copy.")
  }
  if (askAboutSync) {
    const question = syncQuestion(() => {
      sidecar = { ...sidecar, syncPoints: [] }
      player.setSyncPoints([])
      change({})
    })
    notice.after(question)
    question.focus() // the question itself, so that Space still plays the new recording
  }
  showState()

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (ignoresShortcut(document.activeElement as HTMLElement | null, event.key)) return
    const { practice } = sidecar
    switch (event.key) {
      case ' ':
        if (!event.repeat) player.playPause()
        break
      case 'l':
      case 'L':
        // Brings back the last loop, or loops the bar at the cursor if there has been none.
        if (!event.repeat) setLoop(practice.loop ? null : (lastLoop ?? { startBar: bar, endBar: bar }))
        break
      case 'Escape':
        if (practice.loop) setLoop(null)
        break
      case 'ArrowUp':
        setSpeed(stepSpeed(practice.speed, 1))
        break
      case 'ArrowDown':
        setSpeed(stepSpeed(practice.speed, -1))
        break
      default:
        return
    }
    event.preventDefault() // Space and the arrows would scroll the tab
  }

  // A control clicked with the mouse would keep the focus and swallow Space. Keyboard users keep theirs.
  function onClick(event: MouseEvent): void {
    if (event.detail > 0) (document.activeElement as HTMLElement | null)?.blur()
  }

  document.addEventListener('keydown', onKeyDown)
  view.addEventListener('click', onClick)

  return () => {
    document.removeEventListener('keydown', onKeyDown)
    view.removeEventListener('click', onClick)
    player.destroy()
    return saver.flush()
  }
}

/** The sync points are kept until this is answered. */
function syncQuestion(onStartFresh: () => void): HTMLElement {
  const text = 'The sync markers were made for another recording. Keep them?'
  const question = el('div', 'sync-bar')
  question.setAttribute('role', 'group')
  question.setAttribute('aria-label', text)
  question.tabIndex = -1
  question.append(
    el('span', undefined, text),
    button('Keep the sync markers', () => question.remove()),
    button('Start fresh', () => {
      question.remove()
      onStartFresh()
    })
  )
  return question
}

function withIndex(list: number[], index: number, on: boolean): number[] {
  const others = list.filter((i) => i !== index)
  return on ? [...others, index] : others
}
