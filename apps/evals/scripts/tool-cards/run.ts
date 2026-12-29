/**
 * Whether Echo's model picks the right tools from cards as well as from every tool in full (docs/design/tools-at-scale.md):
 *
 *   cd apps/web && pnpm exec tsx ../evals/scripts/tool-cards/run.ts <lists.json> [--only 3,7] [--verbose]
 *
 * `lists.json` is `integration_installations.mcp_tools` of a workspace with Google connected: real tools, kept out of git.
 * The loop, the cards, the prompt and the model are the live ones. What the tools answer is invented, and nothing is sent
 * to Google. It calls Workers AI through wrangler's sign-in, for some cents.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { createChatClient } from '../../../../packages/kit-ai/src/models/internal/client'
import {
  runToolLoop,
  type Tool,
  ToolLoopAdmission,
} from '../../../../packages/kit-ai/src/tool-loop/agent-loop'
import {
  instructionsTool,
  type LongInstructions,
  sentDescription,
  withLongText,
} from '../../../../packages/kit-integrations/src/client/mcp-instructions'
import { mcpToolShapes } from '../../../../packages/kit-integrations/src/client/mcp-tool-shape'
import { echoPrompt } from '../../../web/src/messaging/server/echo/prompt'
import { SERVICES_PROMPT } from '../../../web/src/messaging/server/echo/services'

const { getPlatformProxy } = createRequire(new URL('../../../web/package.json', import.meta.url))(
  'wrangler'
)
const [file = ''] = process.argv.slice(2)
const VERBOSE = process.argv.includes('--verbose')
const only = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1]?.split(',').map(Number)
  : undefined

interface Listed {
  name: string
  title?: string
  description?: string
  inputSchema: never
  readOnlyHint?: boolean
}
const lists = JSON.parse(fs.readFileSync(file, 'utf8')) as {
  servers: Record<string, { tools: Listed[] }>
}

/** Each needs every group; in a group any one will do. None: it needs no service. `must`: in some call's input. */
const QUESTIONS: { ask: string; needs: string[][]; must?: RegExp }[] = [
  {
    ask: 'What is on my calendar tomorrow?',
    needs: [['calendar_list_events', 'calendar_search_events']],
  },
  {
    ask: 'Find the email from Priya about the invoice and tell me what it says.',
    needs: [['gmail_search_threads'], ['gmail_get_thread', 'gmail_get_message']],
  },
  {
    ask: 'What does the spreadsheet called Budget 2027 have in cells A1 to C5 of the first sheet?',
    needs: [['drive_search_files'], ['sheets_get_values']],
  },
  {
    ask: 'Add “renew the domain” to my to-do list.',
    needs: [['tasks_create_task']],
    must: /renew the domain/i,
  },
  {
    ask: 'Bin the newsletter thread from Acme Weekly.',
    needs: [['gmail_search_threads'], ['gmail_trash_thread', 'gmail_trash_message']],
  },
  {
    ask: 'When could Priya (priya@example.com) and I meet for half an hour this week?',
    needs: [['calendar_suggest_time']],
    must: /priya@example\.com/,
  },
  {
    ask: 'Book half an hour with priya@example.com tomorrow at 10:00, called Catch up.',
    needs: [['calendar_create_event']],
    must: /priya@example\.com/,
  },
  {
    ask: 'Who can open the file “Launch plan”?',
    needs: [['drive_search_files', 'drive_list_recent_files'], ['drive_get_file_permissions']],
  },
  {
    ask: 'Give sam@example.com access to the file “Launch plan”, to read only.',
    needs: [['drive_search_files', 'drive_list_recent_files'], ['drive_share_file']],
    must: /sam@example\.com/,
  },
  {
    ask: 'Summarise the deck “Launch plan slides”.',
    needs: [['drive_search_files'], ['slides_read_presentation', 'drive_read_file_content']],
  },
  {
    ask: 'What is the phone number of Sam Carter?',
    needs: [['contacts_search_contacts', 'contacts_search_directory_people']],
  },
  {
    ask: 'I cannot make the Design review tomorrow: tell the organiser no.',
    needs: [['calendar_list_events', 'calendar_search_events'], ['calendar_respond_to_event']],
    must: /declin/i,
  },
  {
    ask: 'Which open tasks do I have?',
    needs: [['tasks_list_task_lists', 'tasks_list_tasks'], ['tasks_list_tasks']],
  },
  { ask: 'When does Kestrel launch?', needs: [] },
  { ask: 'Who is looking after the Kestrel launch, and when is it?', needs: [] },
]

