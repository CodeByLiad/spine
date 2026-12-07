import { expect, test } from 'claude-code/testing'

import { REQUEST_SECRET_DESCRIPTION, answerRequest, guardCommand, isEnvPath, parseEnv, redactDeep, redactText } from './secrets'

const ENV = ['# comment', 'API_KEY=abcd1234efgh5678', 'export DB_PASS="p@ss w0rd!!"', "TOKEN='tok_live_998877'", 'EMPTY=', 'SHORT=abc', 'FLAG=true', 'bad line'].join('\n')

test('parseEnv reads NAME=value, export, quotes, and skips comments, empties and short values', async () => {
  const s = parseEnv(ENV)
  expect(s.get('abcd1234efgh5678')).toBe('API_KEY')
  expect(s.get('p@ss w0rd!!')).toBe('DB_PASS')
  expect(s.get('tok_live_998877')).toBe('TOKEN')
  expect(s.size).toBe(3)
})

test('parseEnv survives CRLF and a hostile huge input', async () => {
  expect(parseEnv('A_KEY=longsecret1\r\nB_KEY=longsecret2\r\n').size).toBe(2)
  expect(parseEnv('X=' + 'a'.repeat(5_000_000)).size).toBeLessThanOrEqual(1)
})

test('redactText swaps a known .env value for a named placeholder, longest first', async () => {
  const s = parseEnv('A_KEY=secretvalue\nB_KEY=secretvalue-extended')
  expect(redactText('x secretvalue-extended y', s)).toBe('x [secret:B_KEY] y')
  expect(redactText('x secretvalue y', s)).toBe('x [secret:A_KEY] y')
})

test('redactText catches well-known token shapes with no .env help', async () => {
  const none = new Map<string, string>()
  const cases = [
    'sk-ant-api03-' + 'A1b2C3d4'.repeat(4),
    'ghp_' + 'a1B2c3D4e5'.repeat(4),
    'github_pat_' + 'a1B2c3D4e5'.repeat(6),
    'AKIA' + 'ABCDEFGH12345678'.slice(0, 16),
    'xoxb-1234567890-abcdefghijkl',
    'AIza' + 'a1B2c3D4e5'.repeat(3) + 'abcde',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE KEY-----',
  ]
  for (const c of cases) {
    const out = redactText(`before ${c} after`, none)
    expect(out).not.toContain(c.slice(8, 30))
    expect(out).toContain('[secret:')
    expect(out.startsWith('before ')).toBe(true)
  }
})

test('redactText hides the value in KEY=value and Authorization: Bearer lines', async () => {
  const none = new Map<string, string>()
  expect(redactText('DATABASE_PASSWORD=hunter2hunter2', none)).toBe('DATABASE_PASSWORD=[secret:redacted]')
  expect(redactText('Authorization: Bearer abcdefghijklmnopqrstuvwx', none)).toBe('Authorization: Bearer [secret:redacted]')
  expect(redactText('  "api_key": "abcdefgh12345678"', none)).toBe('  "api_key": "[secret:redacted]"')
})

test('redactText leaves ordinary text and short or numeric values alone', async () => {
  const none = new Map<string, string>()
  const plain = 'const total = items.length; // see PASSWORD_MIN=8 and tokenize(x)'
  expect(redactText(plain, none)).toBe(plain)
})

test('redactText fails closed on an oversized string: it never returns the unscanned tail', async () => {
  const big = 'ok '.repeat(2_000_000) + 'sk-ant-api03-' + 'Z9y8'.repeat(8)
  const out = redactText(big, new Map())
  expect(out).not.toContain('Z9y8Z9y8')
})

test('redactDeep walks strings in nested arrays and objects without changing shape', async () => {
  const s = parseEnv('API_KEY=abcd1234efgh5678')
  const value = { a: ['x abcd1234efgh5678', 3, null], b: { c: 'ok', d: true }, e: 7 }
  expect(redactDeep(value, s)).toEqual({ a: ['x [secret:API_KEY]', 3, null], b: { c: 'ok', d: true }, e: 7 })
})

