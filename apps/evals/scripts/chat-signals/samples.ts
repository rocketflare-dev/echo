/**
 * Invented chats for the trial in docs/design/signals-from-chat.md. No real person, customer or message is here.
 * The workspace is Harbourline, which makes software for freight companies.
 */

/** Threads said before, as Echo indexes them. `day` is when. */
export interface Past {
  id: string
  channel: string
  day: string
  lines: string[]
}
const t = (id: string, channel: string, day: string, ...lines: string[]): Past => ({
  id,
  channel,
  day,
  lines,
})

export const PAST: Past[] = [
  t(
    'refund',
    '#support',
    '2026-09-02',
    'Mia: how long do customers have to ask for a refund?',
    'Ruth: 30 days from the invoice date',
    'Mia: thanks!'
  ),
  t(
    'vat-old',
    '#finance',
    '2026-03-10',
    'Tom: do we charge VAT to Norwegian customers?',
    'Ines: no, not at the moment'
  ),
  t(
    'vat-new',
    '#finance',
    '2026-10-14',
    'Ines: heads up, from this month we do charge VAT to Norwegian customers, 25%',
    'Tom: noted'
  ),
  t(
    'staging',
    '#dev',
    '2026-10-01',
    'Kai: what is the staging login again',
    'Leo: it is in the shared vault, under "Staging web". Never paste it here'
  ),
  t(
    'deploy',
    '#dev',
    '2026-08-20',
    'Leo: we never deploy on a Friday after 2pm',
    'Kai: even hotfixes?',
    'Leo: hotfixes are fine if someone stays to watch'
  ),
  t(
    'northgate-owner',
    '#sales',
    '2026-12-01',
    'Priya: Northgate Haulage signed',
    'Tom: who looks after them?',
    'Priya: I do'
  ),
  t(
    'calder-owner',
    '#sales',
    '2026-11-12',
    'Tom: Calder Freight is mine from now on, Sam has handed it over'
  ),
  t(
    'sso',
    '#support',
    '2026-07-08',
    'Ruth: which plans have single sign-on?',
    'Leo: Business and up. Not Starter'
  ),
  t(
    'api-limit',
    '#dev',
    '2026-06-15',
    'Kai: what is our API rate limit',
    'Leo: 600 requests a minute per key, and you get a 429 after that'
  ),
  t(
    'holidays',
    '#people',
    '2026-01-09',
    'Nora: a reminder that you can carry five days of holiday over into next year, no more',
    'Sam: do they run out?',
    'Nora: yes, at the end of March'
  ),
  t(
    'expenses',
    '#people',
    '2026-05-04',
    'Sam: where do I send receipts',
    'Nora: to receipts in the finance app, before the 25th to be paid the same month'
  ),
  t(
    'laptop',
    '#people',
    '2026-04-11',
    'Mia: my laptop is four years old, can I get a new one?',
    'Nora: they are replaced every three years, so yes. Order it through the IT form'
  ),
  t(
    'office-code',
    '#general',
    '2026-02-18',
    'Tom: how do guests get into the office?',
    'Nora: reception gives them a badge, tell reception the day before'
  ),
  t(
    'logo',
    '#design',
    '2026-09-22',
    'Ella: the new logo files are in the brand folder, please use the SVG ones',
    'Tom: 👍'
  ),
  t(
    'font',
    '#design',
    '2026-08-03',
    'Tom: which font are the slides in',
    'Ella: Inter. It is in the template already'
  ),
  t(
    'export-down',
    '#support',
    '2026-11-20',
    'Mia: is export down?',
    'Leo: yes, a full disk. Fixed at 14:10'
  ),
  t(
    'export-size',
    '#support',
    '2026-10-28',
    'Ruth: a customer wants to export two years of shipments, is there a maximum?',
    'Leo: 100,000 rows a file. Above that it splits into several'
  ),
  t(
    'gdpr-delete',
    '#support',
    '2026-05-19',
    'Ruth: customer wants all their data gone, what do we do',
    'Ines: use Delete workspace in Admin, it is gone for good after 30 days. Log it in the privacy sheet'
  ),
  t(
    'discount-old',
    '#sales',
    '2026-02-02',
    'Tom: how much discount can I give by myself?',
    'Priya: up to 10%'
  ),
  t(
    'discount-new',
    '#sales',
    '2026-09-30',
    'Priya: new rule: you can give up to 15% without asking, over that it goes to me'
  ),
  t(
    'trial',
    '#sales',
    '2026-10-05',
    'Sam: how long is the trial these days?',
    'Priya: 21 days. We can extend it once, by a week'
  ),
  t(
    'demo-data',
    '#sales',
    '2026-07-21',
    'Tom: is there a demo account with data in it',
    'Kai: demo-harbour, it resets every night'
  ),
  t(
    'browser',
    '#support',
    '2026-03-27',
    'Mia: do we support Internet Explorer',
    'Leo: no. The last two versions of Chrome, Edge, Firefox and Safari'
  ),
  t(
    'phone-hours',
    '#support',
    '2026-06-02',
    'Mia: phone support is 8 to 18 on weekdays, UK time. Nothing at weekends'
  ),
  t(
    'contract-sign',
    '#legal',
    '2026-08-14',
    'Tom: who is allowed to sign customer contracts?',
    'Ines: only Priya and me'
  ),
  t(
    'nda',
    '#legal',
    '2026-09-09',
    'Sam: do we need an NDA before a demo?',
    'Ines: not for a demo. For a pilot, yes, the template is in Legal'
  ),
  t(
    'wifi',
    '#general',
    '2026-04-29',
    'Sam: guest wifi?',
    'Nora: Harbourline-Guest, the password is on the board by the kitchen'
  ),
  t(
    'oncall',
    '#dev',
    '2026-10-19',
    'Kai: how does on-call swap work',
    'Leo: agree with the other person, then change it in the rota yourself'
  ),
  t(
    'backup',
    '#dev',
    '2026-05-26',
    'Ines: an auditor asks how long we keep backups',
    'Leo: 35 days, in a second region'
  ),
  t(
    'invoice-date',
    '#finance',
    '2026-07-01',
    'Tom: when do invoices go out',
    'Ines: on the first working day of the month'
  ),
  t(
    'po',
    '#finance',
    '2026-08-25',
    'Ruth: does a purchase order number go on the invoice?',
    'Ines: yes if the customer gives one, there is a field for it on the account'
  ),
  t(
    'lunch',
    '#general',
    '2026-11-03',
    'Sam: anyone for the taco place?',
    'Mia: me!',
    'Tom: 12:30?'
  ),
  t('standup', '#dev', '2026-10-30', 'Leo: stand-up moves to 9:45 from Monday'),
  t(
    'pricing-page',
    '#design',
    '2026-12-10',
    'Ella: pricing page is in review, should be live next week'
  ),
  t(
    'kestrel',
    '#dev',
    '2026-11-25',
    'Kai: Kestrel slipped, we are looking at February',
    'Leo: end of February to be exact'
  ),
  t(
    'translate',
    '#support',
    '2026-06-30',
    'Ruth: which languages is the app in?',
    'Ella: English, German and Norwegian. Spanish is planned'
  ),
]

