/**
 * Apple's check of the disk image. Tauri has the app checked and only signs the image it is in, and a
 * build without the credentials ends well with nothing checked. No import: plain Node loads this.
 */

type Env = Record<string, string | undefined>
export type Run = (command: string, args: string[]) => { ok: boolean; out: string }

/** How `notarytool` signs in, from the same names Tauri reads; null when they are not all set. */
export function notaryLogin(env: Env): string[] | null {
  const { APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID } = env
  if (APPLE_ID && APPLE_PASSWORD && APPLE_TEAM_ID)
    return ['--apple-id', APPLE_ID, '--password', APPLE_PASSWORD, '--team-id', APPLE_TEAM_ID]
  const { APPLE_API_KEY, APPLE_API_ISSUER, APPLE_API_KEY_PATH } = env
  if (APPLE_API_KEY && APPLE_API_ISSUER && APPLE_API_KEY_PATH)
    return ['--key', APPLE_API_KEY_PATH, '--key-id', APPLE_API_KEY, '--issuer', APPLE_API_ISSUER]
  return null
}

const stapled = (file: string, run: Run) => run('xcrun', ['stapler', 'validate', file]).ok

/** Has `image` checked and its ticket put in it. Null when it is done, or what went wrong. */
export function notarizeImage(image: string, login: string[], run: Run): string | null {
  if (stapled(image, run)) return null
  const submit = ['notarytool', 'submit', image, '--wait', '--output-format', 'json']
  const { out } = run('xcrun', [...submit, ...login])
  let answer: { id?: string; status?: string }
  try {
    answer = JSON.parse(out)
  } catch {
    return `Apple's notary did not answer: ${out.trim()}`
  }
  if (answer.status !== 'Accepted') {
    const log = answer.id ? run('xcrun', ['notarytool', 'log', answer.id, ...login]).out : ''
    return `Apple's notary said ${answer.status ?? 'nothing'} (${answer.id ?? 'no id'}).\n${log.trim()}`
  }
  run('xcrun', ['stapler', 'staple', image])
  return stapled(image, run) ? null : `${image} was accepted, but its ticket is not in it.`
}
