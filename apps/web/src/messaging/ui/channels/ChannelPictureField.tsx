/** A channel's picture: shown, and for someone who may change it, chosen, replaced or removed. */
import {
  CHANNEL_PICTURE_MAX_BYTES,
  type ChannelSettings,
} from '@rocketflare/shared/channel-settings/index'
import { INLINE_IMAGE_TYPES, isInlineImage } from '@rocketflare/shared/files/index'
import { useRef, useState } from 'react'
import { useChannelPicture } from './hooks/useChannelSettings'

function refusalOf(file: File): string | undefined {
  if (!isInlineImage(file.type)) return 'Choose a PNG, JPEG, GIF or WebP picture'
  if (file.size > CHANNEL_PICTURE_MAX_BYTES)
    return `Choose a picture of ${CHANNEL_PICTURE_MAX_BYTES / 1024 / 1024} MB or less`
  return undefined
}

export function ChannelPictureField({ settings }: { settings: ChannelSettings }) {
  const { id, pictureUrl, canChangePicture } = settings
  const picture = useChannelPicture(id)
  const input = useRef<HTMLInputElement>(null)
  const [refused, setRefused] = useState<string>()
  const [broken, setBroken] = useState<string>()
  const problem = refused ?? picture.error?.message

  const choose = (file: File | undefined) => {
    if (!file) return
    const refusal = refusalOf(file)
    setRefused(refusal)
    picture.reset()
    if (!refusal) picture.mutate(file)
  }

  return (
    <section aria-labelledby="channel-picture-title" className="space-y-2">
      <h2 id="channel-picture-title" className="text-sm font-medium">
        Picture
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        {pictureUrl && pictureUrl !== broken ? (
          <img
            src={pictureUrl}
            alt="Current channel"
            width={64}
            height={64}
            className="h-16 w-16 rounded-md object-cover"
            onError={() => setBroken(pictureUrl)}
          />
        ) : (
          <p className="text-muted text-sm">No picture.</p>
        )}
        {canChangePicture && (
          <>
            <input
              ref={input}
              type="file"
              className="hidden"
              data-testid="picture-input"
              accept={INLINE_IMAGE_TYPES.join(',')}
              onChange={event => {
                choose(event.target.files?.[0])
                // The same file can be chosen again.
                event.target.value = ''
              }}
            />
            <button
              type="button"
              className="btn btn-sm pointer-coarse:min-h-11"
              disabled={picture.isPending}
              onClick={() => input.current?.click()}
            >
              {pictureUrl ? 'Replace picture' : 'Choose picture'}
            </button>
            {pictureUrl && (
              <button
                type="button"
                className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
                disabled={picture.isPending}
                onClick={() => {
                  setRefused(undefined)
                  picture.mutate(null)
                }}
              >
                Remove picture
              </button>
            )}
          </>
        )}
      </div>
      <p role="status" className="text-muted text-xs">
        {picture.isPending ? 'Saving the picture…' : picture.isSuccess ? 'Picture saved.' : ''}
      </p>
      {problem && (
        <p role="alert" className="text-error text-sm">
          {problem}
        </p>
      )}
    </section>
  )
}
