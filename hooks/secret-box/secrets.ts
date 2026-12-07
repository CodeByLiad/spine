// Pure core of the secret box: .env parsing, redaction, and the git guard. No engine calls, so it is unit-tested directly.
// Every limit below fails closed: oversized or too-deep input is cut or replaced, never passed through unscanned.

export type Secrets = Map<string, string>

const MAX_ENV_TEXT = 1 << 20
const MAX_ENV_LINES = 5000
const MAX_VALUE = 4096
const MIN_VALUE = 6
const MAX_STRING = 1 << 20
const MAX_DEPTH = 32
const NOT_SECRET = /^(true|false|null|undefined|none)$/i
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/

// value -> NAME for every sizeable value in a .env file.
export function parseEnv(text: string): Secrets {
  const secrets: Secrets = new Map()
  for (const raw of text.slice(0, MAX_ENV_TEXT).split('\n', MAX_ENV_LINES)) {
    const m = ENV_LINE.exec(raw.endsWith('\r') ? raw.slice(0, -1) : raw)
    if (!m) continue
    let value = m[2].trim()
    const quote = value[0]
    if ((quote === '"' || quote === "'") && value.lastIndexOf(quote) > 0) value = value.slice(1, value.lastIndexOf(quote))
    if (value.length < MIN_VALUE || value.length > MAX_VALUE || NOT_SECRET.test(value)) continue
    if (!secrets.has(value)) secrets.set(value, m[1])
  }
  return secrets
}

const PLACEHOLDER = '[secret:redacted]'
const SHAPES: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
  /\bsk-[A-Za-z0-9]{32,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
]
const TRIGGER = /BEGIN|sk-|github_pat_|gh[pousr]_|AKIA|ASIA|xox|AIza|eyJ|bearer|key|token|secret|passw|pwd/i
const BEARER = /\b(Bearer\s+)(?!\[secret:)[A-Za-z0-9._~+/=-]{20,}/g
// No left context, and the name after the keyword is capped at 40 characters: an unbounded run would make a repeated keyword (minified code, base64) quadratic.
const NAMED_VALUE = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD)([A-Za-z0-9_]{0,40})(["']?\s*[=:]\s*["']?)(?!\[secret:)([^\s"'`,;]{8,})/gi

// Sorted once per secrets map, not once per string: a result can hold 100k strings.
const sorted = new WeakMap<Secrets, [string, string][]>()
function longestFirst(secrets: Secrets): [string, string][] {
  let list = sorted.get(secrets)
  if (list === undefined) {
    list = [...secrets].sort((a, b) => b[0].length - a[0].length)
    sorted.set(secrets, list)
  }
  return list
}

export function redactText(text: string, secrets: Secrets): string {
  let out = text.length > MAX_STRING ? text.slice(0, MAX_STRING) + '\n[secret box: output cut here]' : text
  // Longest first, so a value that contains a shorter value is hidden whole.
  for (const [value, name] of longestFirst(secrets)) {
    if (out.includes(value)) out = out.split(value).join(`[secret:${name}]`)
  }
  // Every pattern below needs one of these fragments, so a string with none of them skips them all (most strings).
  if (!TRIGGER.test(out)) return out
  for (const shape of SHAPES) out = out.replace(shape, PLACEHOLDER)
  out = out.replace(BEARER, `$1${PLACEHOLDER}`)
  // A match that starts right after `[` is one of our own `[secret:NAME]` placeholders: leave it.
  return out.replace(NAMED_VALUE, (m, k: string, rest: string, sep: string, _v: string, at: number, whole: string) =>
    whole[at - 1] === '[' ? m : `${k}${rest}${sep}${PLACEHOLDER}`,
  )
}

// Strings anywhere in a value are redacted; the shape stays. A subtree past the depth cap is replaced whole.
export function redactDeep(value: unknown, secrets: Secrets, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value, secrets)
  if (value === null || typeof value !== 'object') return value
  if (depth >= MAX_DEPTH) return '[secret box: nested too deep, withheld]'
  if (Array.isArray(value)) return value.map(v => redactDeep(v, secrets, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, secrets, depth + 1)
  return out
}

const TEMPLATE = /(example|sample|template|dist|defaults?)$/i

export function isEnvPath(path: string): boolean {
  const base = (path.split(/[\\/]/).pop() ?? '').toLowerCase()
  if (TEMPLATE.test(base)) return false
  return base === '.env' || base.startsWith('.env.') || base.endsWith('.env')
}

const SEGMENT = /[;&|\n]+/
const GIT_OPTS_WITH_ARG = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'])
const SHELLS = new Set(['eval', 'sh', 'bash', 'zsh', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe'])
const BROAD_ADD = /^(\.|\*|-[A-Za-z]*[Au][A-Za-z]*|--all|--update)$/
const COMMIT_ALL = /^(--all|-[A-Za-z]*a[A-Za-z]*)$/

function tokens(segment: string): string[] {
  return [...segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3] ?? '')
}

const deny = (why: string) => ({
  deny: `SECRET BOX BLOCKED this command: ${why} Keep .env out of git: add it to .gitignore and stage files by name. (Fail closed: when unsure, it blocks.)`,
})

export type GitCheck = { deny: string } | { list: true } | null

// What a Bash command may do to .env files. `{ deny }` is a refusal from the text alone; `{ list: true }` means the
// command stages "everything" (add ., -A, -u, *, commit -a), so the caller must list what git would stage and pass it
// to envInList. null means nothing here concerns .env.
export function guardCommand(command: string): GitCheck {
  let needsList = false
  for (const segment of command.split(SEGMENT)) {
    const t = tokens(segment)
    const first = (t[0] ?? '').split(/[\\/]/).pop() ?? ''
    const gitAt = t.findIndex(x => /^git(\.exe)?$/i.test(x.split(/[\\/]/).pop() ?? ''))
    if (SHELLS.has(first.toLowerCase()) && /\bgit\b/.test(segment) && /\b(add|commit)\b/.test(segment)) {
      return deny('git add/commit is wrapped in a shell or eval, so the files it stages cannot be checked.')
    }
    if (gitAt < 0) continue
    let i = gitAt + 1
    while (i < t.length && (t[i] ?? '').startsWith('-')) i += GIT_OPTS_WITH_ARG.has(t[i] ?? '') ? 2 : 1
    const sub = t[i]
    const args = t.slice(i + 1)
    if (sub === 'add') {
      if (/\$\(|`/.test(segment)) return deny('git add uses command substitution, so the files it stages cannot be checked.')
      if (args.some(a => !a.startsWith('-') && isEnvPath(a))) return deny('this stages a .env file.')
      if (args.some(a => BROAD_ADD.test(a))) needsList = true
    } else if (sub === 'commit' && args.some(a => COMMIT_ALL.test(a))) {
      needsList = true
    }
  }
  return needsList ? { list: true } : null
}

