# GuitarPractice implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Windows desktop app that opens the user's Guitar Pro files, plays them with a moving cursor, and syncs them to the user's own audio files, with speed, loop, count-in, and track mute and solo.

**Architecture:** Electron. The main process handles the library folder, file reads and sidecar writes, all behind a preload bridge that checks paths. The renderer runs alphaTab and three plain-DOM screens: Library, Song and Sync. Per-song state lives in `<name>.practice.json` next to each GP file.

**Tech stack:** Electron (current stable), `electron-vite`, TypeScript (strict), `@coderline/alphatab` 1.9.x, `vitest`, `electron-builder`.

**Spec:** `GuitarPractice/docs/superpowers/specs/2026-12-13-guitar-practice-app-design.md`. Background: `GuitarPractice/docs/research/alphatab-sync-and-playback.md`.

## Global constraints
- The app never writes to a GP or audio file. Its only writes into the library are `<name>.practice.json`, plus `<name>.practice.json.bak` (see Task 2).
- It works fully offline.
- `contextIsolation: true` and `nodeIntegration: false`. The renderer touches the disk only through `window.api`.
- GP extensions: `.gp .gp3 .gp4 .gp5 .gpx`. Audio extensions: `.mp3 .wav .ogg .flac .m4a`.
- Speed runs from 0.5 to 1.0 in 0.05 steps.
- **Root CLAUDE.md:** no git command unless the user asks in their message. No sandbox on Windows, so **ask the user before every test run or app launch**. Never touch `tests/blackbox/`. Every "Commit" step below means: ask the user whether to commit. If they say yes, use the Conventional Commit message given.

## Review focus
1. **A GP file that won't parse** (corrupt or unsupported). The library still lists it, marked "Can't open". Opening it shows a message and the app doesn't crash. Tested in Task 3.
2. **A paired audio file that was deleted or renamed.** The status falls back to *Tab only* and the song opens in Tab sound. The sidecar keeps the old `audioFile` until the user picks a new one. Tested in Task 3.
3. **A corrupt or hand-edited sidecar.** The app loads defaults and, before its first write, copies the bad file to `.practice.json.bak`, so it's never silently lost. Tested in Task 2.
4. **The GP file edited after syncing, with fewer bars.** Sync points past the last bar are dropped when loading and the rest are kept. Tested in Task 2.
5. **The library folder is gone**, for example an unplugged drive. The Library screen says so and offers "Choose folder". Tested in Task 3.

---

### Task 1: Scaffold plus playback spike (decision gate)

Answers the four open questions in the research doc, plus a fifth, before any UI gets built on top of them.

