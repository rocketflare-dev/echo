import { EdgeResizer } from '../EdgeResizer'

/** The thread's left edge. The messages keep 380px (`.thread-sheet` in `ui/index.css`). */
export function ThreadResizer() {
  return (
    <EdgeResizer
      label="Resize the thread"
      storageKey="echo.threadWidth"
      property="--thread-width"
      edge="left"
      initial={384}
      min={320}
      leaves={380}
    />
  )
}
