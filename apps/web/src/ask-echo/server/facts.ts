/**
 * What Echo keeps facts about, read from the Knowledge base's documents while the `knowledge-facts` flag is on
 * (docs/app/knowledge.md), and from public channels (`messaging/server/facts/`). Never from a private
 * conversation: kit-ai's `facts/internal/extract.ts` refuses those.
 *
 * Each key holds ONE value. Two sources that give one key different values are shown to a person as a
 * disagreement, so what has several true answers at once (a customer's products, a competitor's strengths) is
 * no key: a search of the documents answers it.
 *
 * "@echo remember this" is not held to these keys: what a person asks for is theirs to choose, so it may be kept
 * under a key of its own, and about anything at all (`other`).
 *
 * `type` is stored with every fact. Renaming one leaves its facts behind.
 */
import type { ServerPlugin } from '@rocketflare/kit-sdk/plugin-types'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { z } from 'zod'

const type = (name: string) => `${ASK_ECHO_ID}.${name}`
const PERSON = type('person')
const text = (what: string) => z.string().describe(what)
const isEmail = (value: string) => z.email().safeParse(value.trim()).success
/** What is worth knowing about any company, whichever of the types it is. */
const company = {
  headquarters: text(
    'The town or country the company is based in, only where the text says so: not a place they work from or deliver to'
  ),
  chief_executive: text('Who runs the company: its CEO, managing director or equivalent'),
}
const day = (what: string) => z.iso.date().describe(what)

export const factTypes = [
  {
    type: type('customer'),
    label: 'Customer',
    facts: z.object({
      status: z
        .enum(['prospect', 'active', 'paused', 'former'])
        .describe('Where they stand as a customer of ours'),
      main_contact: text('The main contact at the customer'),
      account_owner: text('Who on our side looks after them'),
      industry: text('The industry they are in'),
      ...company,
      contract_value: text('What the contract is worth, with its currency and period'),
      contract_start: day('When the contract starts'),
      renewal_date: day('When the contract renews or ends'),
    }),
    refs: { main_contact: PERSON, account_owner: PERSON, chief_executive: PERSON },
  },
  {
    type: type('partner'),
    label: 'Partner',
    facts: z.object({
      status: z
        .enum(['proposed', 'active', 'ended'])
        .describe('Where the partnership with us stands'),
      partnership: text('What the partnership is for'),
      ...company,
      main_contact: text('The main contact at the partner'),
      relationship_owner: text('Who on our side looks after the partnership'),
      agreement_start: day('When the agreement starts'),
      renewal_date: day('When the agreement renews or ends'),
    }),
    refs: { main_contact: PERSON, relationship_owner: PERSON, chief_executive: PERSON },
  },
  {
    type: type('project'),
    label: 'Project',
    facts: z.object({
      status: z
        .enum(['planned', 'active', 'paused', 'done', 'cancelled'])
        .describe('Where the project stands'),
      customer: text('The customer it is for'),
      lead: text('Who leads it'),
      goal: text('What it is meant to achieve, in a few words'),
      start_date: day('When it starts'),
      due_date: day('When it is due'),
      budget: text('Its budget, with the currency'),
    }),
    refs: { customer: type('customer'), lead: PERSON },
  },
  {
    type: PERSON,
    label: 'Person',
    facts: z.object({
      job_title: text('Their job title'),
      organisation: text('The organisation they work for'),
      // Not `z.email()`, which changes the schema a model is given: every document would count as unread.
      email: text('Their work email address').refine(isEmail, 'Not an email address'),
      location: text('The town or country they work from'),
    }),
    linksTo: { organisation: [type('customer'), type('partner'), type('competitor')] },
  },
  {
    type: type('competitor'),
    label: 'Competitor',
    facts: z.object({
      standing: text('How they rank among our competitors, such as our biggest'),
      ...company,
      main_product: text('Their main product that competes with ours'),
      starting_price: text('The lowest price they charge, with its currency and period'),
      target_market: text('Who they mostly sell to'),
      website: text('Their website'),
    }),
    refs: { chief_executive: PERSON },
  },
  {
    // What someone asked Echo to remember that is none of the above. Nothing is read into it by itself.
    type: type('other'),
    label: 'Other',
    facts: z.object({ note: text('What to remember about it') }),
    askedOnly: true,
  },
] as const satisfies NonNullable<ServerPlugin['knowledgeEntityTypes']>