**Files:**
- Create: `GuitarPractice/package.json`, `electron.vite.config.ts`, `tsconfig.json`, `vitest.config.ts`
- Create: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/spike.ts` (throwaway, deleted in Task 6)
- Modify: `docs/research/alphatab-sync-and-playback.md` (record the results)

**Interfaces:**
- Produces: a running Electron window (`npm run dev`) and the `npm test` (vitest) script. Also produces the **playback-mode decision**: `backing-track` or `external-media`, recorded in the research doc.

- [ ] **Step 1:** Scaffold with `electron-vite` (vanilla TS template). Add `@coderline/alphatab`. Configure alphaTab's font and soundfont paths so they're bundled (the alphaTab Vite plugin, or copy `font/` and `soundfont/` into the renderer's public dir).
- [ ] **Step 2:** In `spike.ts`, use a file dialog to pick a GP file and an MP3. Render the score, attach the MP3 as `score.backingTrack.rawAudioFile`, apply `MidiFileGenerator.generateSyncPoints` output, and call `api.updateSyncPoints()`. Use `PlayerMode.EnabledBackingTrack`.
- [ ] **Step 3:** Ask the user for permission, then run `npm run dev` with one of their GP files and its MP3. Check and record:
  1. At 0.5, 0.75 and 0.9 speed, the pitch is unchanged (listen).
  2. `playbackRange` plus `isLooping` loops over bars 2–4 with the recording.
  3. Count-in clicks before the recording starts.
  4. Same checks in a packaged build (`npm run build` and electron-builder `--dir`): fonts render and the soundfont plays in Tab sound.
  5. `generateSyncPoints` output is ordered by playback, with one entry per bar occurrence, repeats included. Log it for a score with a repeat.
- [ ] **Step 4:** If check 1 or 2 fails, repeat it with `PlayerMode.EnabledExternalMedia`, driving a plain `<audio>` element (`preservesPitch = true`) and handling the loop in our own code. Record which mode works.
- [ ] **Step 5:** Write the results under "Open questions" in the research doc, then ask the user to review.
- [ ] **Step 6: Commit.** Message: `build: scaffold electron app and record playback spike results`

### Task 2: Sidecar model

**Files:**
- Create: `src/shared/sidecar.ts`
- Test: `tests/unit/sidecar.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface FlatSyncPoint { barIndex: number; barPosition: number; barOccurence: number; millisecondOffset: number }
  export interface PracticeState {
    speed: number; loop: { startBar: number; endBar: number } | null;
    mutedTracks: number[]; soloTracks: number[]; shownTrack: number;
    countIn: boolean; source: 'recording' | 'tab';
  }
  export interface Sidecar { version: 1; audioFile: string | null; syncPoints: FlatSyncPoint[]; practice: PracticeState }
  export function defaultSidecar(): Sidecar
  export function parseSidecar(text: string): { sidecar: Sidecar; corrupt: boolean }
  export function serializeSidecar(s: Sidecar): string            // pretty JSON, 2 spaces
  export function fitToScore(s: Sidecar, barCount: number, trackCount: number): Sidecar
  ```

- [ ] **Step 1: Write the failing tests**
  - `defaultSidecar()` equals `{ version: 1, audioFile: null, syncPoints: [], practice: { speed: 1, loop: null, mutedTracks: [], soloTracks: [], shownTrack: 0, countIn: false, source: 'tab' } }`.
  - Round trip: `parseSidecar(serializeSidecar(s)).sidecar` deep-equals `s`, and `corrupt` is `false`.
  - `parseSidecar('{nope')` gives `corrupt: true` and the default sidecar.
  - Missing fields are filled from defaults. Unknown fields are dropped. `corrupt` is `false`.
  - `speed` of `0.3`, `1.7` and `0.62` parse as `0.5`, `1` and `0.6`. Values are clamped and then snapped to 0.05.
  - `fitToScore` with `barCount = 10` drops sync points with `barIndex >= 10` and keeps the rest in order. A loop with `endBar >= 10` becomes `null`. Tracks `>= trackCount` are removed from muted and solo, and `shownTrack` resets to 0.
- [ ] **Step 2:** Ask the user for permission, then run `npx vitest run tests/unit/sidecar.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/shared/sidecar.ts`. Validate each field by hand, with no schema library.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sidecar): add per-song practice file model`

### Task 3: Library scan (main process)

**Files:**
- Create: `src/main/library.ts`
- Test: `tests/unit/library.test.ts` (builds fixture folders under `os.tmpdir()`)

**Interfaces:**
- Consumes: `parseSidecar` and `Sidecar` (Task 2).
- Produces:
  ```ts
  export type SongStatus = 'tab-only' | 'audio-not-synced' | 'synced' | 'unreadable';
  export interface SongEntry {
    gpPath: string; audioPath: string | null; sidecarPath: string;
    title: string; artist: string; tuning: string; status: SongStatus;
  }
  export function findAudio(gpPath: string, sidecar: Sidecar | null, existing: Set<string>): string | null
  export function songStatus(audioPath: string | null, syncPointCount: number, embeddedSynced: boolean): SongStatus
  export function scanLibrary(root: string, cacheFile: string): Promise<{ ok: true; songs: SongEntry[] } | { ok: false; reason: 'missing-folder' }>
  ```
  Metadata (`title`, `artist`, `tuning`, embedded audio) comes from `alphaTab.importer.ScoreLoader.loadScoreFromBytes` run in Node. It's cached in `cacheFile` and keyed by `gpPath` plus `mtimeMs`. `title` falls back to the file name. `tuning` uses the first track's tuning name, or empty.

