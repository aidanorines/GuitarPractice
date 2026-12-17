// Per-song practice file (<name>.practice.json). Pure data model: no Node or DOM APIs,
// because both the main process and the renderer import it.

export interface FlatSyncPoint {
  barIndex: number
  barPosition: number
  barOccurence: number // spelling matches alphaTab's FlatSyncPoint
  millisecondOffset: number
}

export interface PracticeState {
  speed: number
  loop: { startBar: number; endBar: number } | null
  mutedTracks: number[]
  soloTracks: number[]
  shownTrack: number
  countIn: boolean
  source: 'recording' | 'tab'
}

export interface Sidecar {
  version: 1
  audioFile: string | null
  syncPoints: FlatSyncPoint[]
  practice: PracticeState
}

/** Where the recording of a section ends. Only a section has such a point, at the very end of its last bar. */
export function endPoint(points: FlatSyncPoint[]): FlatSyncPoint | undefined {
  return points.find((point) => point.barPosition === 1)
}

export const MIN_SPEED = 0.5
export const MAX_SPEED = 1
export const SPEED_STEP = 0.05

export function defaultSidecar(): Sidecar {
  return {
    version: 1,
    audioFile: null,
    syncPoints: [],
    practice: {
      speed: 1,
      loop: null,
      mutedTracks: [],
      soloTracks: [],
      shownTrack: 0,
      countIn: false,
      source: 'tab'
    }
  }
}

/** Keeps a speed in range and on a 5% step. */
export function clampSpeed(speed: number): number {
  const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed))
  // Divide by the step count rather than multiplying by 0.05 to avoid float noise (0.6000000000000001).
  return Math.round(clamped / SPEED_STEP) / (1 / SPEED_STEP)
}

export function serializeSidecar(s: Sidecar): string {
  return JSON.stringify(s, null, 2)
}

export function parseSidecar(text: string): { sidecar: Sidecar; corrupt: boolean } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { sidecar: defaultSidecar(), corrupt: true }
  }
  if (!isRecord(raw)) return { sidecar: defaultSidecar(), corrupt: true }

  const defaults = defaultSidecar()
  const practice = isRecord(raw.practice) ? raw.practice : {}
  return {
    sidecar: {
      version: 1,
      audioFile: typeof raw.audioFile === 'string' ? raw.audioFile : defaults.audioFile,
      syncPoints: Array.isArray(raw.syncPoints) ? raw.syncPoints.filter(isSyncPoint).map(pickSyncPoint) : [],
      practice: {
        speed: readSpeed(practice.speed, defaults.practice.speed),
        loop: readLoop(practice.loop),
        mutedTracks: readIndexList(practice.mutedTracks),
        soloTracks: readIndexList(practice.soloTracks),
        shownTrack: isIndex(practice.shownTrack) ? practice.shownTrack : defaults.practice.shownTrack,
        countIn: typeof practice.countIn === 'boolean' ? practice.countIn : defaults.practice.countIn,
        source: practice.source === 'recording' || practice.source === 'tab' ? practice.source : defaults.practice.source
      }
    },
    corrupt: false
  }
}

/** Adapts a sidecar to the score it is opened against, dropping anything that no longer fits. */
export function fitToScore(s: Sidecar, barCount: number, trackCount: number): Sidecar {
  const { loop, mutedTracks, soloTracks, shownTrack } = s.practice
  const trackExists = (i: number): boolean => i < trackCount
  return {
    ...s,
    // A negative occurrence is alphaTab's end marker, which must never be stored.
    syncPoints: s.syncPoints.filter((p) => p.barIndex < barCount && p.barOccurence >= 0),
    practice: {
      ...s.practice,
      loop: loop !== null && loop.endBar < barCount ? loop : null,
      mutedTracks: mutedTracks.filter(trackExists),
      soloTracks: soloTracks.filter(trackExists),
      shownTrack: trackExists(shownTrack) ? shownTrack : 0
    }
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isIndex(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isSyncPoint(v: unknown): v is FlatSyncPoint {
  return (
    isRecord(v) &&
    isIndex(v.barIndex) &&
    isFiniteNumber(v.barPosition) &&
    isIndex(v.barOccurence) && // a negative one is alphaTab's end marker, which must never be stored
    isFiniteNumber(v.millisecondOffset)
  )
}

function pickSyncPoint(p: FlatSyncPoint): FlatSyncPoint {
  return {
    barIndex: p.barIndex,
    barPosition: p.barPosition,
    barOccurence: p.barOccurence,
    millisecondOffset: p.millisecondOffset
  }
}

function readSpeed(v: unknown, fallback: number): number {
  return isFiniteNumber(v) ? clampSpeed(v) : fallback
}

function readLoop(v: unknown): PracticeState['loop'] {
  if (!isRecord(v) || !isIndex(v.startBar) || !isIndex(v.endBar) || v.endBar < v.startBar) return null
  return { startBar: v.startBar, endBar: v.endBar }
}

function readIndexList(v: unknown): number[] {
  return Array.isArray(v) ? v.filter(isIndex) : []
}
