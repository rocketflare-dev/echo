/**
 * The other call only the desktop has: the colour behind the title bar of the window the page is in,
 * so that it goes on from the web app's menu.
 */
import { z } from 'zod'

export const TITLE_BAR_CALL = 'titleBar'
export const titleBarArgs = z.object({ color: z.string().regex(/^#[0-9a-f]{6}$/) })
export type TitleBarArgs = z.infer<typeof titleBarArgs>
