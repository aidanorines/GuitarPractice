// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderLibrary } from '../../../src/renderer/library-view'
import type { Api } from '../../../src/shared/api'
import type { ScanResult, SongEntry, SongStatus } from '../../../src/shared/songs'

function song(over: Partial<SongEntry> & { gpPath: string }): SongEntry {
  return {
    audioPath: null,
    sidecarPath: over.gpPath + '.sync.json',
    title: 'Untitled',
    artist: '',
    tuning: '',
    status: 'tab-only',
    ...over
  }
}

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    getLibraryRoot: vi.fn(async () => 'C:/Tabs'),
    chooseLibraryRoot: vi.fn(async () => null),
    scanLibrary: vi.fn(async (): Promise<ScanResult> => ({ ok: true, songs: [] })),
    readSong: vi.fn(),
    saveSidecar: vi.fn(),
    chooseAudio: vi.fn(),
    ...over
  } as Api
}

let root: HTMLElement
let onOpen: ReturnType<typeof vi.fn<(gpPath: string) => void>>

beforeEach(() => {
  document.body.replaceChildren()
  root = document.createElement('div')
  document.body.append(root)
  onOpen = vi.fn()
})

async function show(api: Api): Promise<void> {
  window.api = api
  await renderLibrary(root, onOpen)
}

function rows(): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('.song-row')]
}

function titles(): Array<string | null | undefined> {
  return rows().map((r) => r.querySelector('.song-title')?.textContent)
}

function button(label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((b) => b.textContent === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('renderLibrary rows', () => {
  it('shows the exact badge copy for all four statuses, each with its own style hook', async () => {
    const statuses: Array<[SongStatus, string]> = [
      ['synced', 'Synced'],
      ['audio-not-synced', 'Audio, not synced'],
      ['tab-only', 'Tab only'],
      ['unreadable', "Can't open"]
    ]
    const songs = statuses.map(([status], i) => song({ gpPath: `C:/Tabs/s${i}.gp`, title: `Song ${i}`, status }))
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))

    expect(rows().map((r) => r.querySelector('.badge')?.textContent)).toEqual(statuses.map(([, copy]) => copy))
    const classes = rows().map((r) => r.querySelector('.badge')?.className)
    expect(new Set(classes).size).toBe(4)
  })

  it('shows artist and tuning with the "Guitar " prefix stripped, omitting empty parts', async () => {
    const songs = [
      song({ gpPath: 'C:/Tabs/a.gp', title: 'A', artist: 'Band', tuning: 'Guitar Standard Tuning' }),
      song({ gpPath: 'C:/Tabs/b.gp', title: 'B', artist: '', tuning: 'Guitar Drop D' }),
      song({ gpPath: 'C:/Tabs/c.gp', title: 'C', artist: 'Solo', tuning: '' }),
      song({ gpPath: 'C:/Tabs/d.gp', title: 'D', artist: '', tuning: '' })
    ]
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))

    expect(rows().map((r) => r.querySelector('.song-meta')?.textContent)).toEqual([
      'Band · Standard Tuning',
      'Drop D',
      'Solo',
      ''
    ])
  })

  it('falls back to the file name when the title is empty, and sorts by title case-insensitively', async () => {
    const songs = [
      song({ gpPath: 'C:/Tabs/zebra.gp', title: 'zebra' }),
      song({ gpPath: 'C:/Tabs/sub\\apple.gp5', title: '' }),
      song({ gpPath: 'C:/Tabs/Mango.gp', title: 'Mango' })
    ]
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))

    expect(titles()).toEqual(['apple.gp5', 'Mango', 'zebra'])
  })

  it("opens a row with its gpPath on click, including a Can't open row", async () => {
    const songs = [
      song({ gpPath: 'C:/Tabs/ok.gp', title: 'Ok', status: 'synced' }),
      song({ gpPath: 'C:/Tabs/bad.gp', title: 'Bad', status: 'unreadable' })
    ]
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))

    // Sorted: Bad, Ok. Rows are real buttons, so Enter and Space open them natively.
    expect(rows().every((r) => r instanceof HTMLButtonElement)).toBe(true)
    rows()[0].click()
    rows()[1].click()
    expect(onOpen.mock.calls).toEqual([['C:/Tabs/bad.gp'], ['C:/Tabs/ok.gp']])
  })

  it('renders untrusted text literally and creates no elements from it', async () => {
    const evil = '<img src=x onerror=alert(1)>'
    const songs = [song({ gpPath: 'C:/Tabs/evil.gp', title: evil, artist: evil, tuning: evil })]
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))

    expect(root.querySelector('img')).toBeNull()
    expect(titles()).toEqual([evil])
    expect(rows()[0].querySelector('.song-meta')?.textContent).toBe(`${evil} · ${evil}`)
  })
})

