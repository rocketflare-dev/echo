import { ChatScreen } from '@rocketflare/plugin-mobile/native'
import { useLocalSearchParams } from 'expo-router'

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ChatScreen key={id} conversationId={id} />
}
