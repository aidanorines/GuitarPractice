// alphaTab 1.9.0's Gp7Exporter writes tempos as whole numbers, so 91.3 becomes 91. This puts the real tempos
// back into the score inside the exported file, which is a zip.

const SCORE_ENTRY = 'Content/score.gpif'
const LOCAL_HEADER = 30
const CENTRAL_HEADER = 46
const END_RECORD = 22 // alphaTab writes no archive comment, so this is always the size of the last record

/** `tempos` are all the tempo changes in the score, in order. */
export async function restoreTempos(gp: Uint8Array<ArrayBuffer>, tempos: number[]): Promise<Uint8Array<ArrayBuffer>> {
  if (tempos.every(Number.isInteger)) return gp
  return editEntry(gp, SCORE_ENTRY, (xml) => {
    let next = 0
    const edited = xml.replace(/(<Type>Tempo<\/Type>[\s\S]*?<Value>)[^<]*/g, (_all, before: string) => `${before}${tempos[next++]} 2`)
    if (next !== tempos.length) throw new Error('Unexpected tempos in the exported tab')
    return edited
  })
}

async function editEntry(
  zip: Uint8Array<ArrayBuffer>,
  name: string,
  edit: (text: string) => string
): Promise<Uint8Array<ArrayBuffer>> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - END_RECORD
  const centralStart = view.getUint32(end + 16, true)
  const central = zip.slice(centralStart, end)
  const centralView = new DataView(central.buffer)

  for (let at = 0, next = 0; at < central.length; at = next) {
    const nameLength = centralView.getUint16(at + 28, true)
    next = at + CENTRAL_HEADER + nameLength + centralView.getUint16(at + 30, true) + centralView.getUint16(at + 32, true)
    if (new TextDecoder().decode(central.subarray(at + CENTRAL_HEADER, at + CENTRAL_HEADER + nameLength)) !== name) continue

    const localStart = centralView.getUint32(at + 42, true)
    const dataStart = localStart + LOCAL_HEADER + view.getUint16(localStart + 26, true) + view.getUint16(localStart + 28, true)
    const dataEnd = dataStart + centralView.getUint32(at + 20, true)
    const text = new TextDecoder().decode(await pipe(zip.slice(dataStart, dataEnd), new DecompressionStream('deflate-raw')))
    const content = new TextEncoder().encode(edit(text))
    const packed = await pipe(content, new CompressionStream('deflate-raw'))

    const header = zip.slice(localStart, dataStart)
    for (const [target, offset] of [[new DataView(header.buffer), 14], [centralView, at + 16]] as const) {
      target.setUint32(offset, crc32(content), true)
      target.setUint32(offset + 4, packed.length, true)
      target.setUint32(offset + 8, content.length, true)
    }
    const grownBy = packed.length - (dataEnd - dataStart)
    for (let other = 0; other < central.length; ) {
      const offset = centralView.getUint32(other + 42, true)
      if (offset > localStart) centralView.setUint32(other + 42, offset + grownBy, true)
      other += CENTRAL_HEADER + centralView.getUint16(other + 28, true) + centralView.getUint16(other + 30, true) + centralView.getUint16(other + 32, true)
    }
    const endRecord = zip.slice(end)
    new DataView(endRecord.buffer).setUint32(16, centralStart + grownBy, true)
    const parts = [zip.slice(0, localStart), header, packed, zip.slice(dataEnd, centralStart), central, endRecord]
    return new Uint8Array(await new Blob(parts).arrayBuffer())
  }
  throw new Error(`${name} is missing from the exported tab`)
}

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  through: CompressionStream | DecompressionStream
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer())
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}
