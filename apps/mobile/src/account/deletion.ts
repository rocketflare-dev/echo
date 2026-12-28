/** Deleting one's own account: whether it may be, and what is typed for it. Pure. */
import { DELETE_ACCOUNT_WORD } from '@rocketflare/shared/delete-account/index'
import type { ReadDeletion } from '../server/read'

/** Why not, in words. `null`: they may. */
export function refusalWords({ refused }: Pick<ReadDeletion, 'refused'>): string | null {
  if (refused === null) return null
  if (refused === 'platform_admin')
    return 'You are a platform admin. Another platform admin must remove that right first, then you can delete your account.'
  if (refused === 'hand_over_first')
    return 'Other people use these workspaces and you are the only owner. Make someone else an owner of each first, then delete your account.'
  return 'Your account cannot be deleted now. This app may need an update to say why.'
}

export const isConfirmed = (typed: string) => typed.trim() === DELETE_ACCOUNT_WORD

/** The server ends the session itself, so signing out may be refused. Then who is signed in is asked, which finds nobody. */
export async function deleteThenLeave(steps: {
  remove(): Promise<unknown>
  signOut(): Promise<void>
  refresh(): Promise<unknown>
}) {
  await steps.remove()
  await steps.signOut().catch(steps.refresh)
}
