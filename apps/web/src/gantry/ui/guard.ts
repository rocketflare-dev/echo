import type { NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { GANTRY_SUBJECT } from '@rocketflare/shared/gantry/index'

export const GANTRY_GUARD: NavGuard = { action: 'read', subject: GANTRY_SUBJECT }
