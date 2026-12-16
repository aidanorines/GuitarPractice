# alphaTab: sync to recordings and playback

Researched 2026-12-11 to 2026-12-13 for the GuitarPractice app. Docs read were for alphaTab **1.9.0** (npm `@coderline/alphatab`), the current stable version at the time.

## Decisions made

- **Use alphaTab's JavaScript build inside Electron.** It is the most complete version and has sync points, playback speed, looping, track mute and solo, and count-in.
- **Rejected: native .NET/WPF build (`AlphaTab.Windows`).** Its NuGet package lagged (1.6.0 against 1.9.0 core), backing-track support there was unclear, and keeping pitch while slowing down would have needed a separate audio library.
- **Rejected: Tauri.** It would add Rust for no gain on a personal tool.

## What alphaTab gives us

### File formats
Guitar Pro 3–8 (`.gp3 .gp4 .gp5 .gpx .gp`), MusicXML (`.xml .musicxml .mxl`), Capella and alphaTex.

### Player modes (`alphaTab.PlayerMode`)
| Value | Meaning |
|---|---|
| `Disabled` (0) | no player |
| `EnabledAutomatic` (1) | backing track if the file has one, else the synthesizer |
| `EnabledSynthesizer` (2) | always the MIDI synthesizer |
| `EnabledBackingTrack` (3) | alphaTab plays audio attached to the score. If there is none, playback "completes instantly" |
| `EnabledExternalMedia` (4) | our own media element is the clock. We implement `alphaTab.synth.IExternalMediaHandler` and push time with `(api.player.output as IExternalMediaSynthOutput).updatePosition(ms)` |

In backing-track mode on the web, alphaTab plays through `AudioElementBackingTrackSynthOutput`, a hidden `<audio>` element fed from a blob URL.

**Synth and backing track cannot be heard together.** The docs say: "only either audio will be heard." To switch between the recording and the tab sound, the app changes player mode.

### Attaching a recording to a GP file
```ts
api.scoreLoaded.on(score => {
  score.backingTrack = new alphaTab.model.BackingTrack();
  score.backingTrack.rawAudioFile = audioBytes; // Uint8Array
  score.applyFlatSyncPoints(points);
  api.updateSyncPoints();
});
```
Guitar Pro 8 files with embedded audio and sync data play with no extra code.

