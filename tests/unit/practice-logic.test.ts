import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { countInClicks, debouncedSaver, formatTenths, formatTime, ignoresShortcut, stepSpeed } from '../../src/renderer/practice-logic'

describe('stepSpeed', () => {
  it('moves by 5% without float noise', () => {
    expect(stepSpeed(0.55, 1)).toBe(0.6)
    expect(stepSpeed(0.75, -1)).toBe(0.7)
  })

  it('stays between 50% and 100%', () => {
    expect(stepSpeed(1, 1)).toBe(1)
    expect(stepSpeed(0.5, -1)).toBe(0.5)
  })
})

describe('countInClicks', () => {
  it('gives one bar of clicks at the tempo, accenting beat 1', () => {
    expect(countInClicks(4, 4, 120, 1)).toEqual({
      clicks: [
        { atSeconds: 0, accent: true },
        { atSeconds: 0.5, accent: false },
        { atSeconds: 1, accent: false },
        { atSeconds: 1.5, accent: false }
      ],
      seconds: 2
    })
  })

  it('stretches with a slower speed', () => {
    expect(countInClicks(3, 4, 120, 0.5).seconds).toBe(3)
  })

  it('clicks the written beat, so 6/8 gives six eighth notes', () => {
    const { clicks, seconds } = countInClicks(6, 8, 120, 1)
    expect(clicks.map((c) => c.atSeconds)).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25])
    expect(seconds).toBe(1.5)
  })
})

describe('formatTenths', () => {
  it('adds tenths, and carries them into the seconds', () => {
    expect([0, 2_400, 59_960, 187_049].map(formatTenths)).toEqual(['0:00.0', '0:02.4', '1:00.0', '3:07.0'])
  })
})

describe('formatTime', () => {
  it('shows minutes and padded seconds, and never goes below zero', () => {
    expect([0, 7_900, 187_000, 600_000, -5].map(formatTime)).toEqual(['0:00', '0:07', '3:07', '10:00', '0:00'])
  })

  it('does not drop a second to float noise', () => {
    expect(formatTime((6000 / 0.7) * 0.7 - 1e-9)).toBe('0:06')
  })
})

describe('ignoresShortcut', () => {
  const el = (tagName: string, isContentEditable = false): { tagName: string; isContentEditable: boolean } => ({
    tagName,
    isContentEditable
  })

  it('ignores every key while typing in a field', () => {
    for (const target of [el('INPUT'), el('TEXTAREA'), el('SELECT'), el('DIV', true)]) {
      expect(ignoresShortcut(target, 'l')).toBe(true)
    }
  })

  it('leaves Space to a focused button but takes the other keys', () => {
    expect(ignoresShortcut(el('BUTTON'), ' ')).toBe(true)
    expect(ignoresShortcut(el('BUTTON'), 'l')).toBe(false)
  })

  it('takes keys when nothing relevant has focus', () => {
    expect(ignoresShortcut(el('BODY'), ' ')).toBe(false)
    expect(ignoresShortcut(null, ' ')).toBe(false)
  })
})

describe('debouncedSaver', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('saves only the latest value, once the changes stop', async () => {
    const save = vi.fn(async (_value: string) => {})
    const saver = debouncedSaver(save, 500, vi.fn())
    saver.schedule('a')
    await vi.advanceTimersByTimeAsync(400)
    saver.schedule('b')
    await vi.advanceTimersByTimeAsync(499)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save.mock.calls).toEqual([['b']])
  })

  it('flush saves a pending value right away and only once', async () => {
    const save = vi.fn(async (_value: string) => {})
    const saver = debouncedSaver(save, 500, vi.fn())
    saver.schedule('a')
    await saver.flush()
    expect(save.mock.calls).toEqual([['a']])
    await vi.advanceTimersByTimeAsync(1000)
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('flush waits for a save that is already running, and never overlaps two saves', async () => {
    const finish: Array<() => void> = []
    const save = vi.fn((_value: string) => new Promise<void>((resolve) => finish.push(resolve)))
    const saver = debouncedSaver(save, 500, vi.fn())
    saver.schedule('a')
    await vi.advanceTimersByTimeAsync(500)
    saver.schedule('b')
    let flushed = false
    const flushing = saver.flush().then(() => {
      flushed = true
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(save.mock.calls).toEqual([['a']])
    finish[0]()
    await vi.advanceTimersByTimeAsync(0)
    expect(save.mock.calls).toEqual([['a'], ['b']])
    expect(flushed).toBe(false)
    finish[1]()
    await flushing
  })

  it('reports a failed save and keeps working', async () => {
    const onError = vi.fn()
    const save = vi.fn(async (_value: string) => {}).mockRejectedValueOnce(new Error('disk full'))
    const saver = debouncedSaver(save, 500, onError)
    saver.schedule('a')
    await saver.flush()
    expect(onError).toHaveBeenCalledTimes(1)
    saver.schedule('b')
    await saver.flush()
    expect(save).toHaveBeenLastCalledWith('b')
  })

  it('saves a failed value again with the next flush', async () => {
    const save = vi.fn(async (_value: string) => {}).mockRejectedValueOnce(new Error('disk full'))
    const saver = debouncedSaver(save, 500, vi.fn())
    saver.schedule('a')
    await saver.flush()
    await saver.flush()
    await saver.flush()
    expect(save.mock.calls).toEqual([['a'], ['a']])
  })

  it('does not bring a failed value back once there is a newer one', async () => {
    let fail = (_error: Error): void => {}
    const save = vi.fn(async (_value: string) => {})
    save.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)))
    const saver = debouncedSaver(save, 500, vi.fn())
    saver.schedule('a')
    void saver.flush()
    saver.schedule('b')
    const flushing = saver.flush() // 'b' now waits for 'a'
    fail(new Error('disk full'))
    await flushing
    await saver.flush()
    expect(save.mock.calls).toEqual([['a'], ['b']])
  })
})
