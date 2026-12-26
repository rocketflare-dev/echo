/** `mobile …`: needs no login, only this checkout. */
import type { CliPlugin } from '@rocketflare/kit-cli/plugins/api'
import { runMobileDoctor, runMobileLinks, runMobilePreview } from '@rocketflare/plugin-mobile/cli'
import { MOBILE_ID, mobileShared } from '@rocketflare/plugin-mobile/contracts'

export const mobileCli: CliPlugin<typeof mobileShared> = {
  shared: mobileShared,
  register(program, action) {
    const root = program.command(MOBILE_ID).description('the native app')
    root
      .command('doctor')
      .description('check that this checkout and this machine can build the native app')
      .option('--release', 'fail when a release could not be signed, instead of warning')
      .action(
        action(async (ctx, cmd) => {
          const { release } = cmd.opts<{ release?: boolean }>()
          const ready = await runMobileDoctor(ctx, {
            cwd: process.cwd(),
            env: process.env,
            release,
          })
          if (!ready) process.exitCode = 1
        })
      )
    root
      .command('links')
      .description('write the files that let only this app open its sign-in link')
      .option('--check', 'ask the deployed app for them instead')
      .action(
        action(async (ctx, cmd) => {
          const { check } = cmd.opts<{ check?: boolean }>()
          const ok = await runMobileLinks(ctx, { cwd: process.cwd(), env: process.env, check })
          if (!ok) process.exitCode = 1
        })
      )
    root
      .command('preview')
      .description('show a QR code that opens this running app in the Preview app on a phone')
      .action(action(ctx => runMobilePreview(ctx, { cwd: process.cwd(), env: process.env })))
  },
}
