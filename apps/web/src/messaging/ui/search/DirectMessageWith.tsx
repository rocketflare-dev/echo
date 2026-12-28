/**
 * `/channels?with=<userId>`, where a person found by search leads: the direct message with them,
 * started if there is none. Its own address replaces this one, so Back does not open it again.
 */
import { ApiError, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import {
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { GUEST_NOT_SHARED } from '@rocketflare/shared/guests/index'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ColumnHeader } from '../channels/ColumnHeader'
import { useStartDirectMessage } from '../channels/hooks/useChannels'

/** The server's refusals, in the reader's words. */
const GONE = 'That person is no longer in this workspace.'
const SELF = 'That is you. Choose someone else to message.'
const NOT_SHARED = 'A direct message with a guest needs a private channel you are both in.'

export function DirectMessageWith({ userId }: { userId: string }) {
  const { user } = useAuth()
  const self = user?.id === userId
  const navigate = useNavigate()
  const { mutateAsync } = useStartDirectMessage({ quiet: true })
  const [error, setError] = useState<Error | null>(null)
  const mounted = useRef(false)
  const asked = useRef(false)

  const open = useCallback(() => {
    setError(null)
    // The promise, not `mutate`'s callbacks: those are lost when effects are run twice.
    mutateAsync([userId]).then(
      channel => {
        if (mounted.current) navigate(`/channels/${channel.id}`, { replace: true })
      },
      (failed: Error) => setError(failed)
    )
  }, [mutateAsync, userId, navigate])

  useEffect(() => {
    mounted.current = true
    if (!self && !asked.current) {
      asked.current = true
      open()
    }
    return () => {
      mounted.current = false
    }
  }, [self, open])

  const refused = error instanceof ApiError && error.status === 400
  const closed = error instanceof ApiError && error.code === DIRECT_MESSAGE_CLOSED
  const notShared = error instanceof ApiError && error.code === GUEST_NOT_SHARED
  const said = self
    ? SELF
    : refused
      ? GONE
      : closed
        ? DIRECT_MESSAGE_CLOSED_WORDS
        : notShared
          ? NOT_SHARED
          : error?.message

  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">Direct message</h1>
      </ColumnHeader>
      {said ? (
        <div role="status" className="space-y-3 p-4 text-sm">
          <p>{said}</p>
          <div className="flex flex-wrap gap-2">
            {error && !refused && !closed && !notShared && (
              <button type="button" className="btn btn-sm pointer-coarse:min-h-11" onClick={open}>
                Try again
              </button>
            )}
            <Link to="/channels?view=dm" className="btn btn-sm pointer-coarse:min-h-11">
              New direct message
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3 p-4">
          <span className="sr-only">Opening the conversation</span>
          <SkeletonRows />
        </div>
      )}
    </>
  )
}
