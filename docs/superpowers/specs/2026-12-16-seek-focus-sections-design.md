# Seek slider, Focus and saved sections

Approved by the user on 2026-12-16.

**Why:** finding the same part of a song again takes too long. The user wants to skip around like on YouTube, practise one
part on its own, and keep that part as a file.

## What it does

1. **Seek slider** above the transport, for recordings and Tab sound. Dragging shows the time and bar; letting go jumps.
   The loop is shaded on it. Jumping outside the loop clears the loop, like a click outside it on the tab.
2. **Focus.** A loop (dragged bars) shows two buttons next to it: "Focus" and "Save as new tab…". Focus shows only those
   bars and limits the slider to them. "Show whole song" or Esc goes back. Focus is not remembered between visits.
3. **Save as new tab.** Writes a real `.gp` file, with its own practice file, next to the original. It never changes the
   original and never replaces a file. All tracks, the speed, mutes and the loop are kept. A synced song's section plays
   the matching part of the same recording (the audio is not copied). Without sync the section has Tab sound only.

Not included: cutting the audio file, saving a focused view, editing notes.

## Approaches for saving a section

- **A real cut `.gp` file (chosen).** Opens in Guitar Pro and survives if the original moves.
- A bookmark file that points at the original. Simpler and lossless, but breaks if the original moves, and it isn't a tab.

## How

- `src/renderer/section.ts` cuts the score as alphaTab JSON, drops note links that leave the section, and exports with
  `Gp7Exporter`. Tested on 396 eight-bar cuts of the user's 24 `.gp` tabs.
  - The first bar gets the tempo that applies there, and each track the instrument that was active there.
  - Repeats are kept only if the section then plays the same bars, in the same order, as the song does somewhere.
  - alphaTab 1.9.0 writes tempos as whole numbers (91.3 becomes 91), so `gp-tempo.ts` puts the real ones back.
- Sync: one point per played bar, plus one at the very end (`barPosition` 1). Without it alphaTab would spread the last bar
  over the rest of the recording. The sync screen keeps that end point.
  alphaTab's clock also stalls just short of the end, so `player.ts` stops or loops there itself.
- Main process: `createSection` checks the name and the bytes and refuses to overwrite anything.