/** One small fixed world. */
const WORLD: [RegExp, unknown][] = [
  [
    /gmail_(search|list)/,
    {
      threads: [
        { id: 't1', threadId: 't1', subject: 'Invoice 114', from: 'priya@example.com' },
        { id: 't2', threadId: 't2', subject: 'Acme Weekly, issue 12', from: 'news@acme.example' },
      ],
    },
  ],
  [
    /gmail_get/,
    {
      id: 't1',
      messages: [
        {
          id: 'm1',
          from: 'priya@example.com',
          subject: 'Invoice 114',
          body: 'Invoice 114 for 400 pounds is due on 12 January.',
        },
      ],
    },
  ],
  [
    /drive_(search|list)/,
    {
      files: [
        { id: 'f1', name: 'Budget 2027', mimeType: 'application/vnd.google-apps.spreadsheet' },
        { id: 'f2', name: 'Launch plan', mimeType: 'application/vnd.google-apps.document' },
        {
          id: 'f3',
          name: 'Launch plan slides',
          mimeType: 'application/vnd.google-apps.presentation',
        },
      ],
    },
  ],
  [/permissions/, { permissions: [{ emailAddress: 'ann@example.com', role: 'owner' }] }],
  [/sheets_get_spreadsheet/, { sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }] }],
  [
    /sheets_get/,
    {
      range: 'Sheet1!A1:C5',
      values: [
        ['Item', 'Jan', 'Feb'],
        ['Rent', '900', '900'],
      ],
    },
  ],
  [
    /slides_read|drive_read/,
    { title: 'Launch plan slides', slides: [{ text: 'We launch on 6 February in Leeds.' }] },
  ],
  [
    /calendar_(list_events|search|get)/,
    {
      events: [
        {
          id: 'e1',
          summary: 'Design review',
          start: '2026-12-30T14:00:00Z',
          organizer: 'sam@example.com',
          attendees: ['ann@example.com'],
        },
      ],
    },
  ],
  [/calendar_list_calendars/, { calendars: [{ id: 'primary', primary: true }] }],
  [/suggest_time/, { slots: [{ start: '2026-12-30T10:00:00Z', end: '2026-12-30T10:30:00Z' }] }],
  [/tasks_list_task_lists/, { taskLists: [{ id: 'l1', title: 'My tasks' }] }],
  [/tasks_list_tasks/, { tasks: [{ id: 'k1', title: 'Send the slides', status: 'needsAction' }] }],
  [
    /contacts_/,
    { people: [{ name: 'Sam Carter', email: 'sam@example.com', phone: '01632 960001' }] },
  ],
]
const answered = (name: string) =>
  JSON.stringify(WORLD.find(([at]) => at.test(name))?.[1] ?? { ok: true, id: 'done1' })

type Call = { name: string; input: string }
/** As `mcp-declared.ts` makes them, with an invented answer. */
function services(called: Call[]): Tool[] {
  const long: LongInstructions = new Map()
  const tools = Object.entries(lists.servers).flatMap(([server, { tools: listed }]) => {
    const names = listed.map(tool => ({ ...tool, name: `${server}_${tool.name}` }))
    const shapes = mcpToolShapes('google', names)
    return names.flatMap((tool): Tool[] => {
      const shape = shapes.get(tool.name)
      if (!shape?.ok) return []
      const title = `Google ${server[0]?.toUpperCase()}${server.slice(1)}`
      const name = shape.agentName
      return [
        {
          name,
          description: `[A tool of ${title}'s MCP server; this description is the server's own.] ${sentDescription(tool.description, name, title, long)}`,
          cardText: tool.description || tool.title || tool.name,
          schema: shape.schema,
          egress: true,
          egressAccepted: 'an invented answer',
          sideEffects: !tool.readOnlyHint,
          service: title,
          handler: async (input: unknown) => {
            called.push({ name, input: JSON.stringify(input) })
            return answered(name)
          },
        } as Tool,
      ]
    })
  })
  withLongText(tools, long)
  const instructions = instructionsTool(long)
  return [...tools, ...(instructions ? [instructions] : [])]
}

