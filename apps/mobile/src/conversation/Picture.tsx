import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { authorName } from '@rocketflare/shared/messages/words'
import { personColour } from '@rocketflare/shared/profiles/colour'
import { Text, View } from 'react-native'
import { PersonPhoto } from '../files/PersonPhoto'
import { SymbolView } from '../symbol'
import { PERSON, PERSON_TEXT } from '../theme'

/** The kit's `initials`, for a name: the web app's picture without a photo shows the same two letters. */
export function initialsOf(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean)
  const [first = '?', last = ''] = [parts[0], parts.length > 1 ? parts.at(-1) : '']
  return (last ? [...first][0] + ([...last][0] ?? '') : first.slice(0, 2)).toUpperCase()
}

/** Who wrote a message: square on the left and rounded on the right, or Echo's full circle. */
export function Picture({
  author,
  echo,
  size,
}: Partial<Pick<Message, 'echo'>> & Pick<Message, 'author'> & { size: number }) {
  const c = useColors()
  if (echo)
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.brand,
        }}
      >
        <SymbolView
          name={{ android: 'smart_toy', ios: 'sparkles' }}
          size={size * 0.66}
          tintColor={c.onBrand}
        />
      </View>
    )
  const shape = {
    width: size,
    height: size,
    borderTopRightRadius: size / 4,
    borderBottomRightRadius: size / 4,
  }
  const letters = (
    <View
      style={{
        ...shape,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: PERSON[personColour(author?.id ?? 'gone') - 1],
      }}
    >
      <Text
        allowFontScaling={false}
        style={{ fontSize: size * 0.4, fontWeight: '600', color: PERSON_TEXT }}
      >
        {initialsOf(authorName({ author, echo }))}
      </Text>
    </View>
  )
  if (!author?.avatarUrl) return letters
  return (
    <PersonPhoto key={author.avatarUrl} url={author.avatarUrl} style={shape} otherwise={letters} />
  )
}
