/** `/delete-account`: for someone in no workspace, who has no account page to delete from. */
import { useNavigate } from 'react-router'
import { DeleteAccountDialog } from './DeleteAccountDialog'

export default function DeleteAccountPage() {
  const navigate = useNavigate()
  return (
    <main className="min-h-screen">
      <DeleteAccountDialog onClose={() => navigate('/', { replace: true })} />
    </main>
  )
}
