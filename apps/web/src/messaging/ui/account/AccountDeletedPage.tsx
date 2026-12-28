/** Where a person lands once their account is going. Public: they have no session any more. */
import { Link } from 'react-router'

export default function AccountDeletedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="surface-panel w-full max-w-md p-6">
        <h1 className="text-xl font-semibold mb-2">Your account is being deleted</h1>
        <p role="status" className="text-secondary mb-4">
          You have been signed out everywhere. The rest takes a few minutes.
        </p>
        <Link to="/login" className="link pointer-coarse:inline-block pointer-coarse:py-3">
          Go to the sign-in page
        </Link>
      </div>
    </main>
  )
}
