/**
 * App edit (Echo). What of the file routes a confined role reaches (`CONFINABLE_KIT_PREFIXES`): it
 * uploads to the targets of the units it is confined to, and opens their files and people's pictures.
 * Any other target or scope is shut to it, so one added later is too.
 */
import { roleMatrixIfAny } from '../permissions/internal/abilities'
import { roleContractsOf } from '../permissions/roles'
import type { CoreUnit } from '../units/units'

type Holder = { tenantUser?: { role: string } | null; isGlobalAdmin: boolean }

/**
 * The units `tenantUser` is confined to, as a test of an upload target's id; null for somebody who is
 * not confined. A role the app no longer declares is confined to nothing.
 */
function confinementTo(
  units: readonly CoreUnit[],
  { tenantUser, isGlobalAdmin }: Holder
): { prefixes: readonly string[]; owns: (scope: string) => boolean } | null {
  if (!tenantUser || isGlobalAdmin) return null
  const { definitions } = roleContractsOf(roleMatrixIfAny(units))
  const role = Object.hasOwn(definitions, tenantUser.role) ? definitions[tenantUser.role] : undefined
  const prefixes = role ? role.confinedTo : []
  if (!prefixes) return null
  const owns = (scope: string) =>
    units.some(
      unit =>
        prefixes.includes(`/api/${unit.id}`) &&
        (unit.uploadTargetHandlers ?? []).some(target => target.id === scope)
    )
  return { prefixes, owns }
}

/**
 * Whether they may open a stored file. `scope` is an upload target's id, which is what the file's
 * row carries.
 */
export function mayOpenScope(units: readonly CoreUnit[], who: Holder, scope: string): boolean {
  const confined = confinementTo(units, who)
  if (!confined) return true
  return confined.prefixes.length > 0 && (scope === 'avatars' || confined.owns(scope))
}

/**
 * Whether they may send a file to a target. Asked at confirm too, which the session's own fence
 * leaves to us, so the path is named here: a role without `/api/uploads` uploads nothing.
 */
export function mayUploadTo(units: readonly CoreUnit[], who: Holder, target: string): boolean {
  const confined = confinementTo(units, who)
  if (!confined) return true
  return confined.prefixes.includes('/api/uploads') && confined.owns(target)
}
