import { api } from '@rocketflare/kit-sdk/ui-kit'
import { gantryLinksSchema } from '@rocketflare/shared/gantry/index'
import { thingLoader } from '@rocketflare/shared/gantry/load'

export const loadThing = thingLoader(async urls => {
  const { things } = await api.post(
    '/api/gantry/links',
    { urls },
    // The link itself stays in the message, so a failure is nothing to tell anyone of.
    { schema: gantryLinksSchema, showErrorToast: false }
  )
  return things
})