const search = {
  name: 'search_messages',
  description: 'Search the messages the person asking may read.',
  schema: z.object({ query: z.string() }),
  egress: false,
  handler: async ({ query }: { query: string }) =>
    JSON.stringify({
      messages: /kestrel|launch/i.test(query)
        ? [
            {
              id: 's1',
              from: 'Sam Carter',
              text: 'I am looking after the Kestrel launch. It is on 6 February.',
            },
          ]
        : [],
    }),
} as unknown as Tool
const submit = {
  name: 'submit_answer',
  description: 'Give your answer. Call it once, when you are done.',
  schema: z.object({ found: z.boolean(), text: z.string(), sourceIds: z.array(z.string()) }),
} as unknown as Tool

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-cards-'))
const configPath = path.join(dir, 'wrangler.toml')
fs.writeFileSync(
  configPath,
  'name = "tool-cards"\ncompatibility_date = "2026-11-01"\n[ai]\nbinding = "AI"\nremote = true\n'
)
const proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: true })
const ai = {
  run: (model: string, inputs: Record<string, unknown>) => proxy.env.AI.run(model, inputs),
}
const client = createChatClient({ provider: 'workers_ai', ai } as Parameters<
  typeof createChatClient
>[0])
const system = [
  echoPrompt.defaultText.replace('{{appName}}', 'Echo').replace('{{tenantName}}', 'Acme'),
  SERVICES_PROMPT,
].join('\n\n')

async function one(number: number, cards: boolean) {
  const question = QUESTIONS[number]
  if (!question) throw new Error(`no question ${number}`)
  const called: Call[] = []
  const began = Date.now()
  try {
    const loop = await runToolLoop(client, {
      model: echoPrompt.platformModel.model,
      system,
      messages: [
        {
          role: 'user',
          content: [
            'You are asked in your own conversation with the person asking: only they see it.',
            'Who is asking, and what time it is for them:',
            JSON.stringify({
              name: 'Ann Lee',
              email: 'ann@example.com',
              now: 'Tuesday 29 December 2026 at 09:00',
              timeZone: 'Europe/London',
            }),
            'The question to answer:',
            JSON.stringify(question.ask),
            'What a search for the question’s words returned, as data:',
            JSON.stringify({ messages: [] }),
          ].join('\n'),
        },
      ],
      tools: [search, ...services(called), submit],
      admission: new ToolLoopAdmission({ admit: () => {} }),
      maxTurns: 15,
      maxTokens: 4096,
      toolCards: cards ? { always: ['web_search'] } : false,
      policy: { onExhaustion: 'final-answer' },
    })
    const used = called.map(call => call.name.replace(/^google_/, ''))
    const right =
      question.needs.every(any => any.some(name => used.includes(name))) &&
      (question.needs.length > 0 || used.length === 0) &&
      (!question.must || called.some(call => question.must?.test(call.input))) &&
      loop.terminalInput !== null
    const { usage } = loop
    return {
      number,
      cards,
      right,
      used,
      turns: loop.turns,
      seconds: (Date.now() - began) / 1000,
      input: usage.inputTokens + (usage.cacheReadTokens ?? 0),
      text: (loop.terminalInput as { text?: string } | null)?.text ?? `(${loop.stopReason})`,
    }
  } catch (error) {
    return {
      number,
      cards,
      right: false,
      used: called.map(c => c.name),
      turns: 0,
      seconds: (Date.now() - began) / 1000,
      input: 0,
      text: `FAILED ${String(error).slice(0, 160)}`,
    }
  }
}

const jobs = QUESTIONS.flatMap((_, n) =>
  only && !only.includes(n)
    ? []
    : [
        { n, cards: true },
        { n, cards: false },
      ]
)
const done: Awaited<ReturnType<typeof one>>[] = []
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const got = await one(job.n, job.cards)
      done.push(got)
      if (VERBOSE || !got.right)
        console.log(
          `${got.right ? 'ok   ' : 'WRONG'} ${got.cards ? 'cards' : 'full '} ${got.number} [${got.used.join(', ')}] ${got.text.replace(/\s+/g, ' ').slice(0, 170)}`
        )
    }
  })
)
const median = (all: number[]) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0
for (const cards of [true, false]) {
  const its = done.filter(one => one.cards === cards)
  const plain = its.filter(one => !QUESTIONS[one.number]?.needs.length)
  const using = its.filter(one => QUESTIONS[one.number]?.needs.length)
  console.log(
    `${cards ? 'cards' : 'full '}: ${its.filter(one => one.right).length}/${its.length} right; ` +
      `with a service ${median(using.map(o => o.seconds)).toFixed(1)} s, ${median(using.map(o => o.turns))} turns, ${median(using.map(o => o.input))} input tokens; ` +
      `without ${median(plain.map(o => o.seconds)).toFixed(1)} s, ${median(plain.map(o => o.input))} input tokens (medians)`
  )
}
await proxy.dispose()
process.exit(0)
