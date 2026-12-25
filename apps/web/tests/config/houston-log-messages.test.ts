/**
 * The log messages houston may be sent (`src/observability/log-messages.ts`) are the ones written
 * out in the source: each `logger.<level>(…)` whose message is a plain string. One made at run time
 * is left out, whatever it is made of. After adding or changing a log line, write the list again:
 *
 *   pnpm test config tests/config/houston-log-messages.test.ts -u
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { scanTimeout } from '@rocketflare/kit-testkit/setup/latency'
import ts from 'typescript6'
import { expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '../../../..')
const LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
/** What runs in no Worker of Echo's. */
const ELSEWHERE = /^kit-(?:cli|ui|tools|testkit|evals|examples)$/

const files = [
  'apps/web/src',
  ...readdirSync(path.join(ROOT, 'packages'))
    .filter(name => !ELSEWHERE.test(name))
    .map(name => `packages/${name}/src`),
].flatMap(dir => {
  try {
    return readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.ts') && !/(?:^|\/)(?:tests|testing|ui)\//.test(file))
      .map(file => path.join(ROOT, dir, file))
  } catch {
    return []
  }
})

/** The plain strings an expression can be: itself, or either side of a choice. */
function literals(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text]
  if (ts.isParenthesizedExpression(node)) return literals(node.expression)
  if (ts.isConditionalExpression(node)) {
    return [...literals(node.whenTrue), ...literals(node.whenFalse)]
  }
  return []
}

function messagesIn(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  if (!/log(?:ger)?\??\.|loggerFor\(/.test(source)) return []
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      LEVELS.has(node.expression.name.text) &&
      /(?:^|\.)(?:log|logger|loggerFor\([\s\S]*\))$/i.test(node.expression.expression.getText())
    ) {
      found.push(...node.arguments.slice(0, 2).flatMap(literals))
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true))
  return found
}

const quoted = (text: string) => (text.includes("'") ? JSON.stringify(text) : `'${text}'`)

it(
  'lists every log message written out in the source, and nothing else',
  async () => {
    const messages = [...new Set(files.flatMap(messagesIn))].sort()
    expect(messages.length).toBeGreaterThan(100)
    await expect(
      [
        '/**',
        ' * The log messages written out in the source, which houston may be sent (`./houston-filter.ts`).',
        ' * Written by `tests/config/houston-log-messages.test.ts`, which says how to write it again.',
        ' */',
        'export const LOG_MESSAGES = [',
        ...messages.map(message => `  ${quoted(message)},`),
        '] as const',
        '',
      ].join('\n')
    ).toMatchFileSnapshot('../../src/observability/log-messages.ts')
  },
  scanTimeout(files.length, process.env)
)
