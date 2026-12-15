// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderSong } from '../../../src/renderer/song-view'
import type { Api } from '../../../src/shared/api'
import { defaultSidecar } from '../../../src/shared/sidecar'

// alphaTab's player only runs in a real browser. This one has audio from the tab itself.
vi.mock('../../../src/renderer/player', () => ({
  createPlayer: async () => {
    const event = { on: () => {} }
    const events = ['playerReady', 'playerPositionChanged', 'error', 'postRenderFinished', 'beatMouseDown', 'beatMouseMove', 'beatMouseUp']
    return {
      api: Object.fromEntries(events.map((name) => [name, event])),
      score: { title: 'Song', artist: '', tracks: [] },
      sidecar: defaultSidecar(),
      hasRecording: true,
      onPlayingChanged: () => {},
      destroy: () => {}
    }
  }
}))

it.each([
  ['missing', 'Gone.mp3', null, true],
  ['found', 'Song.mp3', new Uint8Array(1), false],
  ['never chosen', null, null, false]
])('offers to pair again only if the paired file is missing: %s', async (_case, audioFile, audio, offered) => {
  const root = document.createElement('div')
  const files = { gp: new Uint8Array(1), audio, sidecar: { ...defaultSidecar(), audioFile }, corrupt: false }
  window.api = { readSong: async () => files } as unknown as Api
  const close = await renderSong(root, 'C:\\Tabs\\Song.gp', vi.fn(), vi.fn())
  expect(root.textContent?.includes('Pair audio…')).toBe(offered)
  expect(root.textContent).toContain('Recording')
  await close()
})
