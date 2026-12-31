/**
 * The page behind `/api/fling/frame`: one frame holding a fling, signed in as the person asking. It is
 * written here, runs no script, and says why when there is nothing to show.
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/ai'
import { ApiError } from '@rocketflare/kit-sdk/errors'
import { FLING_NOT_CONNECTED, type FlingMode } from '@rocketflare/shared/fling/index'
import { readFling } from './client'
import { embedSchema } from './fling-api'
import { allow, metadata, standing } from './service'

/** A page with no frame still needs a policy that lets this app hold it: nothing is at `.invalid`. */
const NO_FRAME = 'https://fling.invalid'

/** Never `allow-top-navigation`: what is in the frame may not move Echo. */
const SANDBOX =
  'allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads'

export interface FramePage {
  status: 200 | 404 | 409 | 502
  /** What the page's policy lets it frame. */
  origins: string[]
  html: string
}

const escaped = (text: string) => text.replace(/[&<>"']/g, mark => `&#${mark.charCodeAt(0)};`)

const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(title)}</title>
<style>
:root{color-scheme:light dark}
html,body{margin:0;height:100%}
body{font:14px system-ui,sans-serif}
iframe{display:block;border:0;width:100%;height:100%}
p{margin:0;padding:24px;text-align:center}
</style>
</head>
<body>${body}</body>
</html>
`

const NOT_CONNECTED = 'Connect your Fling account first.'
const NOT_OPEN = 'You can’t open this fling.'
const NO_ANSWER = 'Fling did not answer. Try again in a moment.'
const CANNOT = 'This Fling can’t show a fling here.'

export async function flingFrame(
  ctx: PersonCtx,
  asked: { site: string; path: string; mode: FlingMode }
): Promise<FramePage> {
  allow(ctx)
  const { state, address } = await standing(ctx)
  const said = (status: FramePage['status'], sentence: string): FramePage => ({
    status,
    origins: [address ?? NO_FRAME],
    html: page(asked.site, `<p>${escaped(sentence)}</p>`),
  })
  if (state !== 'connected') return said(409, NOT_CONNECTED)
  if (!address) return said(502, NO_ANSWER)
  const about = await metadata(ctx)
  if (!about) return said(502, NO_ANSWER)
  if (about.capabilities.embed !== true) return said(404, CANNOT)
  let url: string
  try {
    ;({ url } = await readFling(embedSchema, ctx, '/api/embed', { method: 'POST', json: asked }))
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    if (err.code === FLING_NOT_CONNECTED) return said(409, NOT_CONNECTED)
    return err.statusCode === 404 ? said(404, NOT_OPEN) : said(502, NO_ANSWER)
  }
  if (!URL.canParse(url) || new URL(url).origin !== address) return said(502, NO_ANSWER)
  return {
    status: 200,
    origins: [address, `https://*.${about.sitesDomain}`],
    html: page(
      asked.site,
      `<iframe src="${escaped(url)}" title="${escaped(asked.site)}" sandbox="${SANDBOX}" allow="clipboard-write; fullscreen" referrerpolicy="no-referrer"></iframe>`
    ),
  }
}

/** For origins the policy will not name (`framePage` throws): the same answer, with no frame. */
export const unframed = (site: string): FramePage => ({
  status: 502,
  origins: [NO_FRAME],
  html: page(site, `<p>${escaped(NO_ANSWER)}</p>`),
})
