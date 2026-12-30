import { createRouter } from '@rocketflare/kit-sdk/http'
import { appsRouter } from './apps/routes'
import { backgroundRouter } from './background/routes'
import { blockingRouter } from './blocking/routes'
import { channelsRouter } from './channels/routes'
import { communityRouter } from './community/routes'
import { customEmojiRouter } from './custom-emoji/routes'
import { decisionsRouter } from './decisions/routes'
import { earlierAnswersRouter } from './earlier-answers/routes'
import { alwaysRouter } from './echo/always-routes'
import { oversightRouter } from './echo/oversight-routes'
import { chatFactsRouter } from './facts/routes'
import { filesRouter } from './files/routes'
import { guestsRouter } from './guests/routes'
import { homeRouter } from './home/routes'
import { joiningPageMemberRouter } from './joining-page/routes'
import { mentionsRouter } from './mentions/routes'
import { messagesRouter } from './messages/routes'
import { noticingRouter } from './noticing/routes'
import { notificationsRouter } from './notifications/routes'
import { policiesAgreementRouter } from './policies/routes'
import { presenceRouter } from './presence/routes'
import { profilesRouter } from './profiles/routes'
import { reactionsRouter } from './reactions/routes'
import { reportsRouter } from './reports/routes'
import { threadsRouter } from './threads/routes'

export const messagingRouter = createRouter()
messagingRouter.route('/', channelsRouter)
messagingRouter.route('/', appsRouter)
messagingRouter.route('/', communityRouter)
messagingRouter.route('/', guestsRouter)
messagingRouter.route('/', messagesRouter)
messagingRouter.route('/', threadsRouter)
messagingRouter.route('/', reactionsRouter)
messagingRouter.route('/', customEmojiRouter)
messagingRouter.route('/', mentionsRouter)
messagingRouter.route('/', profilesRouter)
messagingRouter.route('/', presenceRouter)
messagingRouter.route('/', notificationsRouter)
messagingRouter.route('/', filesRouter)
messagingRouter.route('/', oversightRouter)
messagingRouter.route('/', chatFactsRouter)
messagingRouter.route('/', backgroundRouter)
messagingRouter.route('/', alwaysRouter)
messagingRouter.route('/', blockingRouter)
messagingRouter.route('/', policiesAgreementRouter)
messagingRouter.route('/', reportsRouter)
messagingRouter.route('/', noticingRouter)
messagingRouter.route('/', homeRouter)
messagingRouter.route('/', decisionsRouter)
messagingRouter.route('/', earlierAnswersRouter)
messagingRouter.route('/', joiningPageMemberRouter)
