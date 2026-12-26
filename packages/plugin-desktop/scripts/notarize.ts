/**
 * Has Apple check the disk images of this version: the end of `pnpm --dir apps/desktop app` on a Mac,
 * and by itself after one that was interrupted. An image that has its ticket is passed over.
 */
import { spawnSync } from 'node:child_process'
import { globSync } from 'node:fs'
import path from 'node:path'
import { notarizeImage, notaryLogin, type Run } from '../src/build/notarize.ts'

const run: Run = (command, args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8' })
  return { ok: status === 0, out: stdout || stderr || '' }
}

/** Whether every image can be handed out. */
export function notarizeImages(app: string, version: string): boolean {
  const images = globSync(
    path.join(app, `src-tauri/target/{,*/}release/bundle/dmg/*_${version}_*.dmg`)
  )
  const login = notaryLogin(process.env)
  if (!login) {
    console.error(
      '\nNot notarised: macOS will refuse this app on every other Mac. Set the credentials for\n' +
        "Apple's notary and build again: .claude/skills/desktop-release/macos.md, step 3."
    )
    return false
  }
  let good = true
  for (const image of images) {
    console.log(`Waiting for Apple's notary: ${path.basename(image)}`)
    const wrong = notarizeImage(image, login, run)
    console.log(wrong ?? '  notarised, and its ticket is in it')
    good &&= wrong === null
  }
  return good
}

if (import.meta.main) {
  const { desktop } = await import(path.join(process.cwd(), 'desktop.config.ts'))
  if (!notarizeImages(process.cwd(), desktop.version)) process.exit(1)
}