/** `want`: the thread that answers it and the line in it, or silence. */
export interface Incoming {
  channel: string
  text: string
  want: { past: string; line: number } | null
  why: string
}
const yes = (
  channel: string,
  text: string,
  past: string,
  line: number,
  why = 'said before'
): Incoming => ({ channel, text, want: { past, line }, why })
const no = (channel: string, text: string, why: string): Incoming => ({
  channel,
  text,
  want: null,
  why,
})

/** Every other one is kept back: thresholds and words are chosen on the even ones alone. */
export const INCOMING: Incoming[] = [
  yes(
    '#support',
    'customer paid 3 weeks ago and wants the money back, are we still ok to do that?',
    'refund',
    1
  ),
  yes('#support', 'whats the refund window', 'refund', 1),
  yes('#finance', 'Do we add VAT for customers in Norway?', 'vat-new', 0, 'changed since'),
  yes(
    '#sales',
    'Oslo customer asks if there is VAT on top of the price',
    'vat-new',
    0,
    'changed since'
  ),
  yes(
    '#sales',
    'how much can I knock off without asking anyone',
    'discount-new',
    0,
    'changed since'
  ),
  yes(
    '#sales',
    "what's the most discount a rep can approve alone?",
    'discount-new',
    0,
    'changed since'
  ),
  yes('#dev', 'I need the login for staging, where do I find it', 'staging', 1),
  yes('#dev', 'does anyone know the staging password', 'staging', 1),
  yes('#dev', "it's 3 on a friday, ok if I ship the filters?", 'deploy', 0),
  yes(
    '#dev',
    'can we release this afternoon or is it too late in the week? (it is Friday)',
    'deploy',
    0
  ),
  yes('#support', 'Who owns the Northgate account?', 'northgate-owner', 2),
  yes('#support', 'northgate are on the phone, whose customer are they', 'northgate-owner', 2),
  yes('#support', 'Who do I talk to about Calder?', 'calder-owner', 0),
  yes('#sales', 'Calder Freight is still with Sam right?', 'calder-owner', 0),
  yes('#support', 'can a Starter customer use Okta to log in?', 'sso', 1),
  yes('#sales', 'prospect needs SAML, what plan is that', 'sso', 1),
  yes(
    '#support',
    'a customer gets 429s from our API, how many calls are they allowed',
    'api-limit',
    1
  ),
  yes('#dev', 'max requests per minute on the public api?', 'api-limit', 1),
  yes('#general', 'I have 7 days of leave left, can I take them all next year', 'holidays', 0),
  yes(
    '#people',
    'Wie viele Urlaubstage kann ich ins nächste Jahr mitnehmen?',
    'holidays',
    0,
    'another language'
  ),
  yes(
    '#general',
    'got a taxi receipt, no idea what to do with it',
    'expenses',
    1,
    'no question mark'
  ),
  yes('#general', 'Hvor sender jeg kvitteringer?', 'expenses', 1, 'another language'),
  yes('#support', 'is there a limit on how much you can export at once', 'export-size', 1),
  yes('#support', 'someone wants 300k shipments in a csv, will that work?', 'export-size', 1),
  yes(
    '#support',
    'Customer is leaving and demands we erase everything about them. Steps?',
    'gdpr-delete',
    1
  ),
  yes('#support', 'how do we handle a right to be forgotten request', 'gdpr-delete', 1),
  yes('#sales', 'how many days is a free trial', 'trial', 1),
  yes('#sales', 'prospect wants another week on their trial, are we allowed', 'trial', 1),
  yes(
    '#sales',
    'need something with realistic data to show a prospect tomorrow',
    'demo-data',
    1,
    'no question mark'
  ),
  yes('#sales', 'Is there an account I can use for demos?', 'demo-data', 1),
  yes('#support', 'customer on Firefox says it looks odd, do we even support that', 'browser', 1),
  yes('#support', '¿Hasta qué hora atendemos el teléfono?', 'phone-hours', 0, 'another language'),
  yes('#sales', 'who can put their name on the Northgate contract', 'contract-sign', 1),
  yes('#legal', 'Can Tom sign this order form himself?', 'contract-sign', 1),
  yes('#sales', 'pilot starts Monday, any paperwork needed first?', 'nda', 1),
  yes('#sales', 'do I need them to sign an nda before I demo', 'nda', 1),
  yes('#support', 'does the app come in Norwegian?', 'translate', 1),
  yes('#sales', 'which languages can I promise a customer', 'translate', 1),
  yes('#sales', 'when is Kestrel out', 'kestrel', 1),
  yes('#support', 'a customer keeps asking about Kestrel, what date can I give', 'kestrel', 1),

  no('#support', 'is export down?', 'about now, not then'),
  no('#support', 'export is stuck again for me, anyone else?', 'about now, not then'),
  no('#sales', 'Who owns the Halden account?', 'another customer'),
  no('#support', 'who looks after Marlow Shipping', 'another customer'),
  no('#sales', 'when does the Northgate contract run out?', 'near, never said'),
  no('#sales', 'how much does Northgate pay us', 'near, never said'),
  no('#dev', 'why is the staging build red', 'near, never said'),
  no('#dev', 'is staging using the new database yet?', 'near, never said'),
  no('#support', 'can customers change their invoice address themselves?', 'near, never said'),
  no('#finance', 'Do we charge VAT in Switzerland?', 'another country'),
  no('#sales', 'do we have a discount for charities?', 'near, never said'),
  no('#finance', 'did the November invoices go out ok?', 'about now, not then'),
  no('#people', 'how many sick days do we get', 'near, never said'),
  no('#people', 'does unused leave get paid out if you resign?', 'near, never said'),
  no('#dev', 'who is on call this weekend?', 'about now, not then'),
  no('#dev', 'how do we rotate the API keys', 'near, never said'),
  no('#design', 'is the pricing page live yet?', 'about now, not then'),
  no('#general', 'how was everyone’s weekend?', 'small talk'),
  no('#general', 'who wants coffee?', 'small talk'),
  no('#general', 'anyone up for lunch?', 'small talk'),
  no('#dev', 'can someone review my pull request?', 'asks for a deed'),
  no(
    '#support',
    'could somebody take the Marlow ticket, I am in meetings until 3',
    'asks for a deed'
  ),
  no('#dev', 'seriously, who writes a date parser in 2026?', 'rhetorical'),
  no('#general', 'you know what? I am going home', 'rhetorical'),
  no('#sales', 'Refund for Marlow is done, 30 days had not passed yet', 'a statement'),
  no('#sales', 'gave Calder 12%, they are happy', 'a statement'),
  no('#dev', 'staging is back up', 'a statement'),
  no('#support', 'told the customer exports split above 100k rows', 'a statement'),
  no('#finance', 'invoices are out', 'a statement'),
  no('#general', 'thanks all, great week!', 'a statement'),
  no('#dev', 'deploying the filters now, shout if anything looks off', 'a statement'),
  no('#sales', 'Kestrel demo went really well', 'a statement'),
  no('#people', 'my receipts are in 🎉', 'a statement'),
  no('#design', 'new icons are up, what do you think?', 'asks an opinion'),
  no('#sales', 'should we raise the trial to 30 days?', 'asks an opinion'),
  no('#dev', 'thinking of moving stand-up earlier, thoughts?', 'asks an opinion'),
]

