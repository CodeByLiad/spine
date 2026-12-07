// Time estimates for the band. Pure maths and parsing: git is read by register.tsx, once per ledger change.
// Durations come from the commit times the ledger already names; nothing is added to the ledger.

export type Timing = {
  finishes: Record<number, number>
  bases: Record<number, number>
  seen: { n: number; at: number } | null
}
export type LedgerRef = { n: number; base?: string; last?: string }
export type Estimate = { current: { elapsedMs: number; toGoMs: number | null } | null; leftMs: number | null }

const MIN = 60_000
const MAX_TEXT = 1 << 20
const MAX_LINES = 20000
const MAX_LINE = 400

export function formatSpan(ms: number): string {
  const m = Math.round(Math.max(0, ms) / MIN)
  if (m < 1) return '<1m'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`
}

const PROSE = /^\s*Task (\d+):\s*complete\b(.*)$/
const BRACKET = /^\s*\[([^\]]{1,40})\]\s+DONE\b(.*)$/
const TRAILING_NUMBER = /(\d+)\s*$/
const RANGE = /\b([0-9a-f]{7,40})\.{2,3}([0-9a-f]{7,40})\b/
const HEX = /\b[0-9a-f]{7,40}\b/g
// A word like "effaced" is all hex digits; a real abbreviated sha has at least one digit.
const isSha = (s: string) => /\d/.test(s)

// The task numbers a ledger names, with the commit each names (the format of both ledger styles).
// For a `a..b` range `base` is the commit the task started from and `last` its final commit.
export function parseLedgerRefs(text: string): LedgerRef[] {
  const byTask = new Map<number, LedgerRef>()
  for (const raw of text.slice(0, MAX_TEXT).split('\n', MAX_LINES)) {
    const line = (raw.endsWith('\r') ? raw.slice(0, -1) : raw).slice(0, MAX_LINE)
    let n: number | null = null
    let rest = ''
    const prose = PROSE.exec(line)
    if (prose) {
      n = Number(prose[1])
      rest = prose[2]
    } else {
      const bracket = BRACKET.exec(line)
      const id = bracket ? TRAILING_NUMBER.exec(bracket[1]) : null
      if (bracket && id) {
        n = Number(id[1])
        rest = bracket[2]
      }
    }
    if (n === null) continue
    const ref: LedgerRef = { n }
    const range = RANGE.exec(rest)
    if (range && isSha(range[1]) && isSha(range[2])) {
      ref.base = range[1]
      ref.last = range[2]
    } else {
      const shas = (rest.match(HEX) ?? []).filter(isSha)
      const last = shas[shas.length - 1]
      if (last) ref.last = last
    }
    byTask.set(n, ref)
  }
  return [...byTask.values()]
}

// `git log --format="%H %ct"` output -> commit time in ms for each requested (abbreviated) sha that appeared.
export function parseGitTimes(stdout: string, shas: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const raw of stdout.slice(0, MAX_TEXT).split('\n', MAX_LINES)) {
    const m = /^([0-9a-f]{7,64}) (\d{1,12})\s*$/.exec(raw.endsWith('\r') ? raw.slice(0, -1) : raw)
    if (!m) continue
    for (const sha of shas) if (m[1].startsWith(sha)) out[sha] = Number(m[2]) * 1000
  }
  return out
}

type Item = { n: number; done: boolean }

// The finish time of the nearest earlier task that has one.
function finishBefore(n: number, finishes: Readonly<Record<number, number>>): number | null {
  let best: number | null = null
  let bestN = -Infinity
  for (const key of Object.keys(finishes)) {
    const k = Number(key)
    if (k < n && k > bestN) {
      bestN = k
      best = finishes[k] as number
    }
  }
  return best
}

// How long each finished task took: from the previous task's finish (the first, from its own base commit) to its own.
export function taskDurations(items: readonly Item[], finishes: Readonly<Record<number, number>>, bases: Readonly<Record<number, number>>): number[] {
  const out: number[] = []
  for (const item of [...items].sort((a, b) => a.n - b.n)) {
    const end = finishes[item.n]
    if (!item.done || end === undefined) continue
    const start = finishBefore(item.n, finishes) ?? bases[item.n]
    if (start !== undefined && end > start) out.push(end - start)
  }
  return out
}

export function estimateTimes(input: { items: readonly Item[]; activeN: number | null; timing: Timing; now: number }): Estimate {
  const { items, activeN, timing, now } = input
  if (activeN === null) return { current: null, leftMs: null }
  const start = finishBefore(activeN, timing.finishes) ?? (timing.seen?.n === activeN ? timing.seen.at : null)
  if (start === null) return { current: null, leftMs: null }
  const elapsedMs = Math.max(0, now - start)
  const durations = taskDurations(items, timing.finishes, timing.bases)
  if (durations.length === 0) return { current: { elapsedMs, toGoMs: null }, leftMs: null }
  const average = durations.reduce((a, b) => a + b, 0) / durations.length
  const tasksLeft = items.filter(i => !i.done).length
  return { current: { elapsedMs, toGoMs: average - elapsedMs }, leftMs: Math.max(0, average * tasksLeft - elapsedMs) }
}

// Line 1 after the percent: the estimate for the current task and everything after it, or why there is none yet.
export function leftText(est: Estimate, done: number, total: number): string | null {
  if (done >= total) return null
  if (est.leftMs === null) return done === 0 ? 'estimate after task 1' : 'no estimate yet'
  const span = formatSpan(est.leftMs)
  return span === '<1m' ? '<1m left' : `~${span} left`
}

// The NOW line, right side.
export function nowText(est: Estimate): string | null {
  if (est.current === null) return null
  const running = `running ${formatSpan(est.current.elapsedMs)}`
  if (est.current.toGoMs === null) return running
  if (est.current.toGoMs <= 0) return `${running} · longer than usual`
  const span = formatSpan(est.current.toGoMs)
  return span === '<1m' ? `${running} · <1m to go` : `${running} · ~${span} to go`
}