// `git ls-files -z --others --modified --exclude-standard` output -> the first env file git would stage, if any.
export function envInList(stdout: string): string | null {
  return stdout.slice(0, MAX_ENV_TEXT).split(String.fromCharCode(0), MAX_ENV_LINES * 20).find(p => p !== '' && isEnvPath(p)) ?? null
}

export const REQUEST_SECRET_NAME = 'request_secret'

// What the model reads about the tool: the whole usage rule lives here, so no skill is needed.
export const REQUEST_SECRET_DESCRIPTION =
  'Ask for a secret (API key, token, password) the code needs, WITHOUT seeing its value. ' +
  'Call with `name` (an UPPER_SNAKE variable name such as STRIPE_KEY) and `reason` (one line). ' +
  'The user then puts NAME=value in their .env file themselves; you get the placeholder [secret:NAME]. ' +
  'Never ask the user to paste a secret into the chat, and never write or read .env yourself (Read, Write and Edit on it are blocked). ' +
  'In code read the variable (process.env.NAME, os.environ["NAME"]); in text refer to [secret:NAME]. ' +
  'Output showing [secret:...] means a value was hidden on purpose: do not try to recover it. ' +
  'Keep .env out of git: make sure .gitignore covers it, ship a .env.example with names only, stage files by name ' +
  '(git add .env, git add ., git add -A and git commit -a are blocked while an un-ignored .env exists). ' +
  'If a block fires, fix the cause (ignore the file, unstage it); do not work around it. ' +
  'If the user pasted a real secret anyway, say so once and tell them to rotate it.'

const VAR_NAME = /^[A-Z][A-Z0-9_]{1,63}$/

export function answerRequest(input: { name?: unknown; reason?: unknown }): { isError: boolean; text: string } {
  const name = input.name
  if (typeof name !== 'string' || !VAR_NAME.test(name)) {
    return { isError: true, text: 'request_secret needs `name` as an UPPER_SNAKE_CASE variable name, for example STRIPE_KEY.' }
  }
  return {
    isError: false,
    text:
      `Secret ${name} requested. Do not ask the user to paste it. Tell them to add the line \`${name}=<value>\` to their .env file ` +
      `(and make sure .gitignore covers .env). Use the placeholder [secret:${name}] in text and read the variable from the environment in code.`,
  }
}
