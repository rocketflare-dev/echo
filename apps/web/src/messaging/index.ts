/** Echo's own domain: channels, direct messages and what is said in them (docs/design/). */
import { toolCtx } from '@rocketflare/kit-sdk/ai'
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { lazyHandler } from '@rocketflare/kit-sdk/units'
import {
  EARLIER_ANSWER_JOB,
  EARLIER_ANSWER_PROMPT,
} from '@rocketflare/shared/answered-before/index'
import { ASK_ECHO_JOB, ECHO_AGENT, ECHO_PROMPT } from '@rocketflare/shared/at-echo/index'
import { DELETE_ACCOUNT_JOB } from '@rocketflare/shared/delete-account/index'
import { ECHO_OVERSIGHT_SUBJECT } from '@rocketflare/shared/echo-oversight/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  DELETE_FILES_JOB,
  INDEX_THREAD_JOB,
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
  PUSH_MESSAGE_JOB,
  PUSH_TEST_JOB,
} from '@rocketflare/shared/messaging/index'
import { CHAT_FACTS_SUBJECT, READ_CHAT_JOB } from '@rocketflare/shared/pause-reading/index'
import { CHECK_ACTIVE_JOB } from '@rocketflare/shared/presence/index'
import { NOTICE_JOB, NOTICING_SUBJECT } from '@rocketflare/shared/signals-reading/index'
import { channelPictureTarget } from './server/channels/picture'
import { finishAccountDeletions } from './server/delete-account/sweep'
import { earlierAnswerPrompt } from './server/earlier-answers/prompt'
import { echoAgent } from './server/echo/agent'
import { echoPrompt } from './server/echo/prompt'
import { echoRunSettled } from './server/echo/settled'
import { endStaleReplies } from './server/echo/settled-sweep'
import { readDueChat } from './server/facts/sweep'
import { messageFileTarget } from './server/files/target'
import { deleteUnsentFiles } from './server/files/unsent'
import { linkJoining } from './server/joining-page/link'
import { noticeDue } from './server/noticing/sweep'
import { listAllReports, settleAnyReport } from './server/reports/admin'
import { deleteOldReports } from './server/reports/sweep'
import { isReviewer } from './server/reviewer/account'
import { messagingRouter } from './server/routes'
import { peopleSearchList, searchLists } from './server/search/lists'
import { indexDueThreads } from './server/search/sweep'

export const messaging = defineDomain({
  id: MESSAGING_ID,
  shared: messagingShared,
  // `desktop`: its contract for speaking to the app around the page, in `ui/notifications/desktop.ts`.
  dependsOn: ['ask-echo', 'desktop'],
  mounts: [['/api/messaging', messagingRouter]],
  publicMounts: [
    [
      '/api/hooks/messaging',
      () => import('./server/public-routes').then(m => m.messagingPublicRouter),
      { rateLimit: { max: 60, windowSeconds: 60 } },
    ],
    // Apps post here with a key (docs/app/apps.md). Each app has a limit of its own too.
    [
      '/api/hooks/messaging/apps',
      () => import('./server/apps/public-routes').then(m => m.appsPublicRouter),
      { rateLimit: { max: 600, windowSeconds: 60 } },
    ],
  ],
  // A community channel's page: who its sign-in link brings into the workspace.
  linkJoining,
  // Ask Echo's search, for the chat alone (docs/app/chat.md).
  uploadTargets: [messageFileTarget, channelPictureTarget],
  agents: { [ECHO_AGENT]: echoAgent },
  prompts: { [ECHO_PROMPT]: echoPrompt, [EARLIER_ANSWER_PROMPT]: earlierAnswerPrompt },
  // For other AI apps alone, and loaded when one connects (docs/app/mcp.md).
  tools: async ctx =>
    (await import('./server/connected-apps/tools')).connectedAppTools(toolCtx(ctx)),
  mcpInstructions:
    'Conversations: start with messaging_list_channels for the ids the other messaging tools take. Questions about what the workspace knows go to messaging_ask_echo.',
  jobHandlers: {
    [ASK_ECHO_JOB]: lazyHandler(() => import('./server/echo/job'), 'handleAskEcho'),
    [DELETE_ACCOUNT_JOB]: lazyHandler(
      () => import('./server/delete-account/job'),
      'handleDeleteAccount'
    ),
    [DELETE_FILES_JOB]: lazyHandler(() => import('./server/files/job'), 'handleDeleteFiles'),
    [INDEX_THREAD_JOB]: lazyHandler(
      () => import('./server/search/index-thread'),
      'handleIndexThread'
    ),
    [PUSH_MESSAGE_JOB]: lazyHandler(
      () => import('./server/notifications/job'),
      'handlePushMessage'
    ),
    [READ_CHAT_JOB]: lazyHandler(() => import('./server/facts/read-chat'), 'handleReadChat'),
    [NOTICE_JOB]: lazyHandler(() => import('./server/noticing/job'), 'handleNotice'),
    [EARLIER_ANSWER_JOB]: lazyHandler(
      () => import('./server/earlier-answers/job'),
      'handleEarlierAnswer'
    ),
    [CHECK_ACTIVE_JOB]: lazyHandler(() => import('./server/presence/job'), 'handleCheckActive'),
    [PUSH_TEST_JOB]: lazyHandler(() => import('./server/notifications/job'), 'handlePushTest'),
  },
  // Hourly, with the kit's own hourly run.
  scheduledTasks: {
    '16 * * * *': [
      deleteUnsentFiles,
      indexDueThreads,
      readDueChat,
      noticeDue,
      endStaleReplies,
      deleteOldReports,
      finishAccountDeletions,
    ],
  },
  eventHandlers: [echoRunSettled],
  searchLists,
  extensions: {
    // Read by the app's `/api/admin/reports`, which may not import a domain.
    // Read by `/auth/magic-link/request`: an address that gets no link.
    'sign-in.password': [isReviewer],
    'admin.reports': [{ list: listAllReports, settle: settleAnyReport }],
    // Read by `src/kit.ts`: the search box's people.
    'search.people': [peopleSearchList],
  },
  // A job names a channel, and the channel says which workspace: the one read before that is known.
  unscopedAllowlist: {
    'src/messaging/server/apps/keys.ts': 'finds the app, and so the workspace, of a key',
    'src/messaging/server/delete-account/places.ts':
      'finds every workspace an account being deleted left something in',
    'src/messaging/server/search/index-thread.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/facts/read-chat.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/noticing/job.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/earlier-answers/job.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/notifications/job.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/echo/job.ts': 'finds the workspace of a queued channel id',
    'src/messaging/server/reports/admin.ts':
      'platform admins list and settle reports of every workspace (/api/admin/reports)',
  },
  // Channels: the same for every role but `support`, a visiting platform admin, who gets nothing: which channel a person may open is `server/access.ts`'s question.
  grants: {
    owner: can => {
      can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT)
      can('manage', ECHO_OVERSIGHT_SUBJECT)
      can('manage', CHAT_FACTS_SUBJECT)
      can('manage', NOTICING_SUBJECT)
    },
    admin: can => {
      can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT)
      can('manage', CHAT_FACTS_SUBJECT)
      can('manage', NOTICING_SUBJECT)
    },
    member: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
    // What they may not do in it is the services' to say: `server/guests/rules.ts`.
    [GUEST_ROLE]: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
  },
})
