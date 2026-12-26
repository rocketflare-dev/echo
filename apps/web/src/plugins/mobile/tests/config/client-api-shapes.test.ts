/**
 * What a phone already installed sends and reads, against this app's kit. It is here, in the app's
 * own tests, because `pnpm gate` runs these and not a plugin package's: a kit upgrade can change a
 * shape while the plugin stays as it is.
 */
import { appShapeProblems, clientShapes, recordedShapes } from '@rocketflare/plugin-mobile/testing'
import { expect, it } from 'vitest'

it('phones already installed still work with this server', () => {
  const { breaks, added } = appShapeProblems(recordedShapes, clientShapes())
  if (added) process.stderr.write(`⚠ [mobile] ${added}\n`)
  if (breaks) expect.fail(breaks)
})
