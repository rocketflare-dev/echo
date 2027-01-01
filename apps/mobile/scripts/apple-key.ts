/**
 * Writes what the server's secret `APNS_KEY` holds, from the key Apple gives once as a file: docs/app/notifications.md.
 *
 *   pnpm exec tsx apps/mobile/scripts/apple-key.ts ~/Downloads/AuthKey_ABCDE12345.p8
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { readAppleKey } from '@rocketflare/shared/apple-push/index'
import { ids } from '../mobile.config.ts'

const [file = '', givenId] = process.argv.slice(2)
const keyId = givenId ?? /^AuthKey_([A-Z0-9]{10})\.p8$/.exec(path.basename(file))?.[1]
const stop = (why: string): never => {
  console.error(why)
  process.exit(1)
}
if (!file) stop('Name the .p8 file from Apple.')
if (!keyId) stop('The file is not called AuthKey_<its id>.p8: give the key’s id after it.')
const privateKey = readFileSync(file, 'utf8').trim()
const made = Buffer.from(
  JSON.stringify({ keyId, teamId: ids.appleTeam, topic: ids.ios, privateKey })
).toString('base64')
if (!readAppleKey(made)) stop('That is not a key from Apple.')
process.stdout.write(made)
