/** The phone app returns to its scheme, and the server knows one scheme: they are the same one. */
import { expect, it } from 'vitest'
import { identity } from '../../../../../../mobile/identity'

it('the phone app takes its scheme from the file the server reads', async () => {
  // By its address, so that this app is not type-checked against React Native.
  const config = new URL('../../../../../../mobile/mobile.config.ts', import.meta.url).href
  const { mobile } = await import(/* @vite-ignore */ config)
  expect(mobile.scheme).toBe(identity.scheme)
})
