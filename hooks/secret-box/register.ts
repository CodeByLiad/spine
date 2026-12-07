import type { EngineInterface } from 'claude-code'

import {
  REQUEST_SECRET_DESCRIPTION,
  REQUEST_SECRET_NAME,
  answerRequest,
  envInList,
  guardCommand,
  isEnvPath,
  parseEnv,
  redactDeep,
  redactText,
  type Secrets,
} from './secrets'

// Fallback secret box: Claude never sees a .env value. The user puts values in .env; Claude gets `[secret:NAME]`.
// Everything here fails closed: an error withholds the output, drops the prompt, or blocks the call.

type Dollar = EngineInterface

const ENV_NAME = /^\.env(\..+)?$/i
const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const REPOINTED = /\bgit\b[^;&|\n]*\s(-C|--git-dir|--work-tree)\b/
const COMMITS = /\bgit\b[^;&|\n]*\bcommit\b/

// Module-level state: bookkeeping only, never persisted.
const own = { secrets: new Map() as Secrets, signature: '' }

// Re-read the .env files only when their size or mtime moved. Only the folder Claude started in is read for values;
// .env files in subfolders are still caught by name and by the git checks, but their values are not known here.
async function load($: Dollar) {
  const entries = await $.fs.list('.').catch(() => null)
  if (entries === null) return
  const found = entries.filter(f => f.kind === 'file' && ENV_NAME.test(f.name) && isEnvPath(f.name))
  const signature = found.map(f => `${f.name}|${f.size}|${f.mtimeMs}`).join(';')
  if (signature === own.signature) return
  own.signature = signature
  const secrets: Secrets = new Map()
  for (const f of found) {
    const text = await $.fs.read(f.name).then(String, () => '')
    for (const [value, name] of parseEnv(text)) if (!secrets.has(value)) secrets.set(value, name)
  }
  own.secrets = secrets
}

const LIST_TIMEOUT_MS = 15000

// One process, and only for a command that stages everything: every file git would stage, nested ones included.
async function envWouldBeStaged($: Dollar): Promise<string | null> {
  const r = await $.process.run(['git', 'ls-files', '-z', '--others', '--modified', '--exclude-standard'], { timeoutMs: LIST_TIMEOUT_MS }).catch(() => null)
  if (r === null || r.exitCode !== 0 || r.isStdoutTruncated) return '(git could not list the files this would stage)'
  return envInList(r.stdout)
}

async function stagedEnv($: Dollar): Promise<string | null> {
  const r = await $.process.run(['git', 'diff', '--cached', '--name-only']).catch(() => null)
  if (r === null) return null
  if (r.isStdoutTruncated) return '(staged list too long to check)'
  return r.stdout.split('\n').map(l => l.trim()).find(l => l !== '' && isEnvPath(l)) ?? null
}

const blocked = (why: string) =>
  `SECRET BOX BLOCKED this call: ${why} Ask the user for the variable NAME, have them put the value in .env themselves, and refer to it as [secret:NAME] or process.env.NAME.`

async function guard($: Dollar, e: { tool: string; [k: string]: unknown }): Promise<string | null> {
  if (FILE_TOOLS.has(e.tool)) {
    const path = String(e.file_path ?? e.notebook_path ?? '')
    return isEnvPath(path) ? blocked(`${path} holds secret values.`) : null
  }
  if (e.tool !== 'Bash') return null
  const command = String(e.command ?? '')
  if (!/\bgit\b/.test(command)) return null
  const check = guardCommand(command)
  if (check !== null && 'deny' in check) return check.deny
  if (check !== null) {
    const found = await envWouldBeStaged($)
    if (found !== null) return blocked(`${found} would be staged by this command. Add it to .gitignore and stage files by name.`)
  }
  if (COMMITS.test(command)) {
    if (REPOINTED.test(command)) return blocked('git commit runs in another repository, so its staged files cannot be checked.')
    const staged = await stagedEnv($)
    if (staged !== null) return blocked(`${staged} is staged. Unstage it with git restore --staged first.`)
  }
  return null
}

// hooks.json allows one module per plugin and one hook per event, so the display module calls these
// from its own handlers instead of registering a second set.
export { load as loadSecrets }

const REQUEST_SECRET_TOOL = `mcp__spine__${REQUEST_SECRET_NAME}`

// Declared at session start so the model can call it from the first turn. Nothing here depends on display.md.
export async function registerSecretTool($: Dollar) {
  await $.tool.register({
    name: REQUEST_SECRET_NAME,
    description: REQUEST_SECRET_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Variable name, UPPER_SNAKE_CASE, e.g. STRIPE_KEY' },
        reason: { type: 'string', description: 'One line: what it is for' },
      },
      required: ['name'],
    },
  })
}

export async function submitPrompt<E extends { text: string }, R>($: Dollar, e: E, next: (e: E) => Promise<R>): Promise<R> {
  await load($)
  const text = redactText(e.text, own.secrets)
  return next(text === e.text ? e : { ...e, text })
}

export const promptFailure = { drop: 'Secret box could not check this prompt for secrets, so it was not sent. Try again.' }

// Guard first (nothing runs when it denies), then run the call, then redact whatever came back.
export async function callTool<E extends { tool: string }, R>($: Dollar, e: E, next: (e: E) => Promise<R>): Promise<R | { deny: string }> {
  await load($)
  const reason = await guard($, e as never)
  if (reason !== null) return { deny: reason }
  if (e.tool === REQUEST_SECRET_TOOL) {
    const answer = answerRequest(e as never)
    return (answer.isError ? { result: answer.text, isError: true } : { result: answer.text }) as R
  }
  return redactDeep(await next(e), own.secrets) as R
}

export const toolFailure = (isAfterRun: boolean) => ({
  deny: isAfterRun
    ? 'Secret box could not check this tool result for secrets, so it was withheld.'
    : 'Secret box could not check this call, so it was blocked.',
})
