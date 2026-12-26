import { Button, Message, useColors } from '@rocketflare/plugin-mobile/native'
import { ECHO_EXAMPLES, ECHO_NAME } from '@rocketflare/shared/at-echo/index'

/** The start of the conversation with Echo: what it does, and questions to send as they are. */
export function EchoStart({ onAsk }: { onAsk: (question: string) => void }) {
  const { surface } = useColors()
  return (
    <Message
      style={{ backgroundColor: surface }}
      title={`Ask ${ECHO_NAME}`}
      body="Ask about anything said in your conversations, and Echo answers with links to where. It can be wrong."
    >
      {ECHO_EXAMPLES.map(question => (
        <Button key={question} quiet label={question} onPress={() => onAsk(question)} />
      ))}
    </Message>
  )
}
