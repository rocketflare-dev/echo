/** `/agents/runs`: the runs tab of the Agents page, with the filters the link carried (`?awaiting=1`). */
import { Navigate, useSearchParams } from 'react-router'

export default function AllRunsPage() {
  const [params] = useSearchParams()
  const next = new URLSearchParams(params)
  next.set('view', 'runs')
  return <Navigate to={`/agents?${next}`} replace />
}