### Sync points
- Stored on `MasterBar.syncPoints` as `Automation`s of type `AutomationType.SyncPoint`.
- The flat form, `FlatSyncPoint`, is what we persist:
  - `barIndex`: index into `score.masterBars`
  - `barPosition`: 0..1 within the bar
  - `barOccurence` (the docs' spelling): 0 for the first pass, 1 for the second pass after a repeat, and so on
  - `millisecondOffset`: position in the audio, in ms
- `score.applyFlatSyncPoints(list)` replaces all sync points. `score.exportFlatSyncPoints()` reads them back.
- Call `api.updateSyncPoints()` after changing them. Without that call, alphaTab keeps the sync points it had at load time.
- `MidiFileGenerator.generateSyncPoints` regenerates them from the score. It could be the basis for "Guess from tab tempo". Not verified.

### Speed, looping and count-in
- `api.playbackSpeed`: a multiplier, with 0.1–3.0 supported. The docs say pitch stays fixed for synth playback. **They don't say whether a backing track keeps pitch.**
- `api.playbackRange = { startTick, endTick }` and `api.isLooping`. The docs only show these with the synthesizer. **They don't say whether looping works with a backing track.**
- Count-in volume and metronome volume settings exist. They haven't been checked with a backing track.

### Electron notes
- alphaTab 1.6 fixed a bug where Electron's renderer globals made alphaTab think it was running in Node.js and block `AlphaTabApi`.
- Font locations can be configured with `fontDirectory` and `smuflFontSources`, and data or blob URLs work. Loading from `file://`, the soundfont and web workers in Electron are **not covered by the docs**.

### Media Sync Editor
This is the editor in the alphaTab Playground: drag markers on a waveform, auto-generate a first set, and export them as code or alphaTex. It is not a reusable component, so we build our own and use it as the model for how ours behaves.

## Spike results (Task 1, 2026-12-13, alphaTab 1.9.0, Electron 45)
1. **Pitch:** in backing-track mode alphaTab's hidden `<audio>` element reported `playbackRate = 0.5` and `preservesPitch = true`. In the source, `BackingTrackPlayer.updatePlaybackSpeed` sets the element's `playbackRate`. So pitch is kept. Not yet confirmed by ear.
2. **Loop:** `playbackRange` plus `isLooping` wrapped bars 2–4 in backing-track mode, because `checkForFinish` seeks the audio element back to the start. It also worked in external-media and synth modes.
3. **Count-in: broken with a backing track.** With `countInVolume > 0` in `EnabledBackingTrack`, Play freezes the renderer, stuck in an infinite loop in `MidiFileSequencer.fillMidiEventQueueToEndTime`. The backing-track synth is also a stub, so no clicks would sound anyway. The app plays its own count-in in Recording mode.
4. **Packaged build:** fonts, soundfont, worker and worklet all load when the renderer is served from a custom `app://` scheme. `file://` was avoided.
5. **`generateSyncPoints`** returns only the sync points already on the score, in playback order with one entry per bar occurrence, plus an end marker with occurrence −1. With `createNew = true` it gives only the start, the tempo changes and the end marker. It can't produce a per-bar guess by itself.
- **Also learned:** `playedBeatChanged` doesn't fire in recording modes, so use `playerPositionChanged` with `tickCache.findBeat`. Player times are wall-clock and stretch with speed. `exportFlatSyncPoints()` is ordered by bar, not by playback. `npm install` may skip the Electron binary download; fix it with `node node_modules/electron/install.js`.
- **Decision:** the app uses `PlayerMode.EnabledBackingTrack` for Recording and `EnabledSynthesizer` for Tab sound.

## Song screen findings (Task 6, 2026-12-15, alphaTab 1.9.0)
- **A recording with no sync points is wrong below 100% speed.** `mainTimePositionFromBackingTrack` returns the audio time unchanged when there are no sync points, without dividing by the speed. The app therefore applies `generateSyncPoints(score, true)` (start plus tempo changes) as a 1:1 default. It is never saved. With it, loops and the cursor matched the audio at 60%.
- **Don't set `api.playbackRange`.** It also draws a beat selection that reaches into the next bar, and the source reads beat bounds that are missing when the beat is not rendered. Set `api.player.playbackRange` and `api.tickCache.playbackRange`, and draw the highlight from `boundsLookup.findMasterBarByIndex(i).visualBounds` after `postRenderFinished`.
- **Switching modes works in place:** set `settings.player.playerMode`, then call `api.updateSettings()`. Mute, solo and the loop must be applied again on `playerReady`. alphaTab rewinds to 0 right after that event, so apply them in a microtask.
- alphaTab never revokes the blob URL of a backing track. The app does it on a mode switch and on destroy.
- `api.destroy()` and `updateSettings()` leave no `<audio>` element behind.

## Sync screen findings (Task 7, 2026-12-15, alphaTab 1.9.0)
- **Per-bar times** come from running `MidiFileGenerator` on the score and walking `tickLookup.masterBars` (playing order, with `tempoChanges`). It works in Node, and matches the `synthTime` values of `generateSyncPoints`.
- **`generateSyncPoints(score)` also sorts.** It returns the applied points in playing order with tab time (`synthTime`) and audio time (`syncTime`), so sparse or mid-bar points from Guitar Pro 8 can be interpolated to one per bar.
- **Playback stops where the sync points say the tab ends**, even if the recording goes on. The sync screen sets `api.player.playbackRange` to an end that is never reached.
- **If the recording ends before the tab, playback hangs**: `checkForFinish` looks only at the tab position. `player.ts` handles the audio element's `ended` event: it goes back to the loop start, or stops. A loop that starts past the end of the recording stops too; pressing Play again then plays the recording from 0:00, because Chromium rewinds an ended element.
- **Pausing seeks to the start of the current beat, the first time that beat plays.** Pausing in the second pass of a repeat therefore jumps back to the first pass. `player.ts` goes back to the remembered position after every pause, in both modes. `updateSyncPoints()` seeks too, to stay on the same tick, and the sync screen undoes that itself.
- `OfflineAudioContext(1, 1, 22050).decodeAudioData` decodes without opening a sound device. A 30-minute recording drew correctly on a 32767 px wide canvas.

## Closing the window (final fixes, 2026-12-15, Electron 45)
- Chromium ignores `window.close()` while a `beforeunload` event is still being handled, microtasks included. Call it from a timer.

## Open questions before the spike (answered above)
1. Does backing-track mode keep pitch when `playbackSpeed` is below 1? Chromium's `<audio>` keeps pitch by default (`preservesPitch`), so it probably does. **Fallback:** `EnabledExternalMedia` with our own `<audio>` element and `preservesPitch = true`.
2. Do `playbackRange` and `isLooping` work in backing-track mode? Fallback: external-media mode, where our code handles the loop on the media element.
3. Does count-in work with a backing track?
4. Does alphaTab load its fonts, soundfont and worker in an Electron build without a dev server?

## Sources
- [Audio and video sync guide](https://alphatab.net/docs/guides/audio-video-sync)
- [Media sync editor](https://alphatab.net/docs/guides/media-sync-editor)
- [Sync points at runtime](https://alphatab.net/docs/features/play-sync/sync-points-at-runtime)
- [Backing track audio](https://alphatab.net/docs/features/play-sync/backing-track-audio)
- [Playback speed](https://alphatab.net/docs/features/play-sync/playback-speed)
- [Looping a section](https://alphatab.net/docs/features/play-sync/looping-a-section)
- [PlayerMode reference](https://alphatab.net/docs/reference/types/playermode/)
- [BackingTrackSyncPoint reference](https://alphatab.net/docs/reference/types/synth/backingtracksyncpoint/)
- [Sync points in alphaTex](https://alphatab.net/docs/alphatex/sync-points)
- [Release 1.6](https://alphatab.net/docs/releases/release1_6)
- [AlphaTab on NuGet](https://www.nuget.org/packages/AlphaTab/), [AlphaTab.Windows on NuGet](https://www-0.nuget.org/packages/AlphaTab.Windows)
