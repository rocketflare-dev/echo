/** Under a page for someone in no workspace: who they are, signing out, and deleting their account. */
import { SignedInAs } from '@rocketflare/kit-ui/components/identity/AuthCard'
import { Link } from 'react-router'

export function AccountFooter({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <>
      <SignedInAs email={email} onSignOut={onSignOut} />
      {' · '}
      <Link to="/delete-account" className="link link-hover">
        Delete account
      </Link>
    </>
  )
}
