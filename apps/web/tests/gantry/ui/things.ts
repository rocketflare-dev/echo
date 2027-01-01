/** Things of Gantry as `/api/gantry/links` answers them, and the cards Gantry posts about them. */
import type { MessageCard } from '@rocketflare/shared/cards/index'
import type {
  GantryIssue,
  GantryRepository,
  GantryStatus,
  GantryStop,
  GantryTask,
} from '@rocketflare/shared/gantry/index'

export const ADDRESS = 'https://gantry.example.com'
export const TASK = `${ADDRESS}/tasks/3f0c5f2e-8f5e-4a55-9d3a-0c9d4f2b7a11`
export const ISSUE = `${ADDRESS}/organisations/acme/shop/issues/41`
export const REPOSITORY = `${ADDRESS}/organisations/acme/shop`
export const NEW_TASK = `${ADDRESS}/tasks/77777777-8f5e-4a55-9d3a-0c9d4f2b7a11`

export const status = (patch: Partial<GantryStatus> = {}): GantryStatus => ({
  state: 'connected',
  address: ADDRESS,
  ...patch,
})
export const COST = { easy: 0.6, hard: 2.1, difficulty: null, asksBefore: 10 }

export const EMAIL = {
  id: 'email',
  text: 'Which email address should the **invoice** go to?',
  options: ['Billing', 'Delivery'],
  recommended: 'Billing',
  reason: null,
}
export const KEEP = {
  id: 'keep',
  text: 'How long are runs kept?',
  options: [],
  recommended: null,
  reason: null,
}
export const stop = (patch: Partial<GantryStop> = {}): GantryStop => ({
  id: 'stop-1',
  title: 'A question before I go on',
  detail: 'Orders have two addresses.',
  questions: [EMAIL],
  decisions: ['answer', 'end'],
  whyNot: null,
  inGantry: false,
  moreMoney: null,
  ...patch,
})
export const approval = (patch: Partial<GantryStop> = {}) =>
  stop({
    title: 'Is this what it should build?',
    detail: 'A page that lists invoices.',
    questions: [],
    decisions: ['approve', 'changes', 'end'],
    ...patch,
  })
export const task = (patch: Partial<GantryTask> = {}): GantryTask => ({
  kind: 'task',
  url: TASK,
  title: 'Fix issue 41',
  repository: 'acme/shop',
  state: 'waiting',
  stateText: 'Waiting for an answer',
  step: 'Agent build',
  costUsd: 1.84,
  problem: null,
  pullRequestUrl: null,
  stop: stop(),
  canNote: true,
  canEnd: true,
  canStartAgain: false,
  cost: null,
  ...patch,
})
export const working = (patch: Partial<GantryTask> = {}) =>
  task({ state: 'working', stateText: 'Working', stop: null, ...patch })
export const failed = (patch: Partial<GantryTask> = {}) =>
  task({
    state: 'ended',
    stateText: 'Failed',
    stop: null,
    problem: 'GitHub did not let it in',
    ...{ canNote: false, canEnd: false, canStartAgain: true, cost: COST },
    ...patch,
  })
export const issue = (patch: Partial<GantryIssue> = {}): GantryIssue => ({
  kind: 'issue',
  url: ISSUE,
  title: 'The total is wrong',
  repository: 'acme/shop',
  number: 41,
  open: true,
  category: 'bug',
  difficulty: 'easy',
  security: false,
  triaging: false,
  reason: 'The sum leaves out the delivery.',
  taskUrl: null,
  work: 'fix',
  canTriage: true,
  cost: { ...COST, difficulty: 'easy' },
  ...patch,
})
export const repository = (patch: Partial<GantryRepository> = {}): GantryRepository => ({
  kind: 'repository',
  url: REPOSITORY,
  title: 'Acme Shop',
  repository: 'acme/shop',
  version: '1.26.0',
  newestVersion: '1.28.1',
  behind: 3,
  problem: null,
  taskUrl: null,
  upgradeTo: '1.28.1',
  cost: COST,
  ...patch,
})

/** As Gantry posts a question: its words escaped and laid out as Echo's own text is. */
export const asks = (patch: Partial<MessageCard> = {}): MessageCard => ({
  title: 'Fix for issue 41 has a question',
  url: TASK,
  text: 'Which email address should the invoice go to?\n- Billing (recommended)\n- Delivery',
  status: { label: 'Waiting', tone: 'warning' },
  source: { name: 'acme/shop' },
  fields: [],
  actions: [],
  waiting: true,
  ...patch,
})