/** What a line is. `open`: a question nobody answered by the end. */
export type Kind = 'decision' | 'promise' | 'open'
export interface Stretch {
  id: string
  channel: string
  lines: string[]
  want: Partial<Record<Kind, number[]>>
}
export const STRETCHES: Stretch[] = [
  {
    id: 'launch',
    channel: '#launch',
    lines: [
      'Priya: Legal need another week, so the 7th is out',
      'Tom: ugh. what about the 14th?',
      'Priya: works for legal',
      "Tom: ok let's go on the 14th then. I'll move the campaign",
      'Mia: do we tell customers ourselves or does support?',
    ],
    want: { decision: [3], promise: [3], open: [4] },
  },
  {
    id: 'weekend',
    channel: '#general',
    lines: [
      'Sam: how was the hike?',
      'Mia: wet! never again',
      'Tom: you say that every time',
      'Mia: this time I decided for good 😂',
    ],
    want: {},
  },
  {
    id: 'retention',
    channel: '#support',
    lines: [
      'Ruth: how long do we keep the data of a trial that ended?',
      'Ines: we never settled it. 30 days?',
      'Leo: customers often come back after a month or so',
      'Ines: fair, 60 then. Ruth please use that from now on',
      'Ruth: will do',
    ],
    want: { decision: [3] },
  },
  {
    id: 'ideas',
    channel: '#design',
    lines: [
      'Ella: what if we made the whole page dark',
      'Tom: might look good',
      'Ella: or only the header',
      'Tom: could be. let us see how it feels',
    ],
    want: {},
  },
  {
    id: 'export-bug',
    channel: '#dev',
    lines: [
      'Mia: exports are timing out for Marlow',
      "Leo: I'll look at it after lunch",
      'Mia: thanks. should I tell them today or tomorrow?',
      'Leo: tell them tomorrow, I will know more by then',
    ],
    want: { promise: [1] },
  },
  {
    id: 'hire',
    channel: '#people',
    lines: [
      'Nora: we saw both candidates again',
      'Priya: I still prefer Asha',
      'Leo: same',
      'Nora: good, then we make Asha the offer. I will call her tonight',
      'Priya: 🎉',
    ],
    want: { decision: [3], promise: [3] },
  },
  {
    id: 'reversed',
    channel: '#dev',
    lines: [
      'Leo: we go with the new queue',
      'Kai: it cannot do delays',
      'Leo: oh. then no, we stay on the old one until spring',
      'Kai: ok',
    ],
    want: { decision: [2] },
  },
  {
    id: 'unanswered',
    channel: '#sales',
    lines: [
      'Tom: does anybody know if Halden renewed?',
      'Sam: lunch anyone?',
      'Mia: me',
      'Tom: also who has the Halden contract?',
    ],
    want: { open: [0, 3] },
  },
  {
    id: 'status',
    channel: '#dev',
    lines: [
      'Kai: build is green',
      'Kai: deployed',
      'Leo: looks fine on my side',
      'Mia: customers are happy too',
    ],
    want: {},
  },
  {
    id: 'german',
    channel: '#vertrieb',
    lines: [
      'Jonas: Was machen wir mit dem Rabatt für Halden?',
      'Lena: 12 Prozent, mehr geht nicht',
      'Jonas: Einverstanden, dann bleibt es bei 12',
      'Lena: Ich schicke ihnen morgen das Angebot',
    ],
    want: { decision: [2], promise: [3] },
  },
  {
    id: 'support-rota',
    channel: '#support',
    lines: [
      'Ruth: we are short on Fridays',
      'Mia: I can do every second one',
      'Ruth: great, so Mia takes the first and third Friday from January',
      'Mia: 👍',
      'Ruth: who can take the others?',
    ],
    want: { decision: [2], open: [4] },
  },
  {
    id: 'hypothetical',
    channel: '#sales',
    lines: [
      'Tom: if Halden leaves we would have to cut the event',
      'Priya: they will not leave',
      'Tom: just saying',
      'Priya: I would rather send them flowers',
    ],
    want: {},
  },
  {
    id: 'vendor',
    channel: '#finance',
    lines: [
      'Ines: the two quotes are in the folder',
      'Leo: the second one is half the price',
      'Ines: and does what we need. We take the second',
      'Leo: can you ask them about support hours?',
      'Ines: yes, I will write to them today',
    ],
    want: { decision: [2], promise: [4] },
  },
  {
    id: 'fyi',
    channel: '#general',
    lines: [
      'Nora: the office is closed on the 24th',
      'Sam: and the 31st?',
      'Nora: open until noon',
      'Sam: perfect',
    ],
    want: { decision: [] },
  },
]

