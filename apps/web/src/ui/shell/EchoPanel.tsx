/**
 * Echo's one navigation panel, in the slot `navPanel` of the kit's `Layout`: the nav (`ui/nav.ts`
 * with every unit's items) with the conversations after its first group. Below `lg` it is the drawer
 * the menu button opens. The guards and the counts are the kit's; the conversations and the edge to
 * drag are messaging's, through its extension `shell.panel` (`messaging/ui/panel.tsx`).
 */

import { useUiExtensions } from '@rocketflare/kit-ui/components/plugins/plugin-extensions'
import { badgeValueFor } from '@rocketflare/kit-ui/components/shell/SideNav'
import { useAppInfo } from '@rocketflare/kit-ui/hooks/useAppInfo'
import { useNavBadges } from '@rocketflare/kit-ui/hooks/useNavBadges'
import { type NavGuard, useNavGuard } from '@rocketflare/kit-ui/hooks/useNavGuard'
import { useKitUi } from '@rocketflare/kit-ui/kit-ui'
import { KIT_NAV } from '@rocketflare/kit-ui/navigation/kit-nav'
import {
  activeNavTarget,
  filterNavConfig,
  type NavItem,
  navItems,
} from '@rocketflare/kit-ui/navigation/nav-config'
import { usePreloadRoute } from '@rocketflare/kit-ui/navigation/route-preload'
import { type ComponentType, type ReactNode, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { BrandMark } from '@/ui/brand/BrandMark'
import { useIsGuest } from '@/ui/useIsGuest'

/** The kit's `lg`, from which the panel stands beside the page. */
const LG = 1024

interface PanelParts {
  unit: string
  guard: NavGuard
  Conversations: ComponentType<{ hold?: boolean; onChoose?: () => void }>
  /** Under the list, when there is something to offer. */
  Invite: ComponentType
  /** Under that: the reader, as the others see them. */
  Me: ComponentType
  Edge: ComponentType
  /** The nav row an open conversation belongs to. */
  useCurrentRow: () => string | null
}

export interface EchoPanelProps {
  drawer: { open: boolean; close: () => void }
  /** Under the list, always in sight. */
  footer?: ReactNode
}

const noRow = () => null
const noneHidden = (): readonly string[] => []

/** Knowledge and what belongs after it, at the end of the first group in this order. */
const LAST: readonly string[] = [KIT_NAV.knowledge.to, '/flings']

function PanelRow({
  item,
  current,
  badge,
  onChoose,
}: {
  item: NavItem & { to: string }
  current: boolean
  badge?: number
  onChoose: () => void
}) {
  const preload = usePreloadRoute()
  return (
    <li>
      <Link
        to={item.to}
        onClick={onChoose}
        onPointerEnter={() => preload(item.to)}
        onFocus={() => preload(item.to)}
        aria-current={current ? 'page' : undefined}
        data-unread={badge === undefined ? undefined : ''}
        className={`channel-row flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm pointer-coarse:min-h-11 ${
          badge === undefined ? '' : 'font-semibold'
        }`}
      >
        <item.icon className="h-4 w-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {badge !== undefined && (
          <span className="badge badge-primary badge-sm shrink-0 tabular-nums">
            {badge} <span className="sr-only">{item.badgeLabel ?? 'items'}</span>
          </span>
        )}
      </Link>
    </li>
  )
}

/** The drawer takes the focus as it opens, and gives it back as it closes. */
function useDrawerFocus(open: boolean) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = panel.current
    if (!open || !el) return
    const opener = document.activeElement as HTMLElement | null
    let frame = 0
    // The drawer is hidden for its first frames, and what is hidden takes no focus.
    const take = (tries: number) => {
      el.focus({ preventScroll: true })
      if (document.activeElement !== el && tries > 0)
        frame = requestAnimationFrame(() => take(tries - 1))
    }
    take(60)
    return () => {
      cancelAnimationFrame(frame)
      if (el.contains(document.activeElement) && opener?.isConnected) opener.focus()
    }
  }, [open])
  return panel
}

