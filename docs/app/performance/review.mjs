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
    'The number of messages is not the problem: pages and unread marks stay quick at a million. People are. Each message made every online member’s tab ask for its channels again, and each send kept its channel to itself while it was saved. Both are fixed, and a public channel’s readers are now sent each new message instead of asking for it. What is left is each reader reporting that they have read it.',
  /** Shown large at the top. */
  headline: ['fan-out.requests', 'send.per-second', 'send.p50', 'fan-out.settled'],
  findings: [
    {
      title: 'Every message made every online member ask for their channels again',
      status: 'fixed',
      grows: 'People online × messages',
      what: 'A new message told each member “your channels changed”, and their tab read the whole channel list and the open channel again. Each reader then said how far they had read, and their own tab read both once more.',
      fix: 'The nudge says which channel and which message number, and the tab moves its own list. If it is unsure of anything, it still asks.',
      metrics: ['fan-out.requests'],
    },
    {
      title: 'Everyone reading a channel asked for each new message',
      status: 'fixed',
      grows: 'People reading × messages',
      what: 'Readers were told “something changed”, and each asked what. All of them got the same answer.',
      fix: 'In a public channel the new message is sent to its members down the live connection, as Slack routes its events. A tab that missed the one before still asks. Private channels and direct messages always ask: someone removed a moment earlier must not be sent the text. Replies, edits, reactions and messages over 2,000 characters are asked for too.',
      metrics: ['fan-out.requests', 'fan-out.settled', 'fan-out.hub-calls'],
    },
    {
      title: 'A send kept its channel locked while it did everything else',
      status: 'fixed',
      grows: 'Activity in one channel',
      what: 'The lock keeps messages in order. It was also held while the answer for the sender is put together, so sends, edits, reactions and joins in that channel queued behind it.',
      fix: 'The lock, the membership check and the next number are one statement, and the answer is built after the message is saved. Edits, deletions and reactions build theirs afterwards too.',
      metrics: ['send.held', 'send.per-second', 'send.queued-p95', 'send.statements'],
    },
    {
      title: 'Every reply indexed its whole thread again',
      status: 'fixed',
      grows: 'Length of threads',
      what: 'Any change sends all of a thread’s text to the AI model again. A lively thread paid for that once a reply.',
      fix: 'Indexing waits 30 seconds, so a burst of replies is indexed together. Word search finds them meanwhile.',
      metrics: ['thread-index.runs'],
    },
    {
      title: 'Two background jobs read through every message',
      status: 'fixed',
      grows: 'All messages ever sent',
      what: 'The hourly check for unfinished answers from Echo, and deleting a person’s account, had no index to use.',
      fix: 'Each has its index, added before the Slack import makes the table large.',
      metrics: ['upkeep.echo-sweep', 'upkeep.delete-person'],
    },
    {
      title: 'A release made every tab reconnect at the same moment',
      status: 'fixed',
      grows: 'People online',
      what: 'Tabs came back exactly 0.1 seconds after a release, all together, and each then asked for what it had missed.',
      fix: 'Each tab picks its own moment within five seconds.',
      metrics: [],
    },
    {
      title: 'Every loaded message was redrawn when one arrived',
      status: 'fixed',
      grows: 'Busy channels',
      what: 'Up to 250 messages were drawn again in the browser, because each was handed the channel’s latest numbers.',
      fix: 'Messages are handed only the parts of the channel they use, so the others stay as they are.',
      metrics: [],
    },
    {
      title: 'The Mentions badge loaded a whole mention to show a number',
      status: 'fixed',
      grows: 'Mentions a person has ever had',
      what: 'The badge asked for the Mentions list, with its message, files and reactions, and read only the count.',
      fix: 'It asks for the count alone.',
      metrics: [],
    },
  ],
  /** What to do next, best first, with who else does it. Savings are estimates until measured. */
  next: [
    {
      title: 'Say “I have read this” less often',
      what: 'Each reader reports after every message. The mark can clear on screen at once and be reported every few seconds. Discord also saves read marks late.',
      saves:
        'In a fast channel, most of the 39 requests a message still causes, and most of its calls to the hub: Cloudflare bills each call ($0.15 a million), and nothing for what the hub sends to tabs. In a quiet channel, nothing.',
      care: 'A notification is held back 4 seconds and is not sent for a message already read. So reports must come sooner than that, or people are notified of what they are looking at.',
      sources: [['Discord', 'https://discord.com/blog/why-discord-is-switching-from-go-to-rust']],
    },
    {
      title: 'Join events that come close together into one',
      what: 'Cloudflare advises sending what arrives within 50 to 100 ms as one frame. A new message also sends two events today, which could be one.',
      saves: 'No requests in a quiet channel. Fewer in bursts of reactions and edits.',
      care: 'Worth it once channels are busy enough to need it.',
      sources: [
        [
          'Cloudflare',
          'https://developers.cloudflare.com/durable-objects/best-practices/websockets/',
        ],
      ],
    },
    {
      title: 'Put relays between the hub and the tabs',
      what: 'Discord does this for its largest communities, and Cloudflare describes the same shape for its own platform. One hub for each workspace is enough until then.',
      saves: 'Nothing at this size.',
      care: 'Only when a measurement shows that one hub delivers too slowly, likely with thousands online.',
      sources: [
        [
          'Discord',
          'https://discord.com/blog/maxjourney-pushing-discords-limits-with-a-million-plus-online-users-in-a-single-server',
        ],
        [
          'Cloudflare',
          'https://developers.cloudflare.com/durable-objects/best-practices/architecture-guidance/',
        ],
      ],
    },
  ],
  /** Fine at the target size. `when`: what should bring us back to it. */
  later: [
    {
      title: 'One live connection hub for each workspace',
      when: 'Thousands online in one workspace. Cloudflare’s guide figure is 1,000 requests a second for one hub.',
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
