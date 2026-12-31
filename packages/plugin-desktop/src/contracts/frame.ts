/**
 * App edit (Echo). The desktop's call for a page that shows another site in a frame. A Mac asks the app
 * about every frame's address as it does about the page's, so without this the frame opens in the
 * browser. While it is on, web addresses stay in that window. An older app answers it `unavailable`.
 */
import { z } from 'zod'

export const FRAME_CALL = 'frame'
export const frameArgs = z.object({ on: z.boolean() })
export type FrameArgs = z.infer<typeof frameArgs>
