/**
 * The settings frame around Agents, a settings section that keeps its own addresses. A layout route in
 * `App.tsx`, so the section navigation stays put while those pages change beneath it.
 */

import { LoadingIndicator } from '@rocketflare/kit-ui/components/shell/LoadingIndicator'
import { Suspense } from 'react'
import { Outlet } from 'react-router'
import SettingsLayout from './SettingsLayout'

export default function SettingsFrame() {
  return (
    <SettingsLayout
      framed={{
        tab: 'agents',
        children: (
          <Suspense fallback={<LoadingIndicator fullPage />}>
            <Outlet />
          </Suspense>
        ),
      }}
    />
  )
}
