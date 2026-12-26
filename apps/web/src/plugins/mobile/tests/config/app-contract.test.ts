/** This app's own routes and live events, against what its installed phone apps send and read. */
import {
  appContractProblems,
  appShapes,
  type ShapeRecord,
} from '@rocketflare/plugin-mobile/testing'
import { expect, it } from 'vitest'
import { contract } from '../../../../../../mobile/contract'
import recorded from '../../../../../../mobile/contract.shapes.json' with { type: 'json' }
import { identity } from '../../../../../../mobile/identity'

it('phones already installed still work with this app’s own routes and events', () => {
  const record = recorded as unknown as ShapeRecord
  const { breaks, added } = appContractProblems(record, appShapes(contract), identity.api)
  if (added) process.stderr.write(`⚠ [mobile] ${added}\n`)
  if (breaks) expect.fail(breaks)
})