describe('renderLibrary top bar and search', () => {
  const songs = [
    song({ gpPath: 'C:/Tabs/one.gp', title: 'Blackbird', artist: 'The Beatles' }),
    song({ gpPath: 'C:/Tabs/two.gp', title: 'Hurt', artist: 'Johnny Cash' }),
    song({ gpPath: 'C:/Tabs/my-riff.gp', title: 'Untitled', artist: '' })
  ]

  it('shows the library folder path', async () => {
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))
    expect(root.querySelector('.folder-path')?.textContent).toBe('C:/Tabs')
  })

  it('filters case-insensitively on title, artist or file name', async () => {
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))
    const search = root.querySelector<HTMLInputElement>('input[type="search"]')!

    type(search, 'BLACK')
    expect(titles()).toEqual(['Blackbird'])
    type(search, 'cash')
    expect(titles()).toEqual(['Hurt'])
    type(search, 'MY-RIFF.GP')
    expect(titles()).toEqual(['Untitled'])
    type(search, '')
    expect(rows()).toHaveLength(3)
  })

  it('shows "No matches" when the search finds nothing', async () => {
    await show(fakeApi({ scanLibrary: async () => ({ ok: true, songs }) }))
    type(root.querySelector<HTMLInputElement>('input[type="search"]')!, 'zzz')
    expect(rows()).toHaveLength(0)
    expect(root.textContent).toContain('No matches')
  })
})

describe('renderLibrary empty and error states', () => {
  it('shows an empty state with Choose folder when no root is set, and does not scan', async () => {
    const api = fakeApi({ getLibraryRoot: async () => null })
    await show(api)
    expect(button('Choose folder')).toBeTruthy()
    expect(root.textContent).not.toContain("Can't find this folder")
    expect(api.scanLibrary).not.toHaveBeenCalled()
  })

  it("shows \"Can't find this folder\" with the path when the folder is missing", async () => {
    await show(
      fakeApi({
        getLibraryRoot: async () => 'D:/gone',
        scanLibrary: async () => ({ ok: false, reason: 'missing-folder' })
      })
    )
    expect(root.textContent).toContain("Can't find this folder")
    expect(root.textContent).toContain('D:/gone')
    expect(button('Choose folder')).toBeTruthy()
  })

  it('shows "No Guitar Pro files in this folder" for a scanned folder with zero songs', async () => {
    await show(fakeApi())
    expect(root.textContent).toContain('No Guitar Pro files in this folder')
    expect(rows()).toHaveLength(0)
  })

  it('shows Scanning… while the scan runs', async () => {
    let finish!: (r: ScanResult) => void
    const pending = new Promise<ScanResult>((resolve) => (finish = resolve))
    window.api = fakeApi({ scanLibrary: () => pending })
    const done = renderLibrary(root, onOpen)
    await vi.waitFor(() => expect(root.textContent).toContain('Scanning…'))
    finish({ ok: true, songs: [] })
    await done
    expect(root.textContent).not.toContain('Scanning…')
  })

  it('shows the error message and a Retry button when the scan rejects, then recovers', async () => {
    const scan = vi
      .fn<Api['scanLibrary']>()
      .mockRejectedValueOnce(new Error('disk exploded'))
      .mockResolvedValue({ ok: true, songs: [song({ gpPath: 'C:/Tabs/x.gp', title: 'Back' })] })
    await show(fakeApi({ scanLibrary: scan }))
    expect(root.textContent).toContain('disk exploded')
    // Retry alone can't fix a vanished drive, so the user can also pick another folder.
    expect(button('Choose folder')).toBeTruthy()

    button('Retry').click()
    await vi.waitFor(() => expect(rows()).toHaveLength(1))
    expect(scan).toHaveBeenCalledTimes(2)
  })

  it('Choose folder rescans after a pick, and does nothing when the dialog is cancelled', async () => {
    const choose = vi.fn<Api['chooseLibraryRoot']>().mockResolvedValueOnce(null).mockResolvedValueOnce('C:/New')
    const scan = vi
      .fn<Api['scanLibrary']>()
      .mockResolvedValueOnce({ ok: false, reason: 'missing-folder' })
      .mockResolvedValueOnce({ ok: true, songs: [song({ gpPath: 'C:/New/n.gp', title: 'Fresh' })] })
    await show(fakeApi({ getLibraryRoot: async () => 'C:/Old', chooseLibraryRoot: choose, scanLibrary: scan }))

    button('Choose folder').click()
    await vi.waitFor(() => expect(choose).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(scan).toHaveBeenCalledTimes(1)

    button('Choose folder').click()
    await vi.waitFor(() => expect(rows()).toHaveLength(1))
    expect(scan).toHaveBeenCalledTimes(2)
    expect(titles()).toEqual(['Fresh'])
  })

  it('shows the new root path after Choose folder', async () => {
    const roots = ['C:/Old', 'C:/New']
    await show(
      fakeApi({
        getLibraryRoot: vi.fn(async () => roots.shift() ?? 'C:/New'),
        chooseLibraryRoot: async () => 'C:/New'
      })
    )
    button('Choose folder').click()
    await vi.waitFor(() => expect(root.querySelector('.folder-path')?.textContent).toBe('C:/New'))
  })
})