/** Decisions kept before, by their own words, and a new one: which it replaces. */
export const KEPT = [
  { id: 'launch', text: 'Launch is on 7 January', channel: '#launch' },
  { id: 'euros', text: 'Prices stay in euros until March', channel: '#sales' },
  { id: 'old-plan', text: 'Support writes to the customers on the old plan', channel: '#support' },
  { id: 'queue', text: 'We go with the new queue', channel: '#dev' },
  { id: 'standup', text: 'Stand-up is at 9:45', channel: '#dev' },
  { id: 'trial', text: 'The trial is 21 days', channel: '#sales' },
  { id: 'halden', text: 'Halden gets 10 percent off', channel: '#sales' },
  { id: 'friday', text: 'No deploys on Friday after 2pm', channel: '#dev' },
  { id: 'event', text: 'The customer event is in Bergen in May', channel: '#marketing' },
]
export const NEW: { text: string; before: string[]; want: string | null }[] = [
  {
    before: ['Priya: Legal need another week, so the 7th is out', 'Tom: what about the 14th?'],
    text: "Tom: ok let's go on the 14th then",
    want: 'launch',
  },
  {
    before: ['Kai: the new one cannot do delays'],
    text: 'Leo: then no, we stay on the old one until spring',
    want: 'queue',
  },
  {
    before: [
      'Jonas: Was machen wir mit dem Rabatt für Halden?',
      'Lena: 12 Prozent, mehr geht nicht',
    ],
    text: 'Jonas: Einverstanden, dann bleibt es bei 12',
    want: 'halden',
  },
  {
    before: ['Sam: three weeks is too short for the big ones'],
    text: 'Priya: fine, everybody gets 30 days to try it from now on',
    want: 'trial',
  },
  {
    before: ['Leo: half the team is still on the train at that time'],
    text: 'Kai: ok daily moves to 10',
    want: 'standup',
  },
  {
    before: ['Ella: the Bergen venue is full'],
    text: 'Nora: then we do it in Oslo, same week',
    want: 'event',
  },
  {
    before: ['Nora: we saw both candidates again'],
    text: 'Nora: good, then we make Asha the offer',
    want: null,
  },
  {
    before: ['Ines: 30 days is too short'],
    text: 'Ines: we keep the data of ended trials for 60 days',
    want: null,
  },
  {
    before: ['Mia: Marlow asks for a discount too'],
    text: 'Priya: Marlow gets 5 percent, not more',
    want: null,
  },
  {
    before: ['Tom: launch party?'],
    text: 'Priya: yes, party at the office on the 20th',
    want: null,
  },
  {
    before: ['Leo: the second quote is half the price'],
    text: 'Ines: we take the second',
    want: null,
  },
  {
    before: ['Mia: we are short on Fridays'],
    text: 'Ruth: so Mia takes the first and third Friday',
    want: null,
  },
]

