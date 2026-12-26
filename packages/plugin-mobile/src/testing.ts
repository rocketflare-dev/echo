/** `./testing`: the shape check, for the app's own gate. Imported by tests only. */
import shapes from './contracts/client-api.shapes.json' with { type: 'json' }
import type { ShapeRecord } from './testing/shapes'

export { signPreview } from './preview-proof'
export { clientShapes } from './testing/client-shapes'
export * from './testing/app-contract'
export * from './testing/shapes'
export const recordedShapes = shapes as unknown as ShapeRecord
