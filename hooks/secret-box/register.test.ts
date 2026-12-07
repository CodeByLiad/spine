import { expect, test } from 'claude-code/testing'

import { parseDisplay } from '../display/model'

// The test kit has no fs and no process, so these run in the fail-closed state: a .env is assumed present,
// nothing is known to be ignored, and only shape-based redaction is available. The .env value path is in secrets.test.ts.

const KEY = 'sk-ant-api03-' + 'A1b2C3d4'.repeat(4)

const call = ($: unknown, input: object) =>
  ($ as { tool: { call: (i: never) => Promise<{ deny?: string; result?: unknown }> } }).tool.call({ tool_use_id: 'u', ...input } as never)

test('a tool result carrying a secret reaches the model redacted', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: `token ${KEY} end` } }) as never)
  const r = await call($, { tool: 'Bash', command: 'echo hi' })
  expect(JSON.stringify(r)).not.toContain('A1b2C3d4')
  expect(JSON.stringify(r)).toContain('[secret:redacted]')
})

test('a clean tool result is unchanged', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: 'all fine' } }) as never)
  const r = await call($, { tool: 'Bash', command: 'echo hi' })
  expect(r.result).toEqual({ stdout: 'all fine' })
})

test('reading or writing a .env file is refused before it runs', async ($, on) => {
  let ran = false
  on('tool.call', () => {
    ran = true
    return { result: 'x' } as never
  })
  for (const tool of ['Read', 'Write', 'Edit']) {
    const r = await call($, { tool, file_path: 'app/.env' })
    expect(r.deny).toMatch(/SECRET BOX/)
  }
  expect(ran).toBe(false)
  const ok = await call($, { tool: 'Read', file_path: '.env.example' })
  expect(ok.deny).toBeUndefined()
})

test('git add of .env is refused, and a broad add fails closed when nothing is known to be ignored', async ($, on) => {
  on('tool.call', () => ({ result: 'x' }) as never)
  for (const command of ['git add .env', 'git add .', 'git commit -am x']) {
    const r = await call($, { tool: 'Bash', command })
    expect(r.deny).toMatch(/SECRET BOX/)
  }
  expect((await call($, { tool: 'Bash', command: 'git add src/a.ts' })).deny).toBeUndefined()
})

test('a prompt with a pasted secret is redacted before the model reads it', async ($, on) => {
  let seen = ''
  on('prompt.submit', (_$, e) => {
    seen = e.text
    return { text: e.text } as never
  })
  await ($ as { prompt: { submit: (i: never) => Promise<unknown> } }).prompt.submit({ text: `use ${KEY} please` } as never)
  expect(seen).not.toContain('A1b2C3d4')
  expect(seen).toContain('use [secret:redacted] please')
})

test('request_secret answers with a placeholder and asks nothing of the model', async ($, on) => {
  const r = await call($, { tool: 'mcp__spine__request_secret', name: 'STRIPE_KEY', reason: 'charge' })
  expect(String(r.result)).toContain('[secret:STRIPE_KEY]')
})

// The kit's `$` has no state or fs, so the switch cannot be set from here. What this pins down: the three-off file
// really parses to all sections off, and the guards behave identically with no display state at all. The same
// .spine/display.md is exercised end to end with `claude -p` (see the report).
test('with every display section off the secret guards still redact, block and drop', async ($, on) => {
  expect(parseDisplay(['progress: off', 'economy: off', 'monitor: off'].join('\n'))).toEqual({ progress: false, economy: false, monitor: false })
  let seen = ''
  on('prompt.submit', (_$, e) => {
    seen = e.text
    return { text: e.text } as never
  })
  on('tool.call', () => ({ result: { stdout: `token ${KEY}` } }) as never)
  const out = await call($, { tool: 'Bash', command: 'echo hi' })
  expect(JSON.stringify(out)).not.toContain('A1b2C3d4')
  expect((await call($, { tool: 'Read', file_path: '.env' })).deny).toMatch(/SECRET BOX/)
  expect((await call($, { tool: 'Bash', command: 'git add .env' })).deny).toMatch(/SECRET BOX/)
  await ($ as { prompt: { submit: (i: never) => Promise<unknown> } }).prompt.submit({ text: `use ${KEY}` } as never)
  expect(seen).toBe('use [secret:redacted]')
})
