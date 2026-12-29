/** One of the workspace's own emoji as a picture, and words with any of them drawn. */
import { emojiPictureUrl, emojiToken, splitEmoji } from '@rocketflare/shared/custom-emoji/index'
import { Fragment } from 'react'
import { useFindCustomEmoji } from './useCustomEmoji'

/** A fixed box on the line, so that nothing moves when the picture arrives. */
const BOX = 'inline-block size-[1.4em] shrink-0 object-contain align-[-0.3em]'

export function EmojiImage({ id, name }: { id: string; name: string }) {
  return (
    <img
      src={emojiPictureUrl(id)}
      alt={emojiToken(name)}
      title={emojiToken(name)}
      className={BOX}
      draggable={false}
    />
  )
}

function Drawn({ text }: { text: string }) {
  const find = useFindCustomEmoji()
  return splitEmoji(text, find).map((part, i) =>
    typeof part === 'string' ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
      <Fragment key={i}>{part}</Fragment>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: as above
      <EmojiImage key={i} id={part.emoji.id} name={part.name} />
    )
  )
}

/** Words, or a reaction's value. A name the workspace does not have stays as written. */
export const EmojiText = ({ text }: { text: string }) =>
  text.includes(':') ? <Drawn text={text} /> : text
