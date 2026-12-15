// Reads a recording and draws it as a waveform.

const PIXELS_PER_SECOND = 40
const MAX_CANVAS_WIDTH = 32767 // Chromium leaves wider canvases blank
const DECODE_RATE = 22050 // plenty for a drawing, and half the memory

export interface Recording {
  channels: Float32Array[]
  seconds: number
}

/** Rejects if the bytes are not audio this app can play. */
export async function decodeRecording(audio: Uint8Array): Promise<Recording> {
  // Offline, so it opens no sound device and has nothing to close. decodeAudioData empties the buffer it is
  // given, and the player still needs the original.
  const buffer = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(new Uint8Array(audio).buffer)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  return { channels, seconds: buffer.duration }
}

export function pixelsPerSecond(seconds: number): number {
  return Math.min(PIXELS_PER_SECOND, MAX_CANVAS_WIDTH / seconds)
}

/** The lowest and highest sample behind each pixel column, over all channels. */
export function minMaxColumns(channels: Float32Array[], columns: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(columns)
  const max = new Float32Array(columns)
  const length = channels[0].length
  for (let column = 0; column < columns; column++) {
    const from = Math.floor((column * length) / columns)
    const to = Math.max(from + 1, Math.floor(((column + 1) * length) / columns))
    let low = Infinity
    let high = -Infinity
    for (const samples of channels) {
      for (let i = from; i < to; i++) {
        if (samples[i] < low) low = samples[i]
        if (samples[i] > high) high = samples[i]
      }
    }
    min[column] = low
    max[column] = high
  }
  return { min, max }
}

export function drawWaveform(canvas: HTMLCanvasElement, { channels, seconds }: Recording, height: number): void {
  canvas.width = Math.max(1, Math.floor(seconds * pixelsPerSecond(seconds)))
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return
  context.fillStyle = getComputedStyle(canvas).color
  const { min, max } = minMaxColumns(channels, canvas.width)
  const middle = height / 2
  for (let x = 0; x < canvas.width; x++) {
    const top = middle - max[x] * middle
    context.fillRect(x, top, 1, Math.max(1, (max[x] - min[x]) * middle)) // silence is a thin line
  }
}
