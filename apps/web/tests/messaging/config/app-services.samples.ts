/**
 * Webhooks as the services send them, trimmed to what is read and a little more.
 *
 * GitHub: from github.com/octokit/webhooks, `payload-examples/api.github.com/` (`pull_request/opened`,
 * `issues/opened`, `release/published`, `workflow_run/completed`,
 * `deployment_status/created.with-workflow-run`, `ping/payload`). The release's name and body,
 * and the run's name, are filled in here where the example's are empty.
 *
 * Linear: it publishes no example payloads. Written from the types of `IssueWebhookPayload`,
 * `ProjectUpdateWebhookPayload` and `EntityWebhookPayload` in github.com/linear/linear,
 * `packages/sdk/src/schema.graphql`. The values are made up.
 */
const repository = {
  id: 186853002,
  full_name: 'Codertocat/Hello-World',
  html_url: 'https://github.com/Codertocat/Hello-World',
}

export const pullRequest = {
  action: 'opened',
  number: 2,
  pull_request: {
    id: 279147437,
    number: 2,
    html_url: 'https://github.com/Codertocat/Hello-World/pull/2',
    state: 'open',
    draft: false,
    merged: false,
    title: 'Update the README with new information.',
    user: { login: 'Codertocat' },
    body: 'This is a pretty simple change that we need to pull into master.',
    updated_at: '2019-05-15T15:20:33Z',
    head: { ref: 'changes' },
    base: { ref: 'master' },
  },
  repository,
}

export const issue = {
  action: 'opened',
  issue: {
    id: 444500041,
    number: 1,
    html_url: 'https://github.com/Codertocat/Hello-World/issues/1',
    title: 'Spelling error in the README file',
    user: { login: 'Codertocat' },
    state: 'open',
    state_reason: null as string | null,
    updated_at: '2019-05-15T15:20:18Z',
    body: "It looks like you accidently spelled 'commit' with two 't's.",
  },
  repository,
}

export const release = {
  action: 'published',
  release: {
    id: 17372790,
    html_url: 'https://github.com/Codertocat/Hello-World/releases/tag/0.0.1',
    tag_name: '0.0.1',
    name: 'First release',
    draft: false,
    prerelease: false,
    author: { login: 'Codertocat' },
    published_at: '2019-05-15T15:20:53Z',
    body: 'Notes',
  },
  repository,
}

export const workflowRun = {
  action: 'completed',
  workflow: { name: 'test' },
  workflow_run: {
    id: 289782451,
    workflow_id: 2904910,
    head_repository: { id: 186853002 },
    name: 'CI',
    run_number: 163,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'failure',
    head_branch: 'master',
    html_url: 'https://github.com/octo-org/octo-repo/actions/runs/289782451',
    head_commit: { message: 'ci: update setup-node\n\nMore about it' },
    actor: { login: 'Codertocat' },
    updated_at: '2020-10-05T16:33:49Z',
  },
  repository,
}

export const deploymentStatus = {
  action: 'created',
  deployment_status: {
    id: 209916254,
    state: 'in_progress',
    description: '',
    environment: 'github-pages',
    target_url: 'https://github.com/Codertocat/Hello-World/runs/145988746?check_suite_focus=true',
    log_url: 'https://github.com/Codertocat/Hello-World/runs/145988746?check_suite_focus=true',
    environment_url: '',
    created_at: '2022-01-03T01:28:40Z',
    updated_at: '2022-01-03T01:28:40Z',
  },
  deployment: {
    id: 145988746,
    sha: 'f95f852bd8fca8fcc58a9a2d6c842781e32a215e',
    ref: 'master',
    task: 'deploy',
    environment: 'github-pages',
    creator: { login: 'Codertocat' },
    created_at: '2022-01-03T01:28:30Z',
  },
  workflow_run: { id: 289782451, event: 'dynamic', triggering_actor: { login: 'Codertocat' } },
  repository,
}

export const ping = { zen: 'Anything added dilutes everything else.', hook_id: 109948940 }

export const linearIssue = {
  action: 'create',
  type: 'Issue',
  createdAt: '2026-03-01T10:00:00.000Z',
  organizationId: '6a1c4a0e-6d0f-4f55-9a6f-0b3a4f0d1e11',
  webhookTimestamp: 1772359200000,
  data: {
    id: '2174add1-f7c8-44e3-bbf3-2d60b5ea8bc9',
    identifier: 'ENG-12',
    number: 12,
    title: 'Sign-in loops on Safari',
    description: 'Seen twice.\n\n**Steps**: open, sign in.',
    priority: 2,
    priorityLabel: 'High',
    url: 'https://linear.app/acme/issue/ENG-12/sign-in-loops-on-safari',
    updatedAt: '2026-03-01T10:00:00.000Z',
    state: { id: 's1', name: 'Todo', type: 'unstarted', color: '#e2e2e2' },
    assignee: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
    team: { id: 't1', key: 'ENG', name: 'Engineering' },
  },
}

export const linearProjectUpdate = {
  action: 'create',
  type: 'ProjectUpdate',
  createdAt: '2026-03-02T09:00:00.000Z',
  data: {
    id: '9d3f0b52-2a4e-4a8f-8f0e-6a5a3f1c7b20',
    body: 'Beta is out to ten teams.',
    health: 'atRisk',
    url: 'https://linear.app/acme/project/mobile-1a2b/updates#projectUpdate-9d3f0b52',
    updatedAt: '2026-03-02T09:00:00.000Z',
    project: { id: 'p1', name: 'Mobile', url: 'https://linear.app/acme/project/mobile-1a2b' },
    user: { id: 'u1', name: 'Ada' },
  },
}