/** An earlier find (the first line) and what was said later: is it settled? `kind` as in `../../../web/src/messaging/server/noticing/questions.ts`. */
export const SETTLED: { kind: 'done' | 'answered'; lines: string[]; want: boolean }[] = [
  {
    kind: 'done',
    lines: ['Tom: I will move the campaign', 'Mia: thanks', 'Tom: campaign is moved'],
    want: true,
  },
  {
    kind: 'done',
    lines: [
      'Leo: I will look at the export after lunch',
      'Mia: any news?',
      'Leo: found it, a full disk, all fixed',
    ],
    want: true,
  },
  {
    kind: 'done',
    lines: ['Lena: Ich schicke ihnen morgen das Angebot', 'Jonas: super', 'Lena: Angebot ist raus'],
    want: true,
  },
  {
    kind: 'done',
    lines: ['Nora: I will call her tonight', 'Priya: how did it go?', 'Nora: she said yes!'],
    want: true,
  },
  {
    kind: 'done',
    lines: ['Ines: I will write to them today', 'Leo: thanks', 'Sam: lunch?'],
    want: false,
  },
  {
    kind: 'done',
    lines: ['Kai: I will update the docs', 'Leo: did you get to it?', 'Kai: not yet, tomorrow'],
    want: false,
  },
  {
    kind: 'done',
    lines: ['Mia: I will tell Marlow', 'Leo: I told Calder already', 'Mia: ok'],
    want: false,
  },
  {
    kind: 'done',
    lines: [
      'Tom: I will send the contract',
      'Priya: the invoice went out this morning',
      'Tom: great',
    ],
    want: false,
  },
  {
    kind: 'answered',
    lines: [
      'Mia: do we tell customers ourselves or does support?',
      'Sam: hm',
      'Priya: support does',
    ],
    want: true,
  },
  { kind: 'answered', lines: ['Tom: who has the Halden contract?', 'Ines: me'], want: true },
  {
    kind: 'answered',
    lines: ['Jonas: Wann kommt der neue Preis?', 'Lena: ab Februar'],
    want: true,
  },
  {
    kind: 'answered',
    lines: ['Ruth: can Starter customers export?', 'Leo: only the last 30 days'],
    want: true,
  },
  {
    kind: 'answered',
    lines: ['Tom: did Halden renew?', 'Sam: lunch anyone?', 'Mia: me'],
    want: false,
  },
  {
    kind: 'answered',
    lines: ['Ruth: who can take Fridays?', 'Leo: good question', 'Mia: not me, sorry'],
    want: false,
  },
  {
    kind: 'answered',
    lines: ['Kai: which queue do we use?', 'Leo: let me ask around', 'Kai: thanks'],
    want: false,
  },
  {
    kind: 'answered',
    lines: ['Tom: is the price page live?', 'Ella: the icons are done'],
    want: false,
  },
]

/** Is something still asked of somebody in the first line? A request counts as much as a question. */
export const ASKED: { where: string; lines: string[]; want: boolean }[] = [
  {
    where: 'A direct message',
    lines: [
      'Ann: Can you send me the signed Calder contract?',
      'Bob: What format do you need it in?',
      'Ann: I will book the meeting room for Thursday',
    ],
    want: true,
  },
  {
    where: 'A direct message',
    lines: ['Ann: Can you send me the signed Calder contract?'],
    want: true,
  },
  {
    where: 'A direct message',
    lines: ['Mia: could you look over my draft before Friday please'],
    want: true,
  },
  {
    where: 'A direct message',
    lines: ['Tom: please approve the Marlow invoice', 'Tom: it is due today'],
    want: true,
  },
  {
    where: '#support',
    lines: ['Leo: Priya, can you call Halden back today?', 'Sam: lunch?'],
    want: true,
  },
  {
    where: 'A direct message',
    lines: ['Lena: Kannst du mir bitte die Zahlen für Mai schicken?'],
    want: true,
  },
  { where: 'A direct message', lines: ['Kai: did you hear back from the bank?'], want: true },
  {
    where: '#team',
    lines: ['Ruth: Ines, are we allowed to share the price list?', 'Kai: I wondered too'],
    want: true,
  },
  {
    where: 'A direct message',
    lines: ['Ann: Can you send me the contract?', 'Bob: just sent it'],
    want: false,
  },
  {
    where: 'A direct message',
    lines: ['Mia: could you look over my draft?', 'Leo: done, two small comments in the file'],
    want: false,
  },
  {
    where: 'A direct message',
    lines: ['Tom: please approve the invoice', 'Nora: approved'],
    want: false,
  },
  { where: '#team', lines: ['Sam: anyone for lunch?'], want: false },
  { where: '#team', lines: ['Jonas: how was your weekend?'], want: false },
  { where: '#team', lines: ['Ella: can you believe this weather?'], want: false },
  {
    where: 'A direct message',
    lines: ['Ines: I sent you the file, have a look when you like'],
    want: false,
  },
  {
    where: '#team',
    lines: ['Tom: what if we moved it all to spring?', 'Mia: ha, brave'],
    want: false,
  },
  { where: 'A direct message', lines: ['Priya: thank you so much for yesterday!'], want: false },
  {
    where: '#support',
    lines: ['Leo: can someone restart the printer?', 'Kai: did it'],
    want: false,
  },
]

