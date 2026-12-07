import { expect, test } from 'claude-code/testing'

import { REQUEST_SECRET_DESCRIPTION, answerRequest, envInList, guardCommand, isEnvPath, parseEnv, redactDeep, redactText } from './secrets'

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

test('redactDeep fails closed past a depth cap: the deep subtree is withheld, even text no pattern would catch', async () => {
  let deep: unknown = 'plain words nothing would redact'
  for (let i = 0; i < 60; i++) deep = { n: deep }
  const out = JSON.stringify(redactDeep(deep, new Map()))
  expect(out).not.toContain('plain words')
  expect(out).toContain('withheld')
  expect(JSON.stringify(redactDeep({ a: { b: 'shallow stays' } }, new Map()))).toContain('shallow stays')
})

test('isEnvPath matches .env files and not the committed templates', async () => {
  for (const p of ['.env', './.env', 'app/.env', '.env.local', '.env.production', 'prod.env']) expect(isEnvPath(p)).toBe(true)
  for (const p of ['.env.example', '.env.sample', '.env.template', 'src/environment.ts', 'envelope.md', '.envrc.md']) expect(isEnvPath(p)).toBe(false)
})

test('isEnvPath reads Windows paths: a backslash separates folders, so .env.local and .env.production are found', async () => {
  for (const p of ['C:\\x\\.env', 'C:\\proj\\.env.local', 'app\\.env.production', '.\\.env', 'C:\\proj\\config\\.env.json']) expect(isEnvPath(p)).toBe(true)
  for (const p of ['C:\\proj\\.env.example', 'app\\.env.sample', 'C:\\proj\\src\\environment.ts', 'C:\\.env\\readme.md']) expect(isEnvPath(p)).toBe(false)
})

const deny = (c: string) => guardCommand(c)
const needsList = (c: string) => guardCommand(c)

test('guardCommand blocks git add of an env file in any spelling', async () => {
  for (const c of ['git add .env', 'git add -f .env', 'git add src/a.ts .env.local', 'git -C repo add .env', 'git --no-pager add ./.env', 'cd x && git add .env', 'git add ".env"'])
    expect(deny(c)).toMatchObject({ deny: expect.stringMatching(/SECRET BOX/) })
})

test('guardCommand blocks git add of an env file given with Windows separators or a Windows git path', async () => {
  for (const c of ['git add app\\.env.local', 'git add C:\\proj\\.env.production', '"C:\\Program Files\\Git\\cmd\\git.exe" add .env', 'C:\\Git\\bin\\git.exe add .env.local'])
    expect(deny(c)).toMatchObject({ deny: expect.stringMatching(/SECRET BOX/) })
})

test('guardCommand asks for the file list before a broad add or commit -a, and only then', async () => {
  for (const c of ['git add .', 'git add -A', 'git add --all', 'git add -u', 'git commit -a -m x', 'git commit -am x', 'git add *']) expect(needsList(c)).toEqual({ list: true })
  for (const c of ['git add src/a.ts', 'git status', 'git commit -m "fix"', 'git diff', 'git log --oneline']) expect(guardCommand(c)).toBeNull()
})

test('guardCommand allows normal git work and the .env.example template', async () => {
  for (const c of ['git add src/a.ts', 'git add .env.example', 'git status', 'git commit -m "mention .env in docs"', 'echo .env', 'ls -la']) expect(guardCommand(c)).toBeNull()
})

test('guardCommand refuses git add/commit hidden behind command substitution or eval', async () => {
  for (const c of ['git add $(echo .env)', 'git add `echo .env`', 'eval "git add .env"', 'sh -c "git add .env"'])
    expect(deny(c)).toMatchObject({ deny: expect.stringMatching(/SECRET BOX/) })
})

test('envInList finds an env file anywhere in what git would stage, nested folders too', async () => {
  const z = String.fromCharCode(0)
  expect(envInList(['src/a.ts', 'apps/web/.env.local', 'README.md'].join(z) + z)).toBe('apps/web/.env.local')
  expect(envInList(['.env'].join(z) + z)).toBe('.env')
  expect(envInList(['src/a.ts', '.env.example', 'docs/environment.md'].join(z) + z)).toBeNull()
  expect(envInList('')).toBeNull()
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

test('redactText stays linear when a keyword repeats back to back, the shape of minified code and base64', async () => {
  for (const [name, input] of [
    ['KEY x 20000', 'KEY'.repeat(20000)],
    ['KEYabcde x 8000', 'KEYabcde'.repeat(8000)],
    ['token x 10000', 'token'.repeat(10000)],
    ['secret_ x 10000', 'secret_'.repeat(10000)],
  ] as const) {
    const t0 = Date.now()
    redactText(input, new Map())
    expect([name, Date.now() - t0 < 400]).toEqual([name, true])
  }
})

test('redactText still finds long variable names that carry a keyword', async () => {
  expect(redactText('STRIPE_LIVE_SECRET_KEY_PRODUCTION=abcdefgh12345', new Map())).toBe('STRIPE_LIVE_SECRET_KEY_PRODUCTION=[secret:redacted]')
  expect(redactText('my_api_key_for_the_billing_service: "abcdefgh12345"', new Map())).toBe('my_api_key_for_the_billing_service: "[secret:redacted]"')
})

test('redactDeep handles a result of 20000 short strings with 100 known values in under two seconds', async () => {
  const known = parseEnv(Array.from({ length: 100 }, (_, i) => `SECRET_${i}=value-number-${i}-xxxxxxxxxx`).join(String.fromCharCode(10)))
  const strings = Array.from({ length: 20000 }, (_, i) => `short result line ${i} with nothing secret`)
  strings[5] = 'has value-number-42-xxxxxxxxxx inside'
  const t0 = Date.now()
  const out = redactDeep({ stdout: strings }, known) as { stdout: string[] }
  expect(Date.now() - t0 < 2000).toBe(true)
  expect(out.stdout[5]).toBe('has [secret:SECRET_42] inside')
  expect(out.stdout[6]).toBe(strings[6])
})
