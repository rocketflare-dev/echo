# Pictures in conversations

A conversation shows a small WebP copy of each picture, at most 720 by 512 pixels: twice the room it takes, for sharp
screens. The original loads only when someone opens or downloads it. The code is
`apps/web/src/messaging/server/files/thumbnail.ts`; the limits are in `packages/shared/src/files/index.ts`.

- **Made once**, by Cloudflare Images (the binding `IMAGES`), just after the upload. An older picture gets its copy when
  someone first sees it. It is kept in R2 beside the original, under the same name with `.thumb-720.webp` after it
- **As private as the original.** `GET /api/messaging/files/:id/thumbnail` asks the same membership check on every
  request, and a browser asks each time. No copy goes in Cloudflare's shared cache
- **Deleted with the original**, by the same job
- **GIFs keep moving.** Images returns a still picture unless asked for the animation
- **The original is sent instead** when it is under 100 KB, or when a copy cannot be made: no binding, or a picture Images
  refuses. The log line is "a thumbnail could not be made"
- **Over 20 MB** Images takes nothing, so the picture is a file to download

**The Android app** (`apps/mobile/src/files/`) shows the same copies. It loads them itself, with the session, into its cache folder,
because React Native's own loader keeps pictures on the disk past sign-out. They are used only while the app runs, and go when a
conversation closes to someone and on sign-out. With no connection a picture is only its name.

**Profile photos and channel pictures** are cut to a small square when they are uploaded: a profile photo to 320 pixels, by
the browser (`apps/web/src/ui/pages/square-photo.ts`), a channel picture to 256, by Cloudflare Images. Profile photos from
before this stay as they were.

**Cost:** 5,000 different resizes a month are included in the paid Workers plan, then $0.50 for each 1,000. A picture needs one.

**Where it happens:** the picture passes through Cloudflare Images to be resized, wherever that runs. `DATA_JURISDICTION` covers
where the original and its copy are stored, not this.

**Locally** wrangler resizes by itself and calls nothing. To change the size, change `BOX` and that ending together.