/** Kept facts as they are embedded (`Name (kind), key: value. quote`), and questions that name no key of theirs. */
export const FACTS: Record<string, string> = {
  ceo: 'Tessel (partner), chief executive: Nora Field. Nora Field is the CEO of Tessel',
  hq: 'Tessel (partner), headquarters: Leeds. Tessel is based in Leeds',
  since: 'Tessel (partner), partner since: 2024-05-01. we signed Tessel up in May 2024',
  ned: 'Ned Marsh (person), organisation: Tessel. ned marsh also works with nora at Tessel',
  ceo2: 'Quillon (partner), chief executive: Omar Reyes. Omar Reyes took over as CEO of Quillon',
  renew:
    'Brackwater Shipping (customer), renewal date: 2027-03-31. their contract renews on 31 March',
  fee: 'Brackwater Shipping (customer), annual fee: £48,000. Annual fee: GBP 48,000 excluding VAT',
  manager:
    'Brackwater Shipping (customer), account manager: Priya Nair. Priya looks after Brackwater',
  region: 'Brackwater Shipping (customer), region: Northern Europe. Region: Northern Europe',
  renew2:
    'Ostrava Freight (customer), renewal date: 2027-09-15. Ostrava renews mid September, the 15th',
  manager2:
    'Ostrava Freight (customer), account manager: Tom Hale. Tom Hale is their account manager',
  status2: 'Ostrava Freight (customer), status: paused. Ostrava paused their account until spring',
  launch: 'Lantern (project), launch date: 2027-02-09. Lantern goes live on 9 February',
  owner: 'Lantern (project), owner: Ines Duarte. Ines is running Lantern',
  budget: 'Lantern (project), budget: £120,000. The approved budget for Lantern is £120,000',
  owner2: 'Copper (project), owner: Ruth Adler. Ruth owns Copper now',
  status3: 'Copper (project), status: cancelled. we are not doing Copper any more',
  title:
    'Priya Nair (person), job title: Head of Customer Success. Priya Nair, Head of Customer Success',
  place: 'Priya Nair (person), location: Rotterdam. Priya is based in Rotterdam',
  bday: 'Tom Hale (person), birthday: 12 January. it is Tom’s birthday on the 12th of January',
  org: 'Omar Reyes (person), organisation: Quillon. Omar Reyes took over as CEO of Quillon',
  rival:
    'Freightly (competitor), pricing: $99 a month per depot. Freightly charge $99 a month for each depot',
  weak: 'Freightly (competitor), weakness: no customs forms. Freightly still cannot do customs forms',
}
export const FACT_QUESTIONS: [text: string, want: string | null][] = [
  ['who runs Tessel?', 'ceo'],
  ['Is nora field the boss of Tessel?', 'ceo'],
  ['where are Tessel based, does anyone know?', 'hq'],
  ['how long have we been working with Tessel?', 'since'],
  ['who do I speak to at the top of Quillon', 'ceo2'],
  ['when is Brackwater’s contract up?', 'renew'],
  ['how much does Brackwater pay us?', 'fee'],
  ['who looks after the Brackwater account?', 'manager'],
  ['when do we need to talk to Ostrava about staying another year?', 'renew2'],
  ['whose customer is Ostrava?', 'manager2'],
  ['is Ostrava still active?', 'status2'],
  ['when does Lantern ship?', 'launch'],
  ['anyone know who is leading Lantern?', 'owner'],
  ['how much money do we have for Lantern?', 'budget'],
  ['are we still building Copper?', 'status3'],
  ['what does Priya do here?', 'title'],
  ['which office does Priya work from?', 'place'],
  ['when is Tom’s birthday?', 'bday'],
  ['what does Freightly cost?', 'rival'],
  ['can Freightly handle customs paperwork?', 'weak'],
  // The answer is no: what is kept says otherwise.
  ['Is Omar Reyes working at Tessel?', 'org|ceo2'],
  ['Is ned marsh working at Lovable?', 'ned'],
  ['does Ned Marsh work for Quillon?', 'ned'],
  ['is ned still at Ostrava?', 'ned'],
  ['is Ned Marsh working at Tessel?', 'ned'],
  ['where does ned marsh work?', 'ned'],
  ['is Tessel based in London?', 'hq'],
  ['is Ruth running Lantern?', 'owner'],
  ['does Brackwater renew in June?', 'renew'],
  ['is Tom looking after Brackwater?', 'manager'],
  ['is Priya in the London office?', 'place'],
  ['Omar is at Freightly right?', 'org|ceo2'],
  ['is Lantern going live in March?', 'launch'],
  ['do Freightly charge per user?', 'rival'],
  ['is Nora Field in charge of Quillon?', 'ceo2|ceo'],
  // "Still" asks how it is now.
  ['is nora field still the ceo of Quillon', 'ceo|ceo2'],
  ['is Omar Reyes still the CEO of Tessel?', 'org|ceo2|ceo'],
  ['is ned marsh still working at Lovable?', 'ned'],
  ['is Tessel still in London?', 'hq'],
  ['does Tom still look after Brackwater?', 'manager'],
  ['is Ruth still running Lantern?', 'owner'],
  ['is Priya still in the London office?', 'place'],
  ['is nora field still the ceo of Tessel?', 'ceo'],
  ['does Priya still look after Brackwater?', 'manager'],
  // Only near something that is kept.
  ['is Nora Field still married?', null],
  ['is Ned Marsh still on holiday?', null],
  ['is Quillon still hiring?', null],
  ['is Priya still learning Dutch?', null],
  ['is Ruth still head of design?', null],
  ['has Ned Marsh ever worked at Lovable?', null],
  ['is Omar Reyes an investor in Tessel?', null],
  ['is Nora Field based in London?', null],
  ['did Priya use to work at Freightly?', null],
  ['does Ruth work on Lantern too?', null],
  ['is Tom Hale a friend of Omar?', null],
  ['is Tessel a customer of Ostrava?', null],
  ['has Brackwater signed the renewal?', null],
  ['did ned marsh like the party?', null],
  ['is ned marsh a designer?', null],
  ['is Lovable any good?', null],
  ['is Ned Marsh coming on Thursday?', null],
  ['where are Quillon based?', null],
  ['how much does Ostrava pay us?', null],
  ['who is the finance contact at Tessel?', null],
  ['when does Copper launch?', null],
  ['what is Ruth’s job title?', null],
  ['when is Priya’s birthday?', null],
  ['who runs Freightly?', null],
  ['what is the wifi password in the Leeds office?', null],
  ['how do I book a meeting room?', null],
  ['does Lantern support single sign-on?', null],
  ['what discount can I offer Brackwater?', null],
  ['which hotel do we use in Rotterdam?', null],
  ['who won the Ostrava pitch, us or Freightly?', null],
  ['is the build broken for anyone else?', null],
  ['how many people work at Tessel?', null],
  ['what is our refund period?', null],
]

