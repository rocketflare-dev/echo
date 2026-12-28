/** `/api/messaging`, earlier answers: the paths in `@rocketflare/shared/answered-before/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type JudgeEarlierAnswer,
  judgeEarlierAnswerSchema,
} from '@rocketflare/shared/answered-before/index'
import { judgeEarlierAnswer, listEarlierAnswers } from './service'

export const earlierAnswersRouter = createRouter()

earlierAnswersRouter.get('/channels/:id/earlier-answers', async c => {
  const ctx = requestCtx(c)
  return c.json(await listEarlierAnswers(ctx, ctx.uuid('id')))
})

earlierAnswersRouter.put(
  '/earlier-answers/:messageId',
  validate('json', judgeEarlierAnswerSchema),
  async c => {
    const ctx = requestCtx(c)
    await judgeEarlierAnswer(ctx, ctx.valid<JudgeEarlierAnswer>('json'))
    return c.body(null, 204)
  }
)
