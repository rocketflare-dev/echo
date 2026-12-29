/** `/api/messaging`, earlier answers: the path in `@rocketflare/shared/answered-before/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type JudgeEarlierAnswer,
  judgeEarlierAnswerSchema,
} from '@rocketflare/shared/answered-before/index'
import { judgeEarlierAnswer } from './service'

export const earlierAnswersRouter = createRouter()

earlierAnswersRouter.put(
  '/earlier-answers/:messageId',
  validate('json', judgeEarlierAnswerSchema),
  async c => {
    const ctx = requestCtx(c)
    await judgeEarlierAnswer(ctx, ctx.valid<JudgeEarlierAnswer>('json'))
    return c.body(null, 204)
  }
)
