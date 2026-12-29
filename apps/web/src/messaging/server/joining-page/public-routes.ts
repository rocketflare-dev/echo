/** `/api/hooks/messaging`, signed out: a community channel's page (`@rocketflare/shared/joining-page`). */
import { asDatabaseOwner } from '@rocketflare/kit-sdk/db'
import { createRouter } from '@rocketflare/kit-sdk/http'
import { type PublicCtx, publicCtx } from '@rocketflare/kit-sdk/public'
import {
  type JoiningPage,
  joiningPagePath,
  joiningPagePictureUrl,
  slugOfPath,
} from '@rocketflare/shared/joining-page/index'
import { pictureBytes, pictureFile } from '../channels/picture'
import { type FoundPage, findPage } from './find'

export const joiningPageRouter = createRouter()

/** A malformed address, an unknown one and a suspended workspace give one 404. */
async function pageAt(ctx: PublicCtx, address: string): Promise<FoundPage> {
  const slug = slugOfPath(joiningPagePath(address))
  const page = slug ? await findPage(ctx.db, slug) : null
  return page ?? ctx.notFound('Page not found')
}

joiningPageRouter.get('/community/:slug', async c => {
  const address = c.req.param('slug')
  const page = await pageAt(publicCtx(c), address)
  const body: JoiningPage = {
    slug: address,
    name: page.name,
    about: page.about,
    workspaceName: page.workspaceName,
    people: page.people,
    state: page.state,
    pictureUrl: page.pictureFileId ? joiningPagePictureUrl(address, page.pictureFileId) : null,
  }
  return c.json(body)
})

joiningPageRouter.get('/community/:slug/picture', async c => {
  const ctx = publicCtx(c)
  const { tenantId, pictureFileId } = await pageAt(ctx, c.req.param('slug'))
  const file = pictureFileId
    ? await asDatabaseOwner(ctx.db, owner => pictureFile(owner, tenantId, pictureFileId))
    : null
  const bytes = file ? await pictureBytes(ctx.storage(), file) : null
  const shown = bytes ?? ctx.notFound('Picture not found')
  // Another picture has another address, so only the current one's is kept.
  const current = c.req.query('v') === pictureFileId
  const headers = {
    'Cache-Control': current ? 'public, max-age=86400' : 'no-cache',
    ETag: shown.etag,
  }
  if (c.req.header('If-None-Match') === shown.etag) {
    if (shown.body instanceof ReadableStream) await shown.body.cancel().catch(() => {})
    return c.body(null, 304, headers)
  }
  return c.body(shown.body, 200, {
    ...headers,
    'Content-Type': shown.contentType,
    'Content-Disposition': 'inline',
  })
})
