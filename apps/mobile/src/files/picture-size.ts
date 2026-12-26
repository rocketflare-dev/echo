/**
 * A picture's size in pixels, the way up it is shown, from the start of its file. The list holds its room by it.
 * A camera turns the pixels of a photo on its side and says so beside them (EXIF). Pure.
 */
export interface Size {
  width: number
  height: number
}

/** A photo's own small copy and its colours come before its size. */
export const HEAD_BYTES = 512 * 1024
const MOST = 50_000

const text = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length))

export function pictureSize(bytes: Uint8Array): Size | null {
  try {
    const size = read(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    const fits = (n: number) => n >= 1 && n <= MOST
    return size && fits(size.width) && fits(size.height) ? size : null
  } catch {
    // It ends too early.
    return null
  }
}

function read(bytes: Uint8Array, view: DataView): Size | null {
  if (view.getUint32(0) === 0x89504e47)
    return { width: view.getUint32(16), height: view.getUint32(20) }
  if (text(bytes, 0, 4) === 'GIF8')
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return webp(bytes, view)
  return view.getUint16(0) === 0xffd8 ? jpeg(bytes, view) : null
}

function webp(bytes: Uint8Array, view: DataView): Size | null {
  switch (text(bytes, 12, 4)) {
    case 'VP8 ':
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
    case 'VP8L': {
      const bits = view.getUint32(21, true)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    case 'VP8X': {
      const three = (at: number) => view.getUint16(at, true) + (view.getUint8(at + 2) << 16) + 1
      return { width: three(24), height: three(27) }
    }
    default:
      return null
  }
}

/** The marks that begin a frame, and so say its size: not a table's (C4, CC) nor C8. */
const isFrame = (mark: number) =>
  mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc

function jpeg(bytes: Uint8Array, view: DataView): Size | null {
  let onItsSide = false
  for (let at = 2; ; ) {
    if (view.getUint8(at) !== 0xff) return null
    const mark = view.getUint8(at + 1)
    if (mark === 0xff) {
      at += 1
      continue
    }
    if (isFrame(mark)) {
      const [height, width] = [view.getUint16(at + 5), view.getUint16(at + 7)]
      return onItsSide ? { width: height, height: width } : { width, height }
    }
    if (mark === 0xe1 && text(bytes, at + 4, 4) === 'Exif')
      onItsSide = orientation(view, at + 10) > 4
    at += 2 + view.getUint16(at + 2)
  }
}

/** 1 to 8, as EXIF counts them: from 5 on, the picture is turned a quarter. */
function orientation(view: DataView, tiff: number): number {
  const little = view.getUint16(tiff) === 0x4949
  const list = tiff + view.getUint32(tiff + 4, little)
  const count = view.getUint16(list, little)
  for (let i = 0; i < count; i++) {
    const entry = list + 2 + i * 12
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little)
  }
  return 1
}
