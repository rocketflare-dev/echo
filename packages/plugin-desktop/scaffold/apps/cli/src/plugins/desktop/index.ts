/** `desktop …`: needs no login, only this checkout. */
import type { CliPlugin } from '@rocketflare/kit-cli/plugins/api'
import { runDesktopDoctor } from '@rocketflare/plugin-desktop/cli'
import { DESKTOP_ID, desktopShared } from '@rocketflare/plugin-desktop/contracts'

export const desktopCli: CliPlugin<typeof desktopShared> = {
  shared: desktopShared,
  register(program, action) {
    program
      .command(DESKTOP_ID)
      .description('the desktop app')
      .command('doctor')
      .description('check that this checkout and this machine can build the desktop app')
      .option('--release', 'fail when a release could not be signed, instead of warning')
      .action(
        action(async (ctx, cmd) => {
          const { release } = cmd.opts<{ release?: boolean }>()
          const ready = await runDesktopDoctor(ctx, {
            cwd: process.cwd(),
            env: process.env,
            release,
          })
          if (!ready) process.exitCode = 1
        })
      )
  },
}
