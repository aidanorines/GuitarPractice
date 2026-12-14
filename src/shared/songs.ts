// Library scan result types. Pure types with no Node imports, so the renderer can use them
// through src/shared/api.ts without pulling in main-process code.

export type SongStatus = 'tab-only' | 'audio-not-synced' | 'synced' | 'unreadable'

export interface SongEntry {
  gpPath: string
  audioPath: string | null
  sidecarPath: string
  title: string
  artist: string
  tuning: string
  status: SongStatus
}

export type ScanResult = { ok: true; songs: SongEntry[] } | { ok: false; reason: 'missing-folder' }
