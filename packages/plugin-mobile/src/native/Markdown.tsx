import { memo, useMemo } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { parseMarkdown, type Span } from './markdown-blocks'
import { openLink } from './navigation'
import { useMobile } from './session'

const SIZE = { fontSize: 16, lineHeight: 24 }

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const { colors: c } = useMobile().config
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return (
    <View style={{ gap: 10 }}>
      {blocks.map((block, i) => {
        const key = `${i}`
        switch (block.type) {
          case 'heading':
            return (
              <Text
                key={key}
                accessibilityRole="header"
                selectable
                style={{ fontSize: 18, lineHeight: 26, fontWeight: '600', color: c.text }}
              >
                <Spans spans={block.spans} />
              </Text>
            )
          case 'item':
            return (
              <View
                key={key}
                style={{ flexDirection: 'row', gap: 8, paddingLeft: block.depth * 16 }}
              >
                <Text style={{ ...SIZE, minWidth: 14, color: c.muted }}>{block.marker}</Text>
                <Text selectable style={{ ...SIZE, flex: 1, color: c.text }}>
                  <Spans spans={block.spans} />
                </Text>
              </View>
            )
          case 'code':
            return (
              <ScrollView
                key={key}
                horizontal
                style={{ borderRadius: 10, backgroundColor: c.background }}
                contentContainerStyle={{ padding: 12 }}
              >
                <Text
                  selectable
                  style={{ fontFamily: 'monospace', fontSize: 14, lineHeight: 20, color: c.text }}
                >
                  {block.text}
                </Text>
              </ScrollView>
            )
          case 'table':
            return (
              <ScrollView key={key} horizontal>
                <View>
                  {block.rows.map((row, r) => (
                    <View
                      // biome-ignore lint/suspicious/noArrayIndexKey: rows have no other name
                      key={r}
                      style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line }}
                    >
                      {row.map((cell, n) => (
                        <Text
                          // biome-ignore lint/suspicious/noArrayIndexKey: nor have cells
                          key={n}
                          selectable
                          style={{
                            width: 140,
                            padding: 8,
                            fontSize: 15,
                            fontWeight: r === 0 ? '600' : '400',
                            color: c.text,
                          }}
                        >
                          <Spans spans={cell} />
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            )
          case 'rule':
            return <View key={key} style={{ height: 1, backgroundColor: c.line }} />
          default:
            return (
              <Text
                key={key}
                selectable
                style={{ ...SIZE, color: block.type === 'quote' ? c.muted : c.text }}
              >
                <Spans spans={block.spans} />
              </Text>
            )
        }
      })}
    </View>
  )
})

function Spans({ spans }: { spans: Span[] }) {
  const { config } = useMobile()
  return spans.map((span, i) => {
    const { href } = span
    return (
      <Text
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's words have no other name
        key={i}
        accessibilityRole={href ? 'link' : undefined}
        onPress={href ? () => openLink(href, config) : undefined}
        style={{
          ...(span.bold ? { fontWeight: '600' } : {}),
          ...(span.italic ? { fontStyle: 'italic' } : {}),
          ...(span.code ? { fontFamily: 'monospace' } : {}),
          ...(href ? { color: config.colors.brand, textDecorationLine: 'underline' } : {}),
        }}
      >
        {span.text}
      </Text>
    )
  })
}
