import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { EchoAvatar } from './EchoIdentity'

const EXAMPLES = [
  'What did we decide this week?',
  'What is still waiting on an answer?',
  'Where did we talk about the offsite?',
]

/** The start of the conversation with Echo: what it does, and three questions to send as they are. */
export function EchoStart({ onAsk }: { onAsk: (question: string) => void }) {
  return (
    <div className="flex flex-col items-start gap-2 p-3 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <EchoAvatar />
        {ECHO_NAME}
      </p>
      <p>Ask about anything said in your conversations, and Echo answers with links to where.</p>
      <ul aria-label="Example questions" className="flex flex-col items-start gap-1">
        {EXAMPLES.map(question => (
          <li key={question}>
            <button
              type="button"
              className="btn btn-outline btn-sm h-auto py-1 text-left font-normal pointer-coarse:min-h-11"
              onClick={() => onAsk(question)}
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
