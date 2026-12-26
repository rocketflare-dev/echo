import { capabilities, share } from '@rocketflare/plugin-mobile/web'
import { expect, it } from 'vitest'

it('a page can ask the phone app for things without knowing whether it is in one', async () => {
  expect(await share({ text: 'Hello' })).toEqual({ ok: false, why: 'unavailable' })
  expect(await capabilities()).toEqual({ shell: null, calls: [] })
})