export function EchoPanel({ drawer, footer }: EchoPanelProps) {
  const { nav } = useKitUi()
  const canAccess = useNavGuard()
  const badges = useNavBadges()
  const parts = useUiExtensions('shell.panel')[0] as PanelParts | undefined
  const location = useLocation()
  const { name, version } = useAppInfo()
  const drawerOpen = drawer.open && window.innerWidth < LG
  const panel = useDrawerFocus(drawerOpen)
  const guest = useIsGuest()
  // Rows a unit has no use for just now. One assembly, so the hook is the same on every render.
  const useHidden = (useUiExtensions('nav.hidden')[0] ?? noneHidden) as typeof noneHidden
  const hidden = useHidden()

  // Every entry of this app's nav is a link; one without a page has nothing to open here.
  const groups = filterNavConfig(nav, canAccess).map(node =>
    navItems([node]).filter(
      (item): item is NavItem & { to: string } =>
        // A guest has their conversations and their mentions.
        item.to !== undefined && !hidden.includes(item.to) && (!guest || item.to === '/mentions')
    )
  )
  // One assembly for the app's life, so the hook is the same on every render.
  const openRow = (parts?.useCurrentRow ?? noRow)()
  const activeTo = openRow ?? activeNavTarget(location, groups.flat())
  const [first = [], ...rest] = groups
  // The units' items join the group behind Knowledge, which belongs after them.
  const top = [...first].sort((a, b) => LAST.indexOf(a.to) - LAST.indexOf(b.to))
  const rows = (items: typeof top) => (
    <ul>
      {items.map(item => (
        <PanelRow
          key={item.to}
          item={item}
          current={item.to === activeTo}
          badge={badgeValueFor(item, badges)}
          onChoose={drawer.close}
        />
      ))}
    </ul>
  )
  const below = rest.flat()

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from anything inside it
    <div
      ref={panel}
      tabIndex={-1}
      className="channel-sidebar echo-panel flex h-full flex-col"
      onKeyDown={e => {
        if (e.key !== 'Escape' || !drawerOpen) return
        e.preventDefault()
        drawer.close()
      }}
    >
      {/* `app-nav-brand`: the kit shows it in the drawer where the top bar's brand gives way. */}
      <div className="app-nav-brand hidden h-14 shrink-0 items-center px-4 lg:flex">
        <Link
          to="/"
          onClick={drawer.close}
          className="flex min-w-0 items-center gap-2.5"
          aria-label={name}
        >
          <BrandMark />
          <span className="truncate text-[15px] font-semibold tracking-tight">{name}</span>
        </Link>
      </div>

      {/* `relative` keeps the rows' hidden words inside this list: without it they make the page itself scroll. */}
      <nav aria-label="Main" className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col gap-4 p-2">
          {rows(top)}
          {parts && canAccess([{ domain: parts.unit }, parts.guard]) && (
            <parts.Conversations hold={drawerOpen} onChoose={drawer.close} />
          )}
          {below.length > 0 && (
            <div className="mt-auto border-t border-[color:var(--border-subtle)] pt-2">
              {rows(below)}
            </div>
          )}
        </div>
      </nav>

      {parts && canAccess([{ domain: parts.unit }, parts.guard]) && (
        <>
          <parts.Invite />
          <parts.Me />
        </>
      )}

      {(footer || version) && (
        <div className="shrink-0 border-t border-[color:var(--border-subtle)] px-3 py-2 text-xs text-muted">
          {footer}
          {/* A release number; a dev server and a branch build have none. */}
          {version && /^\d+\.\d+\.\d+$/.test(version) && (
            <p className="px-1 tabular-nums" title="Deployed release">
              v{version}
            </p>
          )}
        </div>
      )}

      {parts && <parts.Edge />}
    </div>
  )
}
