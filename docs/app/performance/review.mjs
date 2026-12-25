/**
 * The words of the performance page: what was found, what was done, what waits. The numbers come from
 * `runs/`. After changing this, `pnpm load --report`.
 *
 * `status`: `open`, `fixed` or `watch`. `metrics`: keys of the scenarios' metrics that show it.
 */
export const review = {
  title: 'Echo as it grows',
  target:
    'Sized for one workspace of 500 people: 200 of a busy channel’s 300 members online, 40 of them reading it, a million messages.',
  summary:
    'The number of messages is not the problem: pages and unread marks stay quick at a million. People are. Each message makes every online member’s tab ask for its channels again, and each send keeps its channel to itself while it is saved.',
  /** Shown large at the top. */
  headline: ['fan-out.requests', 'send.per-second', 'send.p50', 'fan-out.settled'],
  findings: [
    {
      title: 'Every message makes every online member ask for their channels again',
      status: 'open',
      grows: 'People online × messages',
      what: 'A new message tells each member “your channels changed”, and their tab reads the whole channel list and the open channel again. Each reader then says how far they read, and their own tab reads both again.',
      fix: 'Say which channel and which message number instead, and let the tab move its own list.',
      metrics: ['fan-out.requests', 'fan-out.settled'],
    },
    {
      title: 'A send keeps its channel locked while it does everything else',
      status: 'open',
      grows: 'Activity in one channel',
      what: 'The lock keeps messages in order. It is also held while the answer for the sender is put together, so sends, edits, reactions and joins in that channel queue behind it.',
      fix: 'Take the lock, the membership check and the next number in one statement, and build the answer after the message is saved.',
      metrics: ['send.held', 'send.per-second', 'send.queued-p95', 'send.statements'],
    },
    {
      title: 'Every reply indexes its whole thread again',
      status: 'open',
      grows: 'Length of threads',
      what: 'Any change sends all of a thread’s text to the AI model again. A lively thread pays for that once a reply.',
      fix: 'Wait 30 seconds, so a burst of replies is indexed together.',
      metrics: ['thread-index.runs'],
    },
    {
      title: 'Two background jobs read every message',
      status: 'open',
      grows: 'All messages ever sent',
      what: 'The hourly check for unfinished answers from Echo, and deleting a person’s account, have no index to use.',
      fix: 'Add the two indexes, before the Slack import makes the table large.',
      metrics: ['upkeep.echo-sweep', 'upkeep.delete-person'],
    },
    {
      title: 'A release makes every tab reconnect at the same moment',
      status: 'open',
      grows: 'People online',
      what: 'Tabs come back exactly 0.1 seconds after a release, all together, and each then asks for what it missed.',
      fix: 'Spread them over a few seconds.',
      metrics: [],
    },
    {
      title: 'Every loaded message is redrawn when one arrives',
      status: 'open',
      grows: 'Busy channels',
      what: 'Up to 250 messages are drawn again in the browser, because each is handed the channel’s latest numbers.',
      fix: 'Hand messages only the parts of the channel they use.',
      metrics: [],
    },
    {
      title: 'The Mentions badge loads a whole mention to show a number',
      status: 'open',
      grows: 'Mentions a person has ever had',
      what: 'The badge asks for the Mentions list, with its message, files and reactions, and reads only the count.',
      fix: 'Ask for the count alone.',
      metrics: [],
    },
  ],
  /** Fine at the target size. `when`: what should bring us back to it. */
  later: [
    {
      title: 'One live connection hub for each workspace',
      when: 'Thousands online in one workspace. Cloudflare’s guide figure is 1,000 requests a second for one hub.',
    },
    {
      title: 'The Threads list sorts every thread a person was ever in',
      when: 'People with several thousand threads.',
    },
    {
      title: 'A channel’s member list is sent whole',
      when: 'Channels of more than about 1,000 people.',
    },
    {
      title: 'One index holds every workspace’s text for search by meaning',
      when: 'Many large workspaces: searches in small ones slow down.',
    },
    {
      title: 'Word search also reads threads that are waiting to be indexed, up to 10,000',
      when: 'Just after a large import, such as the one from Slack.',
    },
    { title: 'Hourly jobs take workspaces one after another', when: 'Hundreds of workspaces.' },
    {
      title: 'The database’s size and connection limit',
      when: 'Now: they could not be read from here. Check Neon’s compute size and Hyperdrive’s connection limit before 500 people arrive.',
    },
  ],
}
