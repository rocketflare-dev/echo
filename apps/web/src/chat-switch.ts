/**
 * Whether the kit's Chat (the AI assistant) is on. On since Stage 5 (Ask Echo). Off,
 * `kit.ts` leaves its unit out, so the API mounts nothing, and `ui/App.tsx` has no `/chat` page.
 * Stored conversations and their tables stay. Turning it back on: `docs/app/chat.md`.
 */
export const CHAT_ON: boolean = true
