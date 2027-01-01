/** What is behind a link, in words (`saidOf`): shown as plain text, and nothing in it opens. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { GantryThing } from '@rocketflare/shared/gantry/index'
import { READ_ALL, SEE_TASK, saidOf } from '@rocketflare/shared/gantry/said'
import { Text, View } from 'react-native'
import { OpenIn } from './OpenIn'

export function Said({ thing }: { thing: GantryThing }) {
  const c = useColors()
  const { repository, title, facts, asks, text, questions, taskUrl } = saidOf(thing)
  const words = { fontSize: 15, lineHeight: 21, color: c.text }
  const small = { fontSize: 13, lineHeight: 19, color: c.muted }
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ ...words, fontWeight: '600' }}>
        {repository ? (
          <Text style={{ fontWeight: '400', color: c.muted }}>{repository} </Text>
        ) : null}
        {title}
      </Text>
      {facts.length ? <Text style={small}>{facts.join(' · ')}</Text> : null}
      {asks ? <Text style={{ ...words, fontWeight: '500' }}>{asks}</Text> : null}
      {text ? <Text style={words}>{text.words}</Text> : null}
      {text?.cut ? <OpenIn label={READ_ALL} url={thing.url} /> : null}
      {questions.map(({ id, text, options, reason }) => (
        <View key={id} style={{ gap: 2 }}>
          <Text style={words}>{text}</Text>
          {options.map((option, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the options never move, and two may read the same
            <Text key={i} style={{ ...words, paddingLeft: 12 }}>
              • {option}
            </Text>
          ))}
          {reason ? <Text style={small}>{reason}</Text> : null}
        </View>
      ))}
      {taskUrl ? <OpenIn label={SEE_TASK} url={taskUrl} /> : null}
    </View>
  )
}