- [ ] **Step 1: Write the failing tests**
  - `findAudio`: the sidecar's `audioFile`, if it exists, wins over a same-name audio file. If the sidecar's file is missing, it falls back to a same-name audio file. If neither exists, it returns `null`.
  - `songStatus(null, 0, false)` → `'tab-only'`. `(path, 0, false)` → `'audio-not-synced'`. `(path, 3, false)` → `'synced'`. `(null, 0, true)` → `'synced'`.
  - `scanLibrary` on a fixture with nested folders finds `.gp` and `.gp5` files and ignores `.txt`, `.mp3` and `.practice.json` files.
  - A file named `broken.gp` containing random bytes is returned with `status: 'unreadable'` and the scan doesn't throw. *(Review focus 1)*
  - A sidecar pointing to a deleted `Song.mp3`, with no same-name audio, gives `'tab-only'`. *(Review focus 2)*
  - A `root` that doesn't exist gives `{ ok: false, reason: 'missing-folder' }`. *(Review focus 5)*
  - A second scan with unchanged mtimes doesn't re-parse. Spy on the loader.
- [ ] **Step 2:** Ask for permission, then run `npx vitest run tests/unit/library.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/main/library.ts`. Add a tiny `.gp5` fixture to `tests/unit/fixtures/`, saved from TuxGuitar or one of the user's files with their OK.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(library): scan folder, pair audio, compute song status`

### Task 4: Settings, IPC bridge and path guard

**Files:**
- Create: `src/main/paths.ts`, `src/main/settings.ts`, `src/main/ipc.ts`
- Modify: `src/main/index.ts` (register IPC), `src/preload/index.ts` (expose `window.api`)
- Create: `src/shared/api.ts` (the `Api` type shared by preload and renderer)
- Test: `tests/unit/paths.test.ts`, `tests/unit/sidecar-write.test.ts`

**Interfaces:**
- Consumes: `scanLibrary` (Task 3), and `Sidecar`, `parseSidecar` and `serializeSidecar` (Task 2).
- Produces:
  ```ts
  // src/main/paths.ts
  export function isInside(root: string, p: string): boolean   // after path.resolve, case-insensitive on win32
  // src/main/ipc.ts
  export function writeSidecarSafe(sidecarPath: string, s: Sidecar): Promise<void>
  // src/shared/api.ts: window.api
  export interface Api {
    getLibraryRoot(): Promise<string | null>;
    chooseLibraryRoot(): Promise<string | null>;             // folder dialog, then saved to settings
    scanLibrary(): ReturnType<typeof scanLibrary>;
    readSong(gpPath: string): Promise<{ gp: Uint8Array; audio: Uint8Array | null; sidecar: Sidecar; corrupt: boolean }>;
    saveSidecar(gpPath: string, s: Sidecar): Promise<void>;
    chooseAudio(gpPath: string): Promise<string | null>;     // file dialog. Returns a path relative to the sidecar, and saves it
  }
  ```
  Every handler rejects any path outside the library root with `isInside`. Settings are stored as JSON in `app.getPath('userData')/settings.json`.

- [ ] **Step 1: Write the failing tests**
  - `isInside('C:\\Lib', 'C:\\Lib\\a\\b.gp')` → true. `'C:\\Lib\\..\\x.gp'` → false. `'C:\\Library2\\x.gp'` → false. `'c:\\lib\\A.gp'` → true.
  - `writeSidecarSafe` over an existing file that `parseSidecar` marks corrupt first copies it to `<path>.bak`, then writes. Over a valid file, it writes no `.bak`. *(Review focus 3)*
  - `writeSidecarSafe` writes to a temp file and then renames it, so a crash mid-write never leaves a half-written sidecar. Assert that no `*.tmp` files are left after the write.
