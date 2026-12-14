# GuitarPractice: design

Date: 2026-12-13 · Status: approved by the user on 2026-12-13

## Intent

The user practices guitar from tabs. Today they use a paid website: they open a song from their saved list, read the tab to learn it, then press play and play along while the tab plays through the speakers. They want the same thing **on their own PC, free, with no subscription**, using **Guitar Pro files they already have**. They also want the tab to follow a **real recording** of the song, the way Soundslice does it.

Success means the user can open one of their GP files, learn it slowly with a loop, then play along to either the tab's sound or the real recording, without having to pay for anything.

## Goals

1. **Library:** pick a folder once. The app lists every GP file in it, showing title, artist and sync status.
2. **Song screen:** the tab with a moving cursor, plus built-in playback through alphaTab's synthesizer.
3. **Practice controls:** speed from 50–100% with pitch kept, loop a range of bars, count-in, and mute or solo each track (for example, mute the lead guitar and play it yourself).
4. **Recording sync:** pair a song with an audio file on disk. Set up bar markers once, and the cursor follows the recording. Switch between **Recording** and **Tab sound**.
5. **Remembers state:** each song keeps its last speed, loop and track mutes.

## Non-goals
Editing tabs (the user does that in Guitar Pro, MuseScore or TuxGuitar), removing the guitar from recordings (see `docs/research/guitar-removal.md`), YouTube or streaming sources, a fretboard view, AI transcription, PDF scanning, accounts, and cloud sync.

## Anti-goals (it fails even if it technically works when it...)
- **changes or rewrites the user's GP files or audio files.** The app only ever reads them.
- **needs an internet connection or an account to practice.**
- **lets the cursor drift from the recording during play-along with no way to fix it.**

## Constraints
- Windows 11 is the main platform. The app runs offline.
- Root `CLAUDE.md` rules apply. There's no sandbox on native Windows, so running code or tests needs the user's OK. No git commands unless the user asks. Black-box tests live in `tests/blackbox/` and are never edited to make them pass.
- alphaTab can't play its synthesizer and a recording at the same time (see `docs/research/alphatab-sync-and-playback.md`).

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Electron + alphaTab (JS)** | Most complete alphaTab build, with sync points, speed, loop, mute and count-in. Keeping pitch comes from the browser's audio element. Costs: about a 150 MB install and more memory. | **Chosen by the user** |
| B. Native C#/WPF + `AlphaTab.Windows` | Small and native-feeling, but the package lags the core version, backing-track support is unclear, and keeping pitch while slowing down needs a separate library. Windows only. | Rejected |
| C. Plain web page in a browser | Simplest, but the user wants a standalone app. | Rejected |
| (Tauri instead of Electron) | Lighter, but adds Rust for no gain here. | Rejected |

## Decisions the user made
- Desktop app, using web technology in an Electron window.
- Recordings are **audio files on the user's PC**.
- No guitar removal. Build the core app.
- Song screen layout **B**: a side panel holds the tracks and practice settings. The tab fills the rest, and a bottom bar holds the transport.
- The screens shown in the mockups are approved as the target layout:
  - **Library:** folder path, search, and song rows (title, artist, tuning, status badge: *Tab only*, *Audio, not synced*, *Synced*).
  - **Song:** back arrow and title on top. A left panel lists the tracks (mute or solo each) and practice settings (speed, loop, count-in). The tab is on the right with the cursor and loop highlight. A bottom bar has play/pause, the time, and a *Recording / Tab sound* switch.
  - **Sync setup:** the waveform with bar markers above a strip of bar numbers, and buttons *Guess from tab tempo*, *Tap along* and *Play from here*.

## How it works

### Songs on disk
- The user picks a **library folder** once. It's stored in Electron's `userData` settings. The app scans it for `.gp .gp3 .gp4 .gp5 .gpx` files, including subfolders.
- An audio file **pairs automatically** when it has the same base name and is `.mp3`, `.wav`, `.ogg`, `.flac` or `.m4a`. For any other song, the user picks the audio file once.
- Each song gets one **sidecar file** next to its GP file: `<name>.practice.json`. The app writes nothing else into the folder. It holds:
  ```json
  {
    "version": 1,
    "audioFile": "Song.mp3",
    "syncPoints": [{ "barIndex": 0, "barPosition": 0, "barOccurence": 0, "millisecondOffset": 2400 }],
    "practice": { "speed": 0.75, "loop": { "startBar": 12, "endBar": 16 }, "mutedTracks": [0], "soloTracks": [], "countIn": true, "source": "recording" }
  }
  ```
  `audioFile` is relative to the sidecar. Status comes from this file: no audio means *Tab only*, audio with no sync points means *Audio, not synced*, and audio with sync points means *Synced*.
