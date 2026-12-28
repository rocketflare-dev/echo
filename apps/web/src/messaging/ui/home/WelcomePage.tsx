/**
 * `/home`. Someone in no conversation, new to the workspace, gets the welcome: its name, what to do
 * next, the public channels to join, and the ways to start a channel or a direct message. Everyone
 * else gets their Home (`./HomePage`), and a guest their first conversation.
 */
import { PencilSquareIcon, PlusIcon } from '@heroicons/react/24/outline'
import { SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { Link } from 'react-router'
import { useChannelList } from '../channels/hooks/useChannels'
import { GuestHome } from '../guests/GuestHome'
import { useIsGuest } from '../guests/useIsGuest'
import { HomePage } from './HomePage'
import { PublicChannels } from './PublicChannels'

export default function WelcomePage() {
  return useIsGuest() ? <GuestHome /> : <Member />
}

function Member() {
  const list = useChannelList()
  if (list.isPending) return <SkeletonRows />
  return list.data?.items.length === 0 ? <Welcome /> : <HomePage />
}

function Welcome() {
  const { tenant } = useAuth()

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header className="space-y-1">
        <h1 className="break-words text-2xl font-semibold leading-tight">
          Welcome to {tenant?.name}
        </h1>
        <p className="text-muted">Join a channel to follow the conversation, or start your own.</p>
      </header>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/channels?view=new"
          className="btn btn-primary btn-sm gap-2 pointer-coarse:min-h-11"
        >
          <PlusIcon aria-hidden="true" className="h-4 w-4" />
          Create a channel
        </Link>
        <Link to="/channels?view=dm" className="btn btn-sm gap-2 pointer-coarse:min-h-11">
          <PencilSquareIcon aria-hidden="true" className="h-4 w-4" />
          Start a direct message
        </Link>
      </div>
      <PublicChannels />
    </div>
  )
}
