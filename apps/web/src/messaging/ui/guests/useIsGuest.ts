import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { isGuestRole } from '@rocketflare/shared/guests/index'

/**
 * The reader is a guest here (`@rocketflare/shared/guests`). What a guest may not do is not drawn, and
 * what they are refused is not asked for. The server decides; this only keeps the screens honest.
 */
export const useIsGuest = () => isGuestRole(useAuth().tenant?.role)
