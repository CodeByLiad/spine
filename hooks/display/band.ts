// Pure model of the band: pill folding, agent grouping and the layout choice. No engine calls, so it is unit-tested directly.
import type { Row } from './model'
import { PAL } from './palette'

// The tick drawn in pills: U+1F5F8 is a thin, single-width text tick. U+2713 drew as a square-root sign in Cascadia, and
// U+2714 as a double-width colour emoji that ignores the text colour. `tick:` in display.md overrides it.
export const TICK = '\u{1F5F8}'

export type Item = { n: number; done: boolean }
export type Pill = { label: string; state: 'done' | 'now' | 'next' }

const MAX_AGENT_ROWS = 3
const MIN_COLUMNS = 60

// "2026-12-07-billing-service.md" -> "Billing service".
export function planTitle(name: string | null): string {
  if (!name) return ''
  const words = name.replace(/\.md$/i, '').replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const TASK_IN_TEXT = /\btask\s+(\d{1,4})\b/i
const TASK_LABEL = /^\s*task\s+\d{1,4}\s*[:·\-–—.]?\s*/i

export function taskOf(description: string): number | null {
  const m = TASK_IN_TEXT.exec(description.slice(0, 200))
  return m ? Number(m[1]) : null
}

export function stripTask(description: string): string {
  return description.replace(TASK_LABEL, '').trim()
}

const TITLE_MAX = 20

// The title on line 1: the project folder's name, upper-case, clipped at 20 characters with an ellipsis.
export function projectTitle(path: string): string {
  const name = (path.split(/[\\/]+/).filter(Boolean).pop() ?? '').toUpperCase()
  if (name === '') return 'SPINE'
  const chars = [...name]
  return chars.length <= TITLE_MAX ? name : chars.slice(0, TITLE_MAX - 1).join('') + '…'
}

const slashes = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')

// An absolute folder path: a drive path, a POSIX path, or a share path with a folder under host and share.
// A bare name or a host alone (`//SPARE-ZA892P`) is not one, so a machine name can never become a title.
function isFolderPath(path: string | null | undefined): path is string {
  if (!path) return false
  const p = slashes(path)
  if (p.startsWith('//')) return p.split('/').filter(Boolean).length >= 3
  return /^[A-Za-z]:\/./.test(p) || /^\/[^/]/.test(p)
}

const isInside = (root: string, dir: string) => {
  const r = slashes(root).toLowerCase()
  const d = slashes(dir).toLowerCase()
  return d === r || d.startsWith(r + '/')
}

// The git root of the session folder if it is a real folder around it; else the session's own folder; else SPINE.
// `cwd` is the session's working folder, never the process's.
export function resolveTitle(input: { gitRoot: string | null; cwd: string }): { title: string; source: 'git-root' | 'session-cwd' | 'none' } {
  const hasCwd = isFolderPath(input.cwd)
  if (isFolderPath(input.gitRoot) && (!hasCwd || isInside(input.gitRoot, input.cwd))) return { title: projectTitle(input.gitRoot), source: 'git-root' }
  if (hasCwd) return { title: projectTitle(input.cwd), source: 'session-cwd' }
  return { title: 'SPINE', source: 'none' }
}

export const shortType = (type: string): string => type.replace(/^spine-/, '')

const range = (from: number, to: number) => (from === to ? String(from) : `${from}–${to}`)

// At most three pills, whatever the plan size or window width: the done tasks as one range, the current task,
// the tasks still to come as one range. A part with no tasks is left out.
export function summaryPills(items: readonly Item[], activeN: number | null): Pill[] {
  const done = items.filter(i => i.done).map(i => i.n)
  const next = items.filter(i => !i.done && i.n !== activeN).map(i => i.n)
  const out: Pill[] = []
  if (done.length > 0) out.push({ label: `${TICK} ${range(Math.min(...done), Math.max(...done))}`, state: 'done' })
  if (activeN !== null && items.some(i => i.n === activeN && !i.done)) out.push({ label: `▶ ${activeN}`, state: 'now' })
  if (next.length > 0) out.push({ label: range(Math.min(...next), Math.max(...next)), state: 'next' })
  return out
}

// Agents counted by short type, biggest group first, ties by name.
export function countByType(rows: readonly Row[]): { type: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(shortType(r.type), (counts.get(shortType(r.type)) ?? 0) + 1)
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || (a.type < b.type ? -1 : 1))
}

export type Grouped = { shown: Row[]; also: { type: string; count: number }[] }

// Rows for the current task (or, with none, the longest-running overall), at most 3, longest-running first.
// Every other agent is only counted, by type.
export function groupAgents(rows: readonly Row[], activeN: number | null): Grouped {
  const byAge = [...rows].sort((a, b) => a.startedAt - b.startedAt)
  const pool = activeN === null ? byAge : byAge.filter(r => r.task === activeN)
  const shown = pool.slice(0, MAX_AGENT_ROWS)
  const also = countByType(byAge.filter(r => !shown.includes(r)))
  return { shown, also }
}

export type BandLayout = { mode: 'card' | 'rich' | 'line'; top: boolean; mid: boolean }

// Rows each form needs, with no blank lines: the card is line 1 plus the NOW line, each agent row and the also line
// (just line 1 when there is no plan and no agent); the 3-line form is 3; the one-line form is 1. Short of the card, the
// 3-line form; short of 3 rows, or under 60 columns, the one-line form. Without a plan there is no 3-line form.
// Spare height buys the blank lines: one between line 1 and the callout, one above the band. The top one is dropped first.
export function chooseLayout(input: { maxRows: number; columns: number; agentRows: number; hasAlso: boolean; hasProg: boolean }): BandLayout {
  const rows = Math.min(input.agentRows, MAX_AGENT_ROWS)
  const hasCallout = input.hasProg || rows > 0
  const cardRows = hasCallout ? 2 + rows + (input.hasAlso ? 1 : 0) : 1
  const blanks = (want: number, hasMid: boolean) => {
    const spare = input.maxRows - want
    return hasMid ? { top: spare >= 2, mid: spare >= 1 } : { top: spare >= 1, mid: false }
  }
  if (input.columns >= MIN_COLUMNS && input.maxRows >= cardRows) return { mode: 'card', ...blanks(cardRows, hasCallout) }
  if (input.columns >= MIN_COLUMNS && input.hasProg && input.maxRows >= 3) return { mode: 'rich', ...blanks(3, false) }
  return { mode: 'line', ...blanks(1, false) }
}

export function memGauge(percent: number): { filled: number; cells: number; isHot: boolean } {
  const p = Math.min(100, Math.max(0, percent))
  return { filled: Math.round(p / 10), cells: 10, isHot: p >= 70 }
}

// Implementers orange, reviewers sage, everything else peach.
export function typeColor(type: string): string {
  if (type === 'spine-implementer') return PAL.orange
  return /reviewer$/.test(type) ? PAL.sage : PAL.peach
}

export function verbOf(type: string): string {
  if (type === 'spine-implementer') return 'building'
  if (/reviewer$/.test(type)) return 'checking'
  return type === 'spine-fix' ? 'fixing' : 'working'
}
