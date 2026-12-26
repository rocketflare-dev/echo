/** Where a picture is on a full screen while it is pinched, dragged and tapped twice. Pure, and run off the main thread. */
export interface Size {
  width: number
  height: number
}
export type Point = {
  x: number
  y: number
}
/** `x` and `y`: how far its middle is from the screen's. */
export type Place = Point & { scale: number }

export const MOST_ZOOM = 6
const TAPPED_ZOOM = 2.5
export const WHOLE: Place = { scale: 1, x: 0, y: 0 }

/** As large as the screen holds all of it. */
export function fitted(picture: Size, screen: Size): Size {
  const scale = Math.min(screen.width / picture.width, screen.height / picture.height)
  return { width: picture.width * scale, height: picture.height * scale }
}

/** How much finer than the screen it is drawn, so that it is sharp when zoomed: no finer than it is, or than a phone holds. */
export const fineness = (picture: Size, fit: Size, density: number) =>
  Math.min(3, Math.max(1, picture.width / (fit.width * density)))

/** Its edges are never dragged past the screen's, and a side that fits stays in the middle. */
export function held({ scale, x, y }: Place, fit: Size, screen: Size): Place {
  'worklet'
  const most = (side: number, room: number) => Math.max(0, (side * scale - room) / 2)
  const [mostX, mostY] = [most(fit.width, screen.width), most(fit.height, screen.height)]
  return {
    scale,
    x: Math.min(mostX, Math.max(-mostX, x)),
    y: Math.min(mostY, Math.max(-mostY, y)),
  }
}

/** Larger or smaller, with what is under the fingers staying there. `focus`: from the middle of the screen. */
export function zoomed(from: Place, by: number, focus: Point): Place {
  'worklet'
  const scale = Math.min(MOST_ZOOM, Math.max(1, from.scale * by))
  const ratio = scale / from.scale
  return {
    scale,
    x: focus.x - (focus.x - from.x) * ratio,
    y: focus.y - (focus.y - from.y) * ratio,
  }
}

/** Two taps: in on what was tapped, or back to all of it. */
export function tappedTwice(from: Place, focus: Point): Place {
  'worklet'
  return from.scale > 1.05 ? { scale: 1, x: 0, y: 0 } : zoomed(from, TAPPED_ZOOM, focus)
}
