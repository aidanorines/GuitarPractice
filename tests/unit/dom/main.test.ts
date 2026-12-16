// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const leaveSong = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('../../../src/renderer/library-view', () => ({ renderLibrary: vi.fn(async () => {}) }))
vi.mock('../../../src/renderer/song-view', () => ({ renderSong: async () => leaveSong }))
vi.mock('../../../src/renderer/sync-view', () => ({ renderSync: vi.fn() }))

// main.ts adds its listener to the window each time it is loaded, so each test takes its own away again.
let onBeforeUnload: (event: Event) => void
let close: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  leaveSong.mockReset()
  document.body.innerHTML = '<div id="app"></div>'
  close = vi.fn()
  vi.stubGlobal('close', close)
  const listen = vi.spyOn(window, 'addEventListener')
  const { showSong } = await import('../../../src/renderer/main')
  onBeforeUnload = listen.mock.calls.find(([type]) => type === 'beforeunload')?.[1] as typeof onBeforeUnload
  listen.mockRestore()
  showSong('C:\\Tabs\\Song.gp')
  await vi.advanceTimersByTimeAsync(0)
})

afterEach(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Asks to close the window. Returns whether it may close right away. */
function askToClose(): boolean {
  return window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
}

it('closes the window once the open screen has saved', async () => {
  let finishSaving = (): void => {}
  leaveSong.mockReturnValue(new Promise((resolve) => (finishSaving = resolve)))
  expect(askToClose()).toBe(false)
  expect(askToClose()).toBe(false) // the user clicks again
  await vi.advanceTimersByTimeAsync(1000)
  expect(close).not.toHaveBeenCalled()
  finishSaving()
  await vi.advanceTimersByTimeAsync(0)
  expect(close).toHaveBeenCalledTimes(1)
  expect(leaveSong).toHaveBeenCalledTimes(1)
  expect(askToClose()).toBe(true)
})

it('does not call close() while the event is still being handled, because Chromium ignores that', async () => {
  leaveSong.mockResolvedValue()
  askToClose()
  for (let i = 0; i < 50; i++) await null // in the browser these run before the event is over
  expect(leaveSong).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(0)
  expect(close).toHaveBeenCalledTimes(1)
})

it('closes after 2 seconds if saving hangs', async () => {
  leaveSong.mockReturnValue(new Promise(() => {}))
  askToClose()
  await vi.advanceTimersByTimeAsync(1999)
  expect(close).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2)
  expect(close).toHaveBeenCalledTimes(1)
  expect(askToClose()).toBe(true)
})

it('closes if saving fails', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  leaveSong.mockRejectedValue(new Error('disk full'))
  askToClose()
  await vi.advanceTimersByTimeAsync(0)
  expect(close).toHaveBeenCalledTimes(1)
  expect(logged).toHaveBeenCalledTimes(1)
  logged.mockRestore()
})

it('closes at once from the library', async () => {
  const { showLibrary } = await import('../../../src/renderer/main')
  leaveSong.mockResolvedValue()
  showLibrary()
  await vi.advanceTimersByTimeAsync(0)
  expect(askToClose()).toBe(true)
  expect(close).not.toHaveBeenCalled()
})
