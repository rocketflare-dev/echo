import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { FLING_ID } from '@rocketflare/shared/fling/index'
import { FLING_GUARD, FLINGS_PATH } from './guard'
import { useFling } from './useFling'

/** The panel's row is left out until the workspace is known to have Fling (`nav.hidden`). */
export function useHiddenNav(): readonly string[] {
  const may = useNavGuard()([{ domain: FLING_ID }, FLING_GUARD])
  const { data } = useFling(may)
  return data && data.state !== 'off' ? [] : [FLINGS_PATH]
}
