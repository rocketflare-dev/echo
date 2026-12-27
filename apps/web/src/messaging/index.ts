/** Echo's own domain: channels, direct messages and what is said in them (docs/design/). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { lazyHandler } from '@rocketflare/kit-sdk/units'
import { ASK_ECHO_JOB, ECHO_AGENT, ECHO_PROMPT } from '@rocketflare/shared/at-echo/index'
import { ECHO_OVERSIGHT_SUBJECT } from '@rocketflare/shared/echo-oversight/index'
import {
  DELETE_FILES_JOB,
  INDEX_THREAD_JOB,
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
  PUSH_MESSAGE_JOB,
  PUSH_TEST_JOB,
} from '@rocketflare/shared/messaging/index'
import { channelPictureTarget } from './server/channels/picture'
import { echoAgent } from './server/echo/agent'
import { echoPrompt } from './server/echo/prompt'
import { echoRunSettled } from './server/echo/settled'
import { endStaleReplies } from './server/echo/settled-sweep'
import { messageFileTarget } from './server/files/target'
import { deleteUnsentFiles } from './server/files/unsent'
import { messagingRouter } from './server/routes'
import { searchProviders } from './server/search/providers'
import { indexDueThreads } from './server/search/sweep'

export const messaging = defineDomain({
  id: MESSAGING_ID,
  shared: messagingShared,
  // `desktop`: its contract for speaking to the app around the page, in `ui/notifications/desktop.ts`.
  // `web-knowledge`: the names of its tools, whose answers everyone may read (`echo/services.ts`).
  dependsOn: ['ask-echo', 'desktop', 'web-knowledge'],
  mounts: [['/api/messaging', messagingRouter]],
  // Ask Echo's search, for the chat alone (docs/app/chat.md).
  uploadTargets: [messageFileTarget, channelPictureTarget],
  agents: { [ECHO_AGENT]: echoAgent },
  prompts: { [ECHO_PROMPT]: echoPrompt },
  jobHandlers: {
    [ASK_ECHO_JOB]: lazyHandler(() => import('./server/echo/job'), 'handleAskEcho'),
    [DELETE_FILES_JOB]: lazyHandler(() => import('./server/files/job'), 'handleDeleteFiles'),
    [INDEX_THREAD_JOB]: lazyHandler(
      () => import('./server/search/index-thread'),
      'handleIndexThread'
    ),
    [PUSH_MESSAGE_JOB]: lazyHandler(
      () => import('./server/notifications/job'),
      'handlePushMessage'
    ),
    [PUSH_TEST_JOB]: lazyHandler(() => import('./server/notifications/job'), 'handlePushTest'),
  },
  // Hourly, with the kit's own hourly run.
  scheduledTasks: { '16 * * * *': [deleteUnsentFiles, indexDueThreads, endStaleReplies] },
  eventHandlers: [echoRunSettled],
  extensions: { 'global-search.providers': searchProviders },
  // A job names a channel, and the channel says which workspace: the one read before that is known.
  unscopedAllowlist: {
    'src/messaging/server/search/index-thread.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/notifications/job.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/echo/job.ts': 'finds the workspace of a queued channel id',
  },
  // Channels: the same for every role but `support`, a visiting platform admin, who gets nothing: which channel a person may open is `server/access.ts`'s question.
  grants: {
    owner: can => {
      can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT)
      can('manage', ECHO_OVERSIGHT_SUBJECT)
    },
    admin: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
    member: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
  },
})
