// The bridge between the renderer and the main process: the only way the renderer reaches the disk.
// Type-only imports, so the renderer never pulls in main-process code.

import type { Sidecar } from './sidecar'
import type { ScanResult } from './songs'

export interface PickedAudio {
  /** Relative to the sidecar, with forward slashes. */
  audioFile: string
  /** True if the song has sync points that were made for a different recording. */
  syncFromOtherFile: boolean
}

export interface SongFiles {
  gp: Uint8Array
  /** Null when the song has none, or its audio lies outside the library folder. */
  audio: Uint8Array | null
  /** The file `audio` was read from, relative to the sidecar. The sidecar itself may not name it. */
  audioFile: string | null
  sidecar: Sidecar
  corrupt: boolean
}

export interface Api {
  getLibraryRoot(): Promise<string | null>
  /** Opens a folder dialog and saves the choice. Null if the user cancels. */
  chooseLibraryRoot(): Promise<string | null>
  /** Scans the saved library folder. Reports `missing-folder` if none is set or it is gone. */
  scanLibrary(): Promise<ScanResult>
  readSong(gpPath: string): Promise<SongFiles>
  saveSidecar(gpPath: string, s: Sidecar): Promise<void>
  /** Opens a file dialog and saves the choice. Null if the user cancels or the file is refused. */
  chooseAudio(gpPath: string): Promise<PickedAudio | null>
}
