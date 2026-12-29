/** One of the workspace's own emoji as a picture, and words with any of them drawn. */
import { emojiPictureUrl, emojiToken, splitEmoji } from '@rocketflare/shared/custom-emoji/index'
import { STANDARD } from './standard'
import { useFindCustomEmoji } from './useCustomEmoji'

/** A fixed box on the line, so that nothing moves when the picture arrives. */
const BOX = 'mx-[0.1em] inline-block size-[1.4em] shrink-0 object-contain align-[-0.3em]'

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

/** Characters, so as small as the words: drawn at the size of the workspace's own (`.emoji` in `ui/index.css`). */
const Standard = ({ text }: { text: string }) =>
  STANDARD.test(text)
    ? text.split(STANDARD).map((part, i) =>
        i % 2 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
          <span key={i} className="emoji">
            {part}
          </span>
        ) : (
          part
        )
      )
    : text

function Drawn({ text }: { text: string }) {
  const find = useFindCustomEmoji()
  return splitEmoji(text, find).map((part, i) =>
    typeof part === 'string' ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
      <Standard key={i} text={part} />
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: as above
      <EmojiImage key={i} id={part.emoji.id} name={part.name} />
    )
  )
}

/** Words, or a reaction's value. A name the workspace does not have stays as written. */
export const EmojiText = ({ text }: { text: string }) =>
  text.includes(':') ? <Drawn text={text} /> : <Standard text={text} />
