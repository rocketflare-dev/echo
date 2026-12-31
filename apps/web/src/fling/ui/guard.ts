import type { NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { FLING_SUBJECT } from '@rocketflare/shared/fling/index'

export const FLING_GUARD: NavGuard = { action: 'read', subject: FLING_SUBJECT }

export const FLINGS_PATH = '/flings'