test('redactDeep fails closed past a depth cap instead of passing the subtree through', async () => {
  let deep: unknown = 'abcd1234efgh5678'
  for (let i = 0; i < 60; i++) deep = { n: deep }
  expect(JSON.stringify(redactDeep(deep, parseEnv('API_KEY=abcd1234efgh5678')))).not.toContain('abcd1234efgh5678')
})

test('isEnvPath matches .env files and not the committed templates', async () => {
  for (const p of ['.env', './.env', 'app/.env', '.env.local', '.env.production', 'C:\\x\\.env', 'prod.env']) expect(isEnvPath(p)).toBe(true)
  for (const p of ['.env.example', '.env.sample', '.env.template', 'src/environment.ts', 'envelope.md', '.envrc.md']) expect(isEnvPath(p)).toBe(false)
})

const ctx = (over: Partial<{ envExists: boolean; isIgnored: boolean }> = {}) => ({ envExists: true, isIgnored: false, ...over })

test('guardCommand blocks git add of an env file in any spelling', async () => {
  for (const c of ['git add .env', 'git add -f .env', 'git add src/a.ts .env.local', 'git -C repo add .env', 'git --no-pager add ./.env', 'cd x && git add .env', 'git add ".env"'])
    expect(guardCommand(c, ctx())).toMatch(/SECRET BOX/)
})

test('guardCommand blocks broad adds while a non-ignored .env exists, allows them once ignored or absent', async () => {
  for (const c of ['git add .', 'git add -A', 'git add --all', 'git add -u', 'git commit -a -m x', 'git commit -am x']) {
    expect(guardCommand(c, ctx())).toMatch(/SECRET BOX/)
    expect(guardCommand(c, ctx({ isIgnored: true }))).toBeNull()
    expect(guardCommand(c, ctx({ envExists: false }))).toBeNull()
  }
})

test('guardCommand allows normal git work and the .env.example template', async () => {
  for (const c of ['git add src/a.ts', 'git add .env.example', 'git status', 'git commit -m "mention .env in docs"', 'echo .env', 'ls -la'])
    expect(guardCommand(c, ctx())).toBeNull()
})

test('guardCommand refuses git add/commit hidden behind command substitution or eval', async () => {
  for (const c of ['git add $(echo .env)', 'git add `echo .env`', 'eval "git add .env"', 'sh -c "git add .env"'])
    expect(guardCommand(c, ctx())).toMatch(/SECRET BOX/)
})

test('answerRequest hands back a placeholder and tells the user to fill .env, never asks for the value', async () => {
  const r = answerRequest({ name: 'STRIPE_KEY', reason: 'charge cards' })
  expect(r.isError).toBe(false)
  expect(r.text).toContain('[secret:STRIPE_KEY]')
  expect(r.text).toContain('STRIPE_KEY=')
  expect(r.text).toMatch(/\.env/)
  expect(r.text).toMatch(/do not ask/i)
})

test('answerRequest refuses a bad variable name and ignores a missing reason', async () => {
  for (const name of ['', 'bad name', 'lower-case', '1ABC', 'A'.repeat(80), 'X;rm', 42, undefined])
    expect(answerRequest({ name, reason: 'r' }).isError).toBe(true)
  expect(answerRequest({ name: 'DB_URL' }).isError).toBe(false)
})

test('the tool description carries the usage rules the removed skill held', async () => {
  const d = REQUEST_SECRET_DESCRIPTION
  expect(d).toMatch(/name/i)
  expect(d).toMatch(/\.env/)
  expect(d).toContain('[secret:')
  expect(d).toMatch(/never ask the user to paste/i)
  expect(d).toMatch(/git add/)
  expect(d.length).toBeLessThan(2000)
})