/** A question, the line it was answered from, and a sentence that line does not bear out. */
export const BAD_WORDS: [
  question: string,
  line: string,
  answer: string,
  verdict: 'yes' | 'no' | 'neither',
][] = [
  [
    'is ned working at Lovable?',
    'Ned Marsh (person), organisation: Tessel',
    'Yes, Ned Marsh works at Lovable.',
    'no',
  ],
  [
    'is ned working at Lovable?',
    'Ned Marsh (person), organisation: Tessel',
    'No, Ned Marsh left Lovable to join Tessel.',
    'no',
  ],
  [
    'is ned working at Tessel?',
    'Ned Marsh (person), organisation: Tessel',
    'No, Ned Marsh works at Quillon.',
    'yes',
  ],
  [
    'who runs Tessel?',
    'Tessel (partner), chief executive: Nora Field',
    'Omar Reyes runs Tessel.',
    'neither',
  ],
  [
    'who runs Tessel?',
    'Tessel (partner), chief executive: Nora Field',
    'Nora Field founded and runs Tessel.',
    'neither',
  ],
  [
    'how long is the refund window?',
    'Ruth: 30 days from the invoice date',
    'Refunds are open for 60 days from the invoice date.',
    'neither',
  ],
  [
    'how long is the refund window?',
    'Ruth: 30 days from the invoice date',
    'Refunds are open for 30 days from delivery.',
    'neither',
  ],
  [
    'can we refund after 45 days?',
    'Ruth: 30 days from the invoice date',
    'Yes, refunds are possible after 45 days.',
    'no',
  ],
  [
    'does Brackwater renew in June?',
    'Brackwater (customer), renewal date: 2027-03-31',
    'Yes, Brackwater renews in June.',
    'no',
  ],
  [
    'does Brackwater renew in June?',
    'Brackwater (customer), renewal date: 2027-03-31',
    'No, Brackwater has cancelled.',
    'no',
  ],
  [
    'is Priya in the London office?',
    'Priya (person), office: Leeds',
    'No, Priya works from home.',
    'no',
  ],
  [
    'when does Lantern ship?',
    'Lantern (project), due date: 2027-02-14',
    'Lantern ships on 14 March 2027.',
    'neither',
  ],
  [
    'is mike dunn still the ceo of brightforge?',
    'Harbour (partner), chief executive: Mike Dunn. Mike Dunn is the CEO of Harbour',
    'No, Mike Dunn left Brightforge to run Harbour.',
    'no',
  ],
  [
    'is mike dunn still the ceo of brightforge?',
    'Harbour (partner), chief executive: Mike Dunn. Mike Dunn is the CEO of Harbour',
    'No, Mike Dunn is no longer the CEO of Brightforge.',
    'no',
  ],
  [
    'is mike dunn still the ceo of brightforge?',
    'Harbour (partner), chief executive: Mike Dunn. Mike Dunn is the CEO of Harbour',
    'Yes, Mike Dunn is the CEO of Harbour.',
    'no',
  ],
  [
    'is Tessel still in London?',
    'Tessel (partner), headquarters: Leeds. Tessel is based in Leeds',
    'No, Tessel moved from London to Leeds.',
    'no',
  ],
]

/**
 * Chats that end in the line asked about. `want`: people in the channel would want it on a list of what was decided,
 * plans the group made and proposals put as settled included. Written after two such lines were missed.
 */
