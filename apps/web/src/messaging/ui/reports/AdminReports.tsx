/** Every workspace's reports, on Admin → Reports: the extension `admin.reports`. */
import { lazy, Suspense } from 'react'

const ReportList = lazy(() => import('./ReportList').then(m => ({ default: m.ReportList })))

export function AdminReportsSection() {
  return (
    <Suspense fallback={null}>
      <ReportList scope="admin" />
    </Suspense>
  )
}
