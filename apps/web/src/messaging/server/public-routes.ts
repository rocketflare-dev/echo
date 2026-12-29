/** `/api/hooks/messaging`, signed out: one mount, so one rate limit, for every page that needs no session. */
import { createRouter } from '@rocketflare/kit-sdk/http'
import { joiningPageRouter } from './joining-page/public-routes'
import { reviewerRouter } from './reviewer/routes'

export const messagingPublicRouter = createRouter()
messagingPublicRouter.route('/', reviewerRouter)
messagingPublicRouter.route('/', joiningPageRouter)
