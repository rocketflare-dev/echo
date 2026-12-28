import { createRouter } from '@rocketflare/kit-sdk/http'
import { backgroundRouter } from './background/routes'
import { blockingRouter } from './blocking/routes'
import { channelsRouter } from './channels/routes'
import { alwaysRouter } from './echo/always-routes'
import { oversightRouter } from './echo/oversight-routes'
import { chatFactsRouter } from './facts/routes'
import { filesRouter } from './files/routes'
import { guestsRouter } from './guests/routes'
import { mentionsRouter } from './mentions/routes'
import { messagesRouter } from './messages/routes'
import { notificationsRouter } from './notifications/routes'
import { policiesAgreementRouter } from './policies/routes'
import { presenceRouter } from './presence/routes'
import { profilesRouter } from './profiles/routes'
import { reactionsRouter } from './reactions/routes'
import { reportsRouter } from './reports/routes'
import { threadsRouter } from './threads/routes'

export const messagingRouter = createRouter()
messagingRouter.route('/', channelsRouter)
messagingRouter.route('/', guestsRouter)
messagingRouter.route('/', messagesRouter)
messagingRouter.route('/', threadsRouter)
messagingRouter.route('/', reactionsRouter)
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