- *(Our call)* A GP8 file that already carries embedded audio and sync data counts as *Synced* with no sidecar.

### Playback
- **Which tab is shown** *(our call)*: clicking a track's name in the panel shows that track's tab. Mute and solo are separate buttons on the row. The shown track is remembered per song (`practice.shownTrack`, default `0`).
- **Tab sound:** `PlayerMode.EnabledSynthesizer`. Track mute and solo apply here.
- **Recording:** the recording drives the cursor through the sidecar's sync points. The first build step settles which alphaTab mode does this (see Risks):
  - preferred: `EnabledBackingTrack`, setting `score.backingTrack.rawAudioFile` and then `score.applyFlatSyncPoints` and `api.updateSyncPoints()`;
  - fallback: `EnabledExternalMedia`, where our own `<audio>` element (with `preservesPitch = true`) is the clock and the app handles looping.
- In Recording mode, track mute and solo have no effect, since the recording is one mixed sound. The panel says so instead of silently ignoring clicks.
- **Speed:** a slider from 50–100% in 5% steps, applied through `api.playbackSpeed`.
- **Loop:** drag across bars in the tab to set a loop. Click outside it or press Esc to clear it. It maps to `playbackRange` and `isLooping`.
- **Count-in:** alphaTab's count-in, on or off per song.
- **Keyboard:** Space plays and pauses. *(Our call)* L toggles the loop, and the up and down arrows change speed by 5%.

### Sync setup
1. *Guess from tab tempo* places one marker per bar from the score's own tempo, offset by where the song starts. It may be built on alphaTab's `MidiFileGenerator.generateSyncPoints`. The user can drag the first marker to set the start.
2. The user plays the recording. Where a marker has drifted, they **drag it** on the waveform, or use **Tap along**: tapping a key on each downbeat re-places markers from that point onward.
3. Changes save to the sidecar right away and apply live through `applyFlatSyncPoints` and `updateSyncPoints`.
- Repeats are handled through `barOccurence`. Each time a bar plays (first pass, second pass, and so on) gets its own marker.
- The waveform comes from Web Audio's `decodeAudioData` and is drawn on a canvas.

### App structure *(our calls, open to the builder)*
- TypeScript, built with `electron-vite`. Plain DOM with no UI framework, since there are only three screens.
- Electron security defaults: `contextIsolation: true` and `nodeIntegration: false`. All disk access goes through a small preload API: list folder, read file, read and write sidecar, and pick file or folder.
- Main process: settings, folder scanning and file I/O. Renderer: alphaTab and the UI.
- The library reads title, artist and tuning with alphaTab's score loader and caches them in `userData`, keyed by path and modified time, so large folders open quickly.

## Risks and the first step
The docs don't confirm the following, so **the first build step is a short spike**: load one of the user's GP files plus an MP3 in Electron and check these four things.
1. Backing-track mode keeps pitch at 50–90% speed.
2. Looping works in backing-track mode.
3. Count-in works with a recording.
4. alphaTab's fonts, soundfont and worker load in a packaged Electron build.

If check 1 or 2 fails, use the external-media fallback above. Everything else in the design stays the same.

## Testing
- Unit tests in `GuitarPractice/tests/unit/` cover the parts with clear inputs and outputs. `tests/blackbox/` is the user's, and the builder doesn't write there. The unit tests cover: folder scanning and audio pairing, reading and writing the sidecar (round trip, unknown or missing fields, a bad file), and the sync-status rules.
- Checked by hand with the user's real GP files: playback, sync accuracy and the UI.
- Running tests needs the user's OK each time, because there's no sandbox on Windows.

## Left to the builder
- How to build *Guess from tab tempo* (`generateSyncPoints` or our own calculation).
- Waveform rendering details, marker snapping and zoom.
- Visual styling beyond the approved layout.
- Installer packaging (`electron-builder` or similar). A Windows build is enough.
