/** `/api/messaging/agreement`: the paths in `@rocketflare/shared/policies/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type Agree,
  agreeSchema,
  type SetAgreementSetting,
  setAgreementSettingSchema,
} from '@rocketflare/shared/policies/index'
import { agree, agreement, getAgreementSetting, setAgreementSetting } from './service'

export const policiesAgreementRouter = createRouter()

policiesAgreementRouter.get('/agreement', async c => c.json(await agreement(requestCtx(c))))

policiesAgreementRouter.put('/agreement', validate('json', agreeSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await agree(ctx, ctx.valid<Agree>('json')))
})

policiesAgreementRouter.get('/agreement/setting', async c =>
  c.json(await getAgreementSetting(requestCtx(c)))
)

policiesAgreementRouter.put(
  '/agreement/setting',
  validate('json', setAgreementSettingSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await setAgreementSetting(ctx, ctx.valid<SetAgreementSetting>('json')))
  }
)
