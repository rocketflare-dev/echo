import { type RefObject, useEffect, useState } from 'react'

/** Whether any of it is on the screen now. Yes in a browser that cannot tell. */
export function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [on, setOn] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(seen => setOn(seen.at(-1)?.isIntersecting === true))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return on
}