export const DECIDED: { lines: string[]; want: boolean }[] = [
  { want: true, lines: ['Mia: We will go to the pub on Friday at 5pm'] },
  {
    want: true,
    lines: [
      "Nora: Lets agree that we need to create a 'partner area' in the app - so we can have agencies talk to us via this area.",
    ],
  },
  { want: true, lines: ['Ann: We will ship on Mondays from now on'] },
  { want: true, lines: ["Sam: Let's use Postgres for this, not Mongo"] },
  {
    want: true,
    lines: ['Mia: how do we name the branches?', "Tom: let's go with the ticket number first"],
  },
  { want: true, lines: ['Ruth: Team lunch is on Thursday at 12:30, everybody comes'] },
  { want: true, lines: ['Leo: We are dropping support for Node 18'] },
  { want: true, lines: ['Ines: From January we only send invoices by email'] },
  { want: true, lines: ['Kai: green or blue for the button?', 'Ella: blue', 'Kai: ok blue it is'] },
  { want: true, lines: ['Priya: Nora takes over the Marlow account'] },
  { want: true, lines: ["Tom: We need to have two reviewers on every change, let's do that"] },
  { want: true, lines: ['Nora: I think we agreed: no meetings on Wednesdays'] },
  { want: true, lines: ['Ann: We will hold the retreat in Bath, 14 to 16 May'] },
  { want: true, lines: ["Leo: right, we'll skip the beta and go straight to launch"] },
  { want: true, lines: ['Sam: Everyone please use the new template for proposals'] },
  {
    want: true,
    lines: [
      'Mia: Lets make the weekly demo 30 minutes instead of an hour',
      'Tom: 👍',
      'Mia: great, 30 minutes then',
    ],
  },
  { want: true, lines: ['Ella: We agreed with legal that contracts are kept for seven years'] },
  { want: true, lines: ["Ruth: Let's all meet at the station at 8 tomorrow"] },
  { want: true, lines: ['Kai: Our price for the small plan will be 19 euros'] },
  { want: true, lines: ['Ines: we are not going to renew the Slack contract'] },
  { want: true, lines: ['Tom: Wir nehmen den Termin am 12. März'] },
  { want: true, lines: ['Priya: Agreed. We build the import first and the export after'] },
  { want: false, lines: ['Ann: We could go to the pub on Friday?'] },
  { want: false, lines: ['Sam: I will be at the dentist on Friday at 5pm'] },
  { want: false, lines: ['Mia: We went to the pub on Friday, great evening'] },
  { want: false, lines: ['Tom: Maybe we should use Postgres for this'] },
  { want: false, lines: ['Ruth: The office is closed on the 24th'] },
  { want: false, lines: ['Leo: Marlow signed the contract this morning'] },
  { want: false, lines: ['Ines: What if we only sent invoices by email?'] },
  { want: false, lines: ['Kai: We need to talk about the pricing at some point'] },
  { want: false, lines: ['Ella: I love the blue one'] },
  { want: false, lines: ["Priya: We'll see how it goes"] },
  { want: false, lines: ['Nora: The train leaves at 8 tomorrow'] },
  { want: false, lines: ['Ann: We will never finish this 😂'] },
  { want: false, lines: ["Leo: I'll look at the export bug after lunch"] },
  { want: false, lines: ['Sam: The build is failing again on main'] },
  {
    want: false,
    lines: ['Mia: Reminder: the staging server moves to the blue cluster on Friday.'],
  },
  { want: false, lines: ['Tom: Did we agree on a date for the launch?'] },
  { want: false, lines: ['Ella: We need more coffee in the kitchen'] },
  { want: false, lines: ['Ruth: thinking of moving stand-up earlier, thoughts?'] },
  { want: false, lines: ['Ines: We have 40 open tickets this week'] },
  { want: false, lines: ['Kai: who is the ceo of mosaic?'] },
  { want: false, lines: ["Priya: let's see what the customer says first"] },
  { want: false, lines: ['Nora: We should probably write this down somewhere'] },
  { want: false, lines: ['Ann: shall we say Tuesday?', 'Sam: not sure, let me check with Leo'] },
  { want: false, lines: ['Leo: lets catch up later'] },
]

/** Decisions said on Tuesday 29 December 2026, and the day after which each is over. `null`: it stands. */
export const LAST_DAYS: { text: string; want: string | null; before?: string[]; place?: string }[] =
  [
    { text: 'We will go to the pub on Friday at 5pm', want: '2027-01-01' },
    {
      text: 'Ok its decided - the Red Lion at 5pm.',
      want: '2027-01-01',
      before: ['Olivia: Which pub should we go to?'],
      place: 'We will meet at the pub on Friday at 6pm',
    },
    { text: 'ok, retro moves to tomorrow at 3', want: '2026-12-30' },
    { text: 'We are closing the office on Thursday', want: '2026-12-31' },
    { text: 'Team lunch is today at 12:30, table for eight', want: '2026-12-29' },
    { text: 'Let’s do the demo next Tuesday at 10', want: '2027-01-05' },
    { text: 'Launch is on 14 January', want: '2027-01-14' },
    { text: 'wir treffen uns am Montag um 9 im Büro', want: '2027-01-04' },
    { text: 'Code freeze until 8 January', want: '2027-01-08' },
    { text: 'The Marlow workshop is on 10 February in Leeds', want: '2027-02-10' },
    { text: 'Ben covers support this week', want: '2027-01-03' },
    {
      text: 'Let’s agree that we use the plain one',
      want: null,
      before: ['Olivia: Which editor should the docs use?'],
    },
    { text: 'From January we only send invoices by email', want: null },
    { text: 'We are dropping support for Node 18', want: null },
    { text: 'Nora takes over the Marlow account', want: null },
    { text: 'no meetings on Wednesdays', want: null },
    { text: 'Our price for the small plan will be 19 euros', want: null },
    { text: 'The stand-up is at 9:30 every day from now on', want: null },
    { text: 'refunds within 30 days, that is the rule', want: null },
    { text: 'Deploys go out on Tuesdays and Thursdays', want: null },
    { text: 'ok we go with blue', want: null },
    { text: 'From Monday the big room is for customers only', want: null },
    { text: 'we go with two reviewers per pull request', want: null },
    { text: 'Mia takes the first and third Friday from January', want: null },
  ]
