/**
 * Whether the kit's Chat (the AI assistant) is on. Off until Ask Echo arrives in Stage 5:
 * `kit.ts` leaves its unit out, so the API mounts nothing, and `ui/App.tsx` has no `/chat` page.
 * Stored conversations and their tables stay. Turning it back on: `docs/app/chat.md`.
 */
export const CHAT_ON: boolean = false
