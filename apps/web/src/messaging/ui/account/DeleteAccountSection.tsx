/** The way to delete the account, on the account page (extension `account.sections`). */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import { useSearchParams } from 'react-router'
import { DeleteAccountDialog } from './DeleteAccountDialog'

/** `/profile?delete=1`: the phone app and the website's deletion page link here. */
const OPEN = 'delete'

export function DeleteAccountSection() {
  const [params, setParams] = useSearchParams()
  const open = params.get(OPEN) === '1'
  const show = (next: boolean) =>
    setParams(
      now => {
        const changed = new URLSearchParams(now)
        if (next) changed.set(OPEN, '1')
        else changed.delete(OPEN)
        return changed
      },
      { replace: true }
    )
  return (
    <SectionPanel
      title="Delete your account"
      description="Removes you from every workspace, for good."
    >
      <button
        type="button"
        className="btn btn-outline btn-error btn-sm pointer-coarse:min-h-11"
        onClick={() => show(true)}
      >
        Delete your account
      </button>
      {open && <DeleteAccountDialog onClose={() => show(false)} />}
    </SectionPanel>
  )
}
