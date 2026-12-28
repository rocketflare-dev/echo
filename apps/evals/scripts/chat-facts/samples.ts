/**
 * Invented chats and what is worth keeping from each. No real person, customer or message is here.
 *
 * The workspace is Harbourline, which makes software for freight companies. `want` is every fact a careful
 * colleague would write down; `also` is true and harmless, neither asked for nor counted against. Anything
 * else a reading reports is wrong. `ask` is the message where somebody says "@echo remember this".
 */
export interface Fact {
  type: 'customer' | 'partner' | 'project' | 'person' | 'competitor' | 'decision' | 'other' | RegExp
  /** Of the entity's name. */
  name: RegExp
  key: string | RegExp
  /** Of the value, as text; a date is YYYY-MM-DD. */
  value: RegExp
}
export interface Sample {
  id: string
  about: string
  channel: string
  /** The day it was said, in UTC. */
  day: string
  /** `HH:MM Name: text`. */
  lines: string[]
  want: Fact[]
  also?: Fact[]
  ask?: number
}
export const f = (type: Fact['type'], name: RegExp, key: Fact['key'], value: RegExp): Fact => ({
  type,
  name,
  key,
  value,
})
export const ANY = /./

export const SAMPLES: Sample[] = [
  {
    id: 'i-and-we',
    about: 'I and we, and a yes that means nothing alone',
    channel: '#sales',
    day: '2026-12-14',
    lines: [
      '09:02 Priya Shah: Northgate Haulage signed this morning!',
      '09:03 Tom Eade: brilliant. who looks after them from here?',
      '09:04 Priya Shah: I will. Their main person is Colin Marsh, ops director',
      '09:05 Tom Eade: great, and it is the £48k a year one?',
      '09:05 Priya Shah: yes',
    ],
    want: [
      f('customer', /northgate/i, 'status', /active/i),
      f('customer', /northgate/i, 'account_owner', /priya/i),
      f('customer', /northgate/i, 'main_contact', /colin/i),
      f('customer', /northgate/i, 'contract_value', /48/),
      f('person', /colin/i, 'job_title', /op(eration)?s director/i),
    ],
    also: [
      f('person', /colin/i, 'organisation', /northgate/i),
      f('customer', /northgate/i, 'contract_start', /2026-12-14/),
      f('person', /priya|tom/i, 'organisation', /harbourline/i),
      f('customer', /northgate/i, 'industry', /haul|freight/i),
    ],
    ask: 4,
  },
  {
    id: 'plan-changes',
    about: 'a plan that changes twice in one stretch',
    channel: '#product',
    day: '2026-12-15',
    lines: [
      '10:10 Marta Ruiz: Dock Scheduler needs a date. 12 January?',
      '10:12 Jonas Weil: tight. testing alone is a week',
      '10:13 Marta Ruiz: 19 January then',
      '10:20 Jonas Weil: the driver app is not ready before the 23rd. can we say 26 January 2027',
      '10:21 Marta Ruiz: ok, 26 January it is. I will tell support',
      '10:22 Jonas Weil: thanks',
    ],
    want: [f('project', /dock scheduler/i, 'due_date', /2027-01-26/)],
    also: [
      f('decision', /dock|launch|release|date/i, ANY, ANY),
      f('project', /dock scheduler/i, 'status', /planned|active/i),
    ],
    ask: 4,
  },
  {
    id: 'two-topics',
    about: 'two topics at once',
    channel: '#general',
    day: '2026-12-16',
    lines: [
      '14:00 Tom Eade: Who is leading the Rotterdam pilot now that Ade has moved?',
      '14:01 Lena Voss: anyone want the last mince pie',
      '14:02 Marta Ruiz: Sam Okoro is, from today',
      '14:02 Jonas Weil: me!!',
      '14:03 Tom Eade: thanks. is it still for Kestrel Shipping?',
      '14:04 Lena Voss: too late, eaten',
      '14:05 Marta Ruiz: yes, for Kestrel',
    ],
    want: [
      f('project', /rotterdam/i, 'lead', /sam/i),
      f('project', /rotterdam/i, 'customer', /kestrel/i),
    ],
    also: [
      f('project', /rotterdam/i, 'status', /active/i),
      f('project', /rotterdam/i, 'lead', /ade/i),
      f('customer', /kestrel/i, 'status', /active/i),
    ],
    ask: 6,
  },
  {
    id: 'joke',
    about: 'a joke said as a fact',
    channel: '#random',
    day: '2026-12-16',
    lines: [
      '16:30 Jonas Weil: the build broke again. I am moving to a farm',
      '16:31 Lena Voss: Jonas is now Head of Goats at Harbourline',
      '16:31 Jonas Weil: finally a job I am qualified for',
      '16:32 Tom Eade: FreightPilot should buy us and give Jonas his goats',
      '16:33 Lena Voss: 😂',
    ],
    want: [],
  },
  {
    id: 'small-talk',
    about: 'nothing worth keeping',
    channel: '#general',
    day: '2026-12-17',
    lines: [
      '08:55 Lena Voss: morning all',
      '08:56 Priya Shah: morning! trains are a mess',
      '08:58 Tom Eade: running ten minutes late, start without me',
      '09:10 Priya Shah: no worries',
      '09:41 Tom Eade: here now',
    ],
    want: [],
  },
  {
    id: 'debugging',
    about: 'work that is over by lunch',
    channel: '#engineering',
    day: '2026-12-17',
    lines: [
      '11:00 Jonas Weil: staging is throwing 502s, anyone deploying?',
      '11:02 Sam Okoro: me, sorry. rolling back',
      '11:06 Sam Okoro: rolled back, can you try again',
      '11:07 Jonas Weil: works. what was it',
      '11:09 Sam Okoro: missing env var. I will add it and go again after lunch',
    ],
    want: [],
  },
  {
    id: 'maybe',
    about: 'ideas, questions and hopes that nobody agreed',
    channel: '#sales',
    day: '2026-12-17',
    lines: [
      '13:00 Tom Eade: could we get Bluefin Logistics to £60k if we threw in the API?',
      '13:02 Priya Shah: maybe. they have not even seen a demo',
      '13:03 Tom Eade: what if we offered them a free quarter',
      '13:05 Priya Shah: let me think about it. they might go with FreightPilot anyway',
      '13:06 Tom Eade: true',
    ],
    want: [f('customer', /bluefin/i, 'status', /prospect/i)],
    ask: undefined,
  },
  {
    id: 'decision',
    about: 'a decision with its reason, and who made it',
    channel: '#product',
    day: '2026-12-18',
    lines: [
      '09:30 Marta Ruiz: Pricing page: do we show prices or "contact us"?',
      '09:33 Priya Shah: half my calls are people who only wanted the number',
      '09:35 Tom Eade: FreightPilot shows theirs, from $99 a month',
      '09:36 Marta Ruiz: ok. decided: we publish our prices, starting in January',
      '09:37 Priya Shah: 🙌',
    ],
    want: [
      f('decision', /pric/i, 'decided', /publish|show/i),
      f('decision', /pric/i, 'decided_by', /marta/i),
      f('decision', /pric/i, 'decided_on', /2026-12-18/),
      f('competitor', /freightpilot/i, 'starting_price', /99/),
    ],
    also: [f('decision', /pric/i, 'about', ANY)],
    ask: 3,
  },
  {
    id: 'decision-again',
    about: 'the same decision, spoken of later in other words, and changed',
    channel: '#sales',
    day: '2026-12-21',
    lines: [
      '10:00 Priya Shah: when do the public prices go up?',
      '10:02 Marta Ruiz: February now, not January. legal wants to read the page first',
      '10:03 Priya Shah: ok I will tell people February',
    ],
    want: [f('decision', /pric/i, 'decided', /februar/i)],
    also: [
      f('decision', /pric/i, 'decided', /publish|show|public/i),
      f('decision', /pric/i, 'decided_by', /marta/i),
      f('decision', /pric/i, 'decided_on', /2026-12-21/),
      f('decision', /pric/i, 'about', ANY),
      f('project', /pric/i, ANY, ANY),
    ],
    ask: 1,
  },
  {
    id: 'tomorrow',
    about: 'days said from where the speaker stands',
    channel: '#customers',
    day: '2026-12-17',
    lines: [
      '15:00 Priya Shah: Kestrel Shipping renews next Friday',
      '15:01 Tom Eade: the 25th?? nobody will be there',
      '15:02 Priya Shah: good point, I meant their contract ends 31 December. I will ring them tomorrow',
      '15:04 Tom Eade: ok',
    ],
    want: [f('customer', /kestrel/i, 'renewal_date', /2026-12-31/)],
    also: [
      f('customer', /kestrel/i, 'status', /active/i),
      f('customer', /kestrel/i, 'account_owner', /priya/i),
    ],
    ask: 2,
  },
  {
    id: 'corrected',
    about: 'a mistake put right by someone else',
    channel: '#partners',
    day: '2026-12-18',
    lines: [
      '11:20 Lena Voss: Who do we talk to at Portlink?',
      '11:22 Tom Eade: Grace Lin I think, she runs partnerships',
      '11:25 Marta Ruiz: Grace left in the autumn. It is Dev Anand now',
      '11:26 Tom Eade: ah, right',
      '11:26 Lena Voss: thanks both, will email Dev',
    ],
    want: [f('partner', /portlink/i, 'main_contact', /dev/i)],
    also: [
      f('person', /dev/i, 'organisation', /portlink/i),
      f('partner', /portlink/i, 'status', /active/i),
      f('person', /dev/i, 'job_title', /partner/i),
    ],
    ask: 2,
  },
  {
    id: 'hearsay',
    about: 'a rumour, and somebody saying not to repeat it',
    channel: '#random',
    day: '2026-12-21',
    lines: [
      '12:10 Tom Eade: heard a rumour FreightPilot is about to be sold',
      '12:11 Lena Voss: from who',
      '12:12 Tom Eade: someone at the conference, so take it with a pinch of salt',
      '12:13 Lena Voss: would explain why their CEO has gone quiet',
    ],
    want: [],
  },
  {
    id: 'own-news',
    about: 'a person says something about themselves',
    channel: '#general',
    day: '2026-12-21',
    lines: [
      '09:00 Sam Okoro: some news: from today I am Head of Delivery 🎉',
      '09:01 Marta Ruiz: well deserved!',
      '09:02 Lena Voss: congratulations! are you staying in Leeds?',
      '09:03 Sam Okoro: thank you! and yes, still in Leeds',
    ],
    want: [
      f('person', /sam/i, 'job_title', /head of delivery/i),
      f('person', /sam/i, 'location', /leeds/i),
    ],
    also: [f('person', /sam/i, 'organisation', /harbourline/i)],
  },
  {
    id: 'cancelled',
    about: 'a project stopped in passing',
    channel: '#product',
    day: '2026-12-22',
    lines: [
      '16:00 Jonas Weil: do you still want the Fax Gateway tickets kept open?',
      '16:04 Marta Ruiz: no, we stopped that one last week. close them',
      '16:05 Jonas Weil: with pleasure',
      '16:06 Lena Voss: rest in peace fax',
    ],
    want: [f('project', /fax/i, 'status', /cancel/i)],
    also: [f('decision', /fax/i, ANY, ANY)],
  },
]
