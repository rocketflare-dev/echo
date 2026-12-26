import { ApprovalScreen } from '@rocketflare/plugin-mobile/native'
import { useLocalSearchParams } from 'expo-router'

export default function Approval() {
  const { run, interrupt } = useLocalSearchParams<{ run: string; interrupt: string }>()
  return <ApprovalScreen runId={run} interruptId={interrupt} />
}
