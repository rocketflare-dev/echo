/**
 * Echo's repository is public, and the mobile plugin's own licence forbids that. Echo carries it under
 * terms of its own, agreed with the copyright holder: a plugin upgrade must not put the old ones back.
 */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')

it('the mobile plugin is under the Elastic License, unchanged, and only as part of Echo', () => {
  const licence = read('packages/plugin-mobile/LICENSE')
  expect(licence).not.toMatch(/^Rocketflare Partner Licence/)
  expect(licence).toContain('Additional limitation: only as part of Echo')
  expect(licence.endsWith(read('LICENSE'))).toBe(true)
})
