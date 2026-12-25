import { createRouter } from '@rocketflare/kit-sdk/http'
import { channelsRouter } from './channels/routes'
import { messagesRouter } from './messages/routes'

export const messagingRouter = createRouter()
messagingRouter.route('/', channelsRouter)
messagingRouter.route('/', messagesRouter)
