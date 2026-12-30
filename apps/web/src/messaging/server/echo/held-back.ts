/** What a call is told that was not run for being made beside a read of messages (`holdBack` in `always.ts`). */
export const HELD_BACK =
  'This call changes something and was made in the same step as a search of messages, so it did not run. Read what the search returned, then make the call again if it is still wanted.'
