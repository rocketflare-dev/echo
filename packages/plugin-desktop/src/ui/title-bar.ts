/** Keeps the window's title bar in the colour of the web app's menu, whichever theme is on. */
import { TITLE_BAR_CALL, type TitleBarArgs } from '../contracts/title-bar'
import { type Shell, send } from './shell'

/** The kit's token for the menu's background. */
const MENU = '--rail-surface'

/** Any CSS colour as `#rrggbb`: a theme writes `oklch(…)`, which a window does not read. */
function hex(color: string): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0, alpha] = context.getImageData(0, 0, 1, 1).data
  if (alpha !== 255) return null
  return `#${[red, green, blue].map(part => part.toString(16).padStart(2, '0')).join('')}`
}

function menuColor(): string | null {
  const probe = document.createElement('i')
  probe.style.cssText = `display:none;background-color:var(${MENU})`
  document.body.appendChild(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  return hex(color)
}

/** Tells the window now and at each change of theme. Returns how to stop. */
export function followMenuColor(shell: Shell): () => void {
  let last: string | null = null
  const tell = () => {
    const color = menuColor()
    if (!color || color === last) return
    last = color
    send(shell, TITLE_BAR_CALL, { color } satisfies TitleBarArgs)
  }
  tell()
  const observer = new MutationObserver(tell)
  observer.observe(document.documentElement, { attributes: true })
  const system = matchMedia('(prefers-color-scheme: dark)')
  system.addEventListener('change', tell)
  return () => {
    observer.disconnect()
    system.removeEventListener('change', tell)
  }
}
