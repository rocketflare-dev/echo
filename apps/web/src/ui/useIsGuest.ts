/**
 * The reader is a guest here, for the shell and the app's pages. Messaging keeps its own
 * (`messaging/ui/guests/useIsGuest`): neither side may import the other's.
 */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { isGuestRole } from '@rocketflare/shared/guests/index'

export const useIsGuest = () => isGuestRole(useAuth().tenant?.role)
