/**
 * The engine of the phone app, for `apps/mobile/` only: it imports React Native, so neither the
 * Worker nor the web app can load it.
 *
 * The app's own screens take their query hooks from here. A second copy of the library would have a
 * second cache, and no provider.
 */
export {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
export { ApprovalScreen } from './ApprovalScreen'
export type { MobileApi } from './api'
export { ChatScreen } from './ChatScreen'
export { ConversationsScreen } from './ConversationsScreen'
export type { MobileColors, MobileConfig } from './config'
export { ApiError, messageOf, OfflineError } from './errors'
export { InboxScreen, useUnreadCount } from './InboxScreen'
export { claimReturnLink, openedBy } from './links'
export { type LiveHandler, useLive, useLiveEvents } from './live/live'
export { askPerson, type Proof } from './lock/ask-person'
export { LockSetting } from './lock/LockSetting'
export { useLock } from './lock/lock'
export { MobileRoot } from './MobileRoot'
export { openConversation, openDecision, openLink, openWeb } from './navigation'
export { type Loaded, loadSaved } from './saved/load'
export type { FolderKind, Saved } from './saved/store'
export { useDraft } from './saved/use-draft'
export { useMobile, useSession } from './session'
export {
  Button,
  ColorsProvider,
  ErrorText,
  Field,
  Input,
  Loading,
  Message,
  OfflineNote,
  ScreenHeader,
  TextButton,
  useColors,
} from './ui'
export type { VersionWords } from './update-gate'
export { useCovered } from './use-covered'
export { WebScreen } from './WebScreen'
