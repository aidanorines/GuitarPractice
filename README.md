# GuitarPractice

A local Windows app for practising guitar. It opens Guitar Pro tabs from a folder on your PC, plays them
with a built-in sound, and can play your own recording of the song in step with the tab.
Everything runs offline, and nothing is uploaded.

- Library of the Guitar Pro files in a folder (and its subfolders): `.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`
- Tab view with per-track mute and solo
- Slow-down from 100% to 50% in 5% steps, loop any bars, optional count-in
- Slider to jump anywhere in the song, for the tab sound and recordings
- Focus on a few bars, or save them as a tab of their own
- Play the tab sound or a recording (`.mp3`, `.m4a`, `.wav`, `.flac`, `.ogg`)
- Sync screen to line the tab's bars up with the recording

## Install

Build the installer (see Development), then run `release/GuitarPractice Setup <version>.exe`.
It asks who to install for: keep "Only for me". "Anyone who uses this computer" is greyed out unless the
installer was started as administrator, and the installer never asks for elevation itself. Then pick the folder.

The installer is unsigned, so Windows SmartScreen will warn that it is from an unknown publisher.
Choose "More info", then "Run anyway". Uninstalling removes the app only. Your settings,
tabs, recordings and practice files stay where they are.

## First use

1. Press "Choose folder" and pick the folder that holds your Guitar Pro files.
2. Open a song. A recording with the same name next to the tab (for example `Song.gp5` and `Song.mp3`)
   is paired automatically. Otherwise press "Pair audio…" and pick an audio file inside the library folder.
   If it is the wrong recording, "Change audio…" picks another one.
3. Press "Set up sync", then "Guess from tab tempo" to place a marker for each bar. Use "Tap along" or drag
   the markers until the tab follows the recording, then go back.
4. Choose "Recording" at the bottom of the song screen. It starts on "Tab sound", the built-in sound.
   The bars now follow the recording when you play it.
5. Drag across bars on the tab to loop them. Two buttons appear next to the loop:
   - "Focus" shows only those bars. "Show whole song" or Esc brings the rest back.
   - "Save as new tab…" saves them as a new Guitar Pro file next to the song. If the song is synced, the new tab
     plays its part of the same recording, so keep the recording where it is. A slide or tie that leaves the
     section is cut off.

Keyboard shortcuts, song screen:

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Up / Down | Speed up or down by 5% |
| L | Loop on or off (the bar at the cursor, or the last loop) |
| Esc | Leave Focus, then clear the loop |

Sync screen: Space plays or pauses, T taps a bar while tapping, Left and Right nudge the focused marker.

## What it saves

Your choices for a song (paired recording, sync markers, speed, loop, muted tracks) go in
`<name>.practice.json` next to the tab. The app never changes your Guitar Pro or audio files;
"Save as new tab…" only adds new ones, and never replaces a file.
Tabs with the same name in one folder, such as `Song.gp` and `Song.gp5`, share one practice file.
Give one of them another name if they need their own sync markers and settings.
A practice file it cannot read is copied to `<name>.practice.json.bak` before it is replaced.
The chosen library folder and a scan cache are kept in the app's user-data folder under `%APPDATA%`.

## Development

Needs Node.js. Electron 45, TypeScript and electron-vite.

```
npm install
npm run dev         # run with live reload
npm test            # unit tests
npm run typecheck
npm run build       # compile into out/
npm run pack        # unpacked app in release/win-unpacked
npm run dist        # Windows installer in release/ (unsigned, nothing is published)
```

If `npm run dev` says the Electron binary is missing after `npm install`, run
`node node_modules/electron/install.js`.

## Third-party

Uses [alphaTab](https://www.alphatab.net) (MPL-2.0) to draw and play tabs, the Bravura music font (SIL OFL 1.1)
and the Sonivox soundfont (Apache-2.0). The font and soundfont licence files are inside the installed app, in
`resources\app.asar` under `out\renderer\font` and `out\renderer\soundfont`. The alphaTab notice is at the top of its script in `out\renderer\assets`. Electron and Chromium licences are in
the install folder (`LICENSE.electron.txt`, `LICENSES.chromium.html`).
