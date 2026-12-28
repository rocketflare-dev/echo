/** What deleting the reader's account would do, and doing it. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  accountDeletionSchema,
  DELETE_ACCOUNT_WORD,
} from '@rocketflare/shared/delete-account/index'
import { useMutation, useQuery } from '@tanstack/react-query'
import { accountDeletionKey } from '../query-keys'
import { forgetBrowser } from './forgetBrowser'

/** Public, so it can be read with no session (`AccountDeletedPage`). */
export const ACCOUNT_DELETED_PATH = '/account-deleted'

export function useAccountDeletion() {
  const plan = useQuery({
    queryKey: accountDeletionKey,
    queryFn: () => api.get('/api/me/deletion', { schema: accountDeletionSchema }),
    // Asked afresh each time: who else is in a workspace changes.
    staleTime: 0,
    gcTime: 0,
  })
  const remove = useMutation({
    mutationFn: async (deleteMessages: boolean) => {
      await api.delete(
        '/api/me',
        { confirm: DELETE_ACCOUNT_WORD, deleteMessages },
        { showErrorToast: false }
      )
      await forgetBrowser()
      // A full load, so nothing held in memory is left.
      window.location.assign(ACCOUNT_DELETED_PATH)
    },
    // A refusal that appeared since the dialog opened is shown by what the server now says.
    onError: error => {
      if (error instanceof ApiError && (error.status === 409 || error.status === 403))
        void plan.refetch()
    },
  })
  return { plan, remove }
}
