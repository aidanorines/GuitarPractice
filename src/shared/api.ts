// The bridge between the renderer and the main process: the only way the renderer reaches the disk.
// Type-only imports, so the renderer never pulls in main-process code.

import type { Sidecar } from './sidecar'
import type { ScanResult } from './songs'

export interface Api {
  getLibraryRoot(): Promise<string | null>
  /** Opens a folder dialog and saves the choice. Null if the user cancels. */
  chooseLibraryRoot(): Promise<string | null>
  /** Scans the saved library folder. Reports `missing-folder` if none is set or it is gone. */
  scanLibrary(): Promise<ScanResult>
  /** `audio` is null when the song has none, or its audio lies outside the library folder. */
  readSong(gpPath: string): Promise<{ gp: Uint8Array; audio: Uint8Array | null; sidecar: Sidecar; corrupt: boolean }>
  saveSidecar(gpPath: string, s: Sidecar): Promise<void>
  /** Opens a file dialog. Returns the picked file's path relative to the sidecar, after saving it. */
  chooseAudio(gpPath: string): Promise<string | null>
}
