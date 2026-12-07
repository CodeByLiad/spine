import { expect, test } from 'claude-code/testing'

// Unlike register.test.ts (no fs, no process: the fail-closed state), these give the module a real-looking folder and
// git through hooks beneath it, so the code that reads .env, lists what git would stage and checks the index runs.

const SECRET = 'SUPERSECRETVALUE99'
const Z = String.fromCharCode(0)

type Beneath = Parameters<Parameters<typeof test>[1]>[1]

const folder = (on: Beneath, files: { name: string; text: string }[]) => {
  ;(on as (e: string, h: unknown) => void)('fs.list', () => ({ value: files.map(f => ({ name: f.name, kind: 'file', size: f.text.length, mtimeMs: 1 })) }))
  ;(on as (e: string, h: unknown) => void)('fs.read', (_$: never, e: { path: string }) => ({ value: files.find(f => e.path.endsWith(String.fromCharCode(92) + f.name) || e.path.endsWith('/' + f.name))?.text ?? '' }))
}

type Run = { argv: readonly string[]; init?: unknown }
const git = (on: Beneath, answer: (argv: readonly string[]) => { exitCode: number; stdout: string; isStdoutTruncated?: boolean }) => {
  const calls: Run[] = []
  ;(on as (e: string, h: unknown) => void)('process.run', (_$: never, e: Run) => {
    calls.push(e)
    return { value: { stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...answer(e.argv) } }
  })
  return calls
}

const call = ($: unknown, input: object) =>
  ($ as { tool: { call: (i: never) => Promise<{ deny?: string; result?: unknown }> } }).tool.call({ tool_use_id: 'u', ...input } as never)

test('a value in the folder .env is hidden from tool output by name', async ($, on) => {
  folder(on, [{ name: '.env', text: `MY_TOKEN=${SECRET}\n` }])
  on('tool.call', () => ({ result: { stdout: `value is ${SECRET} ok` } }) as never)
  const r = await call($, { tool: 'Bash', command: 'cat .env' })
  expect(JSON.stringify(r)).not.toContain(SECRET)
  expect(JSON.stringify(r)).toContain('[secret:MY_TOKEN]')
})

test('a value in .env.local is hidden too, and a value in .env.example is not treated as a secret', async ($, on) => {
  folder(on, [
    { name: '.env.local', text: 'LOCAL_PASSWORD=localvalue-12345\n' },
    { name: '.env.example', text: 'EXAMPLE_VALUE=examplevalue-67890\n' },
  ])
  on('tool.call', () => ({ result: { stdout: 'a localvalue-12345 b examplevalue-67890' } }) as never)
  const r = JSON.stringify(await call($, { tool: 'Bash', command: 'echo hi' }))
  expect(r).not.toContain('localvalue-12345')
  expect(r).toContain('examplevalue-67890')
})

test('a broad add is allowed when git would stage no env file, nested folders included', async ($, on) => {
  folder(on, [{ name: '.env', text: `MY_TOKEN=${SECRET}\n` }])
  git(on, () => ({ exitCode: 0, stdout: ['src/a.ts', 'README.md'].join(Z) + Z }))
  on('tool.call', () => ({ result: 'staged' }) as never)
  expect((await call($, { tool: 'Bash', command: 'git add .' })).deny).toBeUndefined()
})

test('a broad add is refused when git would stage a nested env file the folder listing never shows', async ($, on) => {
  folder(on, [])
  git(on, () => ({ exitCode: 0, stdout: ['src/a.ts', 'apps/web/.env.local'].join(Z) + Z }))
  on('tool.call', () => ({ result: 'staged' }) as never)
  const r = await call($, { tool: 'Bash', command: 'git add -A' })
  expect(r.deny).toMatch(/SECRET BOX/)
  expect(r.deny).toContain('apps/web/.env.local')
})

test('a broad add fails closed when git cannot list, or the list is cut short', async ($, on) => {
  folder(on, [])
  let mode: 'error' | 'cut' = 'error'
  git(on, () => (mode === 'error' ? { exitCode: 128, stdout: '' } : { exitCode: 0, stdout: 'src/a.ts' + Z, isStdoutTruncated: true }))
  on('tool.call', () => ({ result: 'staged' }) as never)
  expect((await call($, { tool: 'Bash', command: 'git add .' })).deny).toMatch(/SECRET BOX/)
  mode = 'cut'
  expect((await call($, { tool: 'Bash', command: 'git commit -am x' })).deny).toMatch(/SECRET BOX/)
})

test('a commit with a nested env file staged is refused, a clean index is not', async ($, on) => {
  folder(on, [])
  let staged = 'apps/web/.env.production'
  git(on, argv => (argv.includes('--cached') ? { exitCode: 0, stdout: staged + '\n' } : { exitCode: 0, stdout: '' }))
  on('tool.call', () => ({ result: 'done' }) as never)
  expect((await call($, { tool: 'Bash', command: 'git commit -m x' })).deny).toMatch(/SECRET BOX/)
  staged = 'src/a.ts'
  expect((await call($, { tool: 'Bash', command: 'git commit -m x' })).deny).toBeUndefined()
})

test('a normal git command spawns no process of ours', async ($, on) => {
  folder(on, [{ name: '.env', text: `MY_TOKEN=${SECRET}\n` }])
  const calls = git(on, () => ({ exitCode: 0, stdout: '' }))
  on('tool.call', () => ({ result: 'ok' }) as never)
  for (const command of ['git status', 'git diff', 'git log --oneline', 'git add src/a.ts', 'echo hi']) expect((await call($, { tool: 'Bash', command })).deny).toBeUndefined()
  expect(calls.length).toBe(0)
})

test('Windows paths: Read of a backslash .env.local is refused, the template is not', async ($, on) => {
  folder(on, [])
  on('tool.call', () => ({ result: 'x' }) as never)
  expect((await call($, { tool: 'Read', file_path: 'C:\\proj\\.env.local' })).deny).toMatch(/SECRET BOX/)
  expect((await call($, { tool: 'Read', file_path: 'C:\\proj\\.env.example' })).deny).toBeUndefined()
})
