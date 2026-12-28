/** `/api/messaging`, files: the path in `@rocketflare/shared/files/index`. Originals are the kit's `/api/files`. */
import { createRouter, requestCtx } from '@rocketflare/kit-sdk/http'
import { addFileKnowledge, readFileKnowledge, removeFileKnowledge } from './knowledge'
import { openThumbnail } from './thumbnail'

export const filesRouter = createRouter()

filesRouter.get('/files/:id/thumbnail', async c => {
  const { body, etag, contentType } = await openThumbnail(requestCtx(c))
  // As for the original: the browser asks each time, so a deleted picture stops opening at once.
  const headers = { 'Cache-Control': 'private, no-cache', ETag: etag }
  if (c.req.header('If-None-Match') === etag) {
    if (body instanceof ReadableStream) await body.cancel().catch(() => {})
    return c.body(null, 304, headers)
  }
  return c.body(body, 200, {
    ...headers,
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
  })
})

filesRouter.get('/files/:id/knowledge', async c => c.json(await readFileKnowledge(requestCtx(c))))
filesRouter.post('/files/:id/knowledge', async c =>
  c.json(await addFileKnowledge(requestCtx(c)), 201)
)
filesRouter.delete('/files/:id/knowledge', async c =>
  c.json(await removeFileKnowledge(requestCtx(c)))
)