- [ ] **Step 2:** Ask for permission, then run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `readSong` calls `fitToScore` in the renderer after parsing (see Task 6), not in main.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(ipc): add guarded file bridge and settings`

### Task 5: Library screen

**Files:**
- Create: `src/renderer/main.ts` (screen switching: `showLibrary()`, `showSong(gpPath)`, `showSync(gpPath)`), `src/renderer/library-view.ts`, `src/renderer/styles.css`

**Interfaces:**
- Consumes: `window.api` (Task 4) and `SongEntry` (Task 3).
- Produces: `renderLibrary(el: HTMLElement, onOpen: (gpPath: string) => void): Promise<void>`

- [ ] **Step 1:** Build the screen from the approved mockup: a top bar with the folder path, a "Choose folder" button and a search box that filters by title, artist or file name. Song rows show the title, the artist with the tuning, and a status badge with the copy *Synced*, *Audio, not synced*, *Tab only* or *Can't open*. With no root set, show an empty state with "Choose folder". With `missing-folder`, show "Can't find this folder" plus "Choose folder". Show the text with `textContent`, never `innerHTML`, since file names are untrusted.
- [ ] **Step 2:** Ask for permission, then run `npm run dev` against the user's folder and check every badge state and both empty states by hand.
- [ ] **Step 3: Commit.** Message: `feat(ui): add library screen`

### Task 6: Song screen and player

**Files:**
- Create: `src/renderer/player.ts`, `src/renderer/song-view.ts`
- Delete: `src/renderer/spike.ts`
- Test: `tests/unit/loop.test.ts`

**Interfaces:**
- Consumes: `window.api`, `Sidecar`, `fitToScore`, and the playback-mode decision from Task 1.
- Produces:
  ```ts
  // player.ts: hides the backing-track vs external-media choice from Task 1
  export interface Player {
    api: alphaTab.AlphaTabApi;
    hasRecording: boolean;                          // true if audio was passed in, or the GP8 file has embedded audio (score.backingTrack)
    setSource(source: 'recording' | 'tab'): void;   // 'recording' needs hasRecording
    setSyncPoints(points: FlatSyncPoint[]): void;   // applyFlatSyncPoints + updateSyncPoints
    setSpeed(speed: number): void;
    setLoop(loop: { startBar: number; endBar: number } | null): void;
    setCountIn(on: boolean): void;
    setTrackMute(index: number, muted: boolean): void;
    setTrackSolo(index: number, solo: boolean): void;
    showTrack(index: number): void;
    destroy(): void;
  }
  export function createPlayer(el: HTMLElement, gp: Uint8Array, audio: Uint8Array | null, sidecar: Sidecar): Promise<Player>
  // loop math, pure
  export function barRangeToTicks(masterBarStarts: number[], lastBarEndTick: number, loop: { startBar: number; endBar: number }): { startTick: number; endTick: number }
  // song-view.ts
  export function renderSong(el: HTMLElement, gpPath: string, onBack: () => void, onSync: () => void): Promise<void>
  ```

- [ ] **Step 1: Write the failing test** for `barRangeToTicks`. With starts `[0, 3840, 7680, 11520]` and a last-bar end of `15360`: bars 1–2 give `{ startTick: 3840, endTick: 11520 }`, and bars 3–3 give `{ startTick: 11520, endTick: 15360 }`.
- [ ] **Step 2:** Ask, run, and expect FAIL. Implement it. Run again and expect PASS.
- [ ] **Step 3:** Build `song-view.ts` with layout B. The left panel lists tracks: the name shows that track, and there are mute and solo toggles. The panel also holds a speed slider (50–100%, step 5), the loop readout ("Bars 12–16", with a clear button) and a count-in toggle. On the right is the alphaTab tab. The bottom bar has play/pause, the time, and a *Recording / Tab sound* switch, which is hidden when `!player.hasRecording` and offers "Pair audio…" instead (`api.chooseAudio`). A "Set up sync" button goes to the Sync screen.
  - Loop by dragging across bars: use alphaTab's `beatMouseDown`, `beatMouseMove` and `beatMouseUp` events and map each beat to its master bar index. Esc or a click outside clears the loop.
  - In Recording mode, the track toggles show the note "Mute and solo apply to Tab sound only".
  - Keys: Space plays and pauses, L toggles the loop, and ↑/↓ change speed by ±5%. Ignore keys while focus is in an input.
  - Every change calls `api.saveSidecar`, debounced by 500 ms. Run `fitToScore(sidecar, score.masterBars.length, score.tracks.length)` once after load. *(Review focus 4)*
  - If parsing fails, show "Can't open this file" with a Back button. *(Review focus 1)*
- [ ] **Step 4:** Ask, then check by hand with the user's files: every control, the state remembered after reopening, a song with no audio, and a song whose audio was deleted.
- [ ] **Step 5: Commit.** Message: `feat(ui): add song screen with practice controls`

### Task 7: Sync setup screen

**Files:**
- Create: `src/renderer/sync-view.ts`, `src/shared/tap.ts`
- Test: `tests/unit/tap.test.ts`

**Interfaces:**
- Consumes: `Player` (Task 6), `window.api.saveSidecar`, and `FlatSyncPoint`.
- Produces:
  ```ts
  // tap.ts, pure
  export function guessFromTempo(generated: FlatSyncPoint[], startOffsetMs: number): FlatSyncPoint[]  // shifts every point by startOffsetMs - generated[0].millisecondOffset
  export function applyTaps(points: FlatSyncPoint[], fromIndex: number, tapTimesMs: number[]): FlatSyncPoint[]
  export function moveMarker(points: FlatSyncPoint[], index: number, ms: number): FlatSyncPoint[]
  export function renderSync(el: HTMLElement, gpPath: string, onDone: () => void): Promise<void>
  ```
  `points` is in playback order, as confirmed by spike check 5. `applyTaps` sets the `millisecondOffset` of `points[fromIndex + k]` to `tapTimesMs[k]` and shifts every later point by the same amount as the last tapped one, so the bars after the taps stay in line.

- [ ] **Step 1: Write the failing tests**
  - `guessFromTempo` with generated offsets `[0, 2000, 4000]` and a start of `2400` gives `[2400, 4400, 6400]`.
  - `applyTaps` on offsets `[0, 2000, 4000, 6000]`, with `fromIndex` 1 and taps `[2100, 4300]`, gives `[0, 2100, 4300, 6300]`.
  - `moveMarker` on `[0, 2000, 4000]`, index 1, to `2500` gives `[0, 2500, 4000]`. Moving it to `4100` or `-5` is clamped between its neighbours (exclusive by 1 ms): `3999` and `1`.
- [ ] **Step 2:** Ask, run, and expect FAIL. Implement it. Run again and expect PASS.
- [ ] **Step 3:** Build the screen from the approved mockup. Draw the waveform on a `<canvas>` from `AudioContext.decodeAudioData` (min/max per pixel column). Draw a marker per sync point, labelled "Bar n", with "(2nd)" for `barOccurence` 1. The markers can be dragged and call `moveMarker`. Buttons:
  - **Guess from tab tempo:** confirms first if markers already exist.
  - **Tap along:** plays from the selected marker, records a timestamp for each tap of T, and calls `applyTaps` when stopped.
  - **Play from here.**
  - Also show the "Song starts at m:ss.s" readout.
  Every change calls `player.setSyncPoints` and `api.saveSidecar`.
- [ ] **Step 4:** Ask, then sync one of the user's songs end to end and check that the cursor stays on the beat through the whole song at 100% and 60%.
- [ ] **Step 5: Commit.** Message: `feat(ui): add sync setup screen`

### Task 8: Windows installer

**Files:**
- Create: `electron-builder.yml`
- Modify: `package.json` (add a `dist` script)

- [ ] **Step 1:** Configure electron-builder: an NSIS target, `appId` `local.guitarpractice`, product name `GuitarPractice`, and alphaTab's fonts and soundfont unpacked from asar if the spike showed that's needed.
- [ ] **Step 2:** Ask, then run `npm run dist`. Install the app, launch it from the Start menu, and repeat the Task 6 manual check offline (Wi-Fi off).
- [ ] **Step 3: Commit.** Message: `build: add windows installer`
