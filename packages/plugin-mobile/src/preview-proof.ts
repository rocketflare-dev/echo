/** What the CLI signs a project with, and the server checks (`./preview.ts` says why). */
import { signState } from '@rocketflare/kit-sdk/secrets'
import type { PreviewProject } from './contracts/preview'

export const PREVIEW_PURPOSE = 'mobile:preview-start'

/** Long enough to cross to the server on the same machine. */
const SECONDS = 30

export const signPreview = (key: string, project: PreviewProject) =>
  signState({ OAUTH_ENCRYPTION_KEY: key }, PREVIEW_PURPOSE, project, { ttlSeconds: SECONDS })
