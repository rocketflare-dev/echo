/**
 * People's profiles: contracts. Served under `/api/messaging`:
 *
 *   GET /people/:userId   one person, the caller included → `profileSchema`
 *
 * Only people of the caller's workspace have one. Everyone else is the same 404: a person of another
 * workspace, one who has left, a visiting platform admin, and an id nobody has.
 */
import { z } from 'zod'
import { personSchema } from '../channels/index'

export const profileSchema = personSchema.extend({
  /** Their role in this workspace, as its key: `useRoleLabel()` words it. */
  role: z.string(),
})
export type Profile = z.infer<typeof profileSchema>
