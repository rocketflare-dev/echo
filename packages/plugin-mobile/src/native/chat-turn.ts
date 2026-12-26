/** One reply as its events arrive. */
import {
  AguiEventType,
  KIT_CUSTOM_EVENTS,
  kitAguiEventSchema,
  parseKitCustom,
} from '@rocketflare/kit-contracts/ai/agui'

export interface ChatTurn {
  text: string
  /** What the assistant is doing while it writes nothing. */
  doing: string | null
  /** The server has saved the person's message: sending it again would say it twice. */
  accepted: boolean
  finished: boolean
  error: string | null
}

export const NEW_TURN: ChatTurn = {
  text: '',
  doing: 'Thinking…',
  accepted: false,
  finished: false,
  error: null,
}

/** The turn after one event's data. An event this build cannot read changes nothing. */
export function applyEvent(turn: ChatTurn, data: string): ChatTurn {
  let json: unknown
  try {
    json = JSON.parse(data)
  } catch {
    return turn
  }
  const parsed = kitAguiEventSchema.safeParse(json)
  if (!parsed.success) return turn
  const event = parsed.data
  switch (event.type) {
    case AguiEventType.TEXT_MESSAGE_CONTENT:
      return { ...turn, text: turn.text + event.delta, doing: null }
    case AguiEventType.TOOL_CALL_START:
      return {
        ...turn,
        doing: event.toolCallName === 'search_knowledge' ? 'Searching documents…' : 'Working…',
      }
    case AguiEventType.CUSTOM: {
      if (parseKitCustom(KIT_CUSTOM_EVENTS.chatIds, event)) return { ...turn, accepted: true }
      const label = parseKitCustom(KIT_CUSTOM_EVENTS.toolLabel, event)
      return label ? { ...turn, doing: label.label } : turn
    }
    case AguiEventType.RUN_FINISHED:
      return { ...turn, doing: null, finished: true }
    case AguiEventType.RUN_ERROR:
      return { ...turn, doing: null, finished: true, error: event.message }
    default:
      return turn
  }
}
