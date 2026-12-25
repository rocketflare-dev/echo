/**
 * The settings frame around the pages that are settings sections but keep their own addresses:
 * Agents, the Knowledge base (with its documents and entity pages) and Document search. A layout
 * route in `App.tsx`, so the section navigation stays put while those pages change beneath it.
 */

import { LoadingIndicator } from '@rocketflare/kit-ui/components/shell/LoadingIndicator'
import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router'
import SettingsLayout from './SettingsLayout'
import type { PageSettingsTabId } from './tabs'

/** The section an address sits under. */
function sectionOf(pathname: string): PageSettingsTabId {
  if (pathname.startsWith('/agents')) return 'agents'
  return pathname.startsWith('/search') ? 'document-search' : 'knowledge'
}

export default function SettingsFrame() {
  const { pathname } = useLocation()
  return (
    <SettingsLayout
      framed={{
        tab: sectionOf(pathname),
        children: (
          <Suspense fallback={<LoadingIndicator fullPage />}>
            <Outlet />
          </Suspense>
        ),
      }}
    />
  )
}
