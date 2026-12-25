import { EmptyState } from '@rocketflare/kit-sdk/ui-kit'
import { Link } from 'react-router'
import { ColumnHeader } from './ColumnHeader'

/** A conversation that is absent, never allowed, no longer allowed or switched off. */
export function NotThere() {
  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">Not found</h1>
      </ColumnHeader>
      <EmptyState
        message="There is nothing here"
        description="The link may be wrong."
        action={
          <Link to="/channels?view=browse" className="btn btn-sm pointer-coarse:min-h-11">
            Browse channels
          </Link>
        }
      />
    </>
  )
}
