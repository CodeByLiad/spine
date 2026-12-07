// Pure model of the band: pill folding, agent grouping and the layout choice. No engine calls, so it is unit-tested directly.
import type { Row } from './model'
import { PAL } from './palette'

// The tick drawn in pills. U+2713 (✓) shows as a square-root sign in Cascadia, so the heavy check mark is used.
export const TICK = '✔'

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

export const shortType = (type: string): string => type.replace(/^spine-/, '')

// Pill width is its label plus one space of padding either side.
const width = (label: string) => [...label].length + 2
// Pills are joined by a 2-cell connector, none after the last.
const total = (pills: readonly Pill[]) => pills.reduce((sum, p) => sum + width(p.label), 0) + 2 * Math.max(0, pills.length - 1)

function pillOf(item: Item, activeN: number | null): Pill {
  if (item.done) return { label: `${TICK}${item.n}`, state: 'done' }
  return item.n === activeN ? { label: `▶${item.n}`, state: 'now' } : { label: String(item.n), state: 'next' }
}

// One pill per task. Too wide: the oldest done pills fold into one `✔a–b`, as few as fit; still too wide:
// the tail after the current task becomes `+N`. The current pill is never dropped.
export function foldPills(items: readonly Item[], activeN: number | null, budget: number): Pill[] {
  const all = items.map(i => pillOf(i, activeN))
  if (total(all) <= budget) return all
  let lead = 0
  while (lead < items.length && items[lead]?.done) lead++
  const folded = (k: number): Pill[] => [{ label: `${TICK}${items[0]?.n}–${items[k - 1]?.n}`, state: 'done' as const }, ...all.slice(k)]
  for (let k = 2; k <= lead; k++) if (total(folded(k)) <= budget) return folded(k)
  const base = lead >= 2 ? folded(lead) : all
  const at = base.findIndex(p => p.state === 'now')
  const head = at < 0 ? base : base.slice(0, at + 1)
  const tail = at < 0 ? [] : base.slice(at + 1)
  for (let keep = tail.length - 1; keep >= 0; keep--) {
    const more = tail.length - keep
    const trimmed = [...head, ...tail.slice(0, keep), { label: `+${more}`, state: 'next' as const }]
    if (total(trimmed) <= budget) return trimmed
  }
  return head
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

export type BandLayout = 'card' | 'rich' | 'line'

// The card needs line 1, its two border rows, the NOW line, each agent row and the also line. Short of that the
// 3-line form; short of 3 rows, or under 60 columns, the one-line form. Without a plan there is no 3-line form.
export function chooseLayout(input: { maxRows: number; columns: number; agentRows: number; hasAlso: boolean; hasProg: boolean }): BandLayout {
  if (input.columns < MIN_COLUMNS) return 'line'
  const want = 4 + Math.min(input.agentRows, MAX_AGENT_ROWS) + (input.hasAlso ? 1 : 0)
  if (input.maxRows >= want) return 'card'
  return input.hasProg && input.maxRows >= 3 ? 'rich' : 'line'
}

export function memGauge(percent: number): { filled: number; cells: number; isHot: boolean } {
  const p = Math.min(100, Math.max(0, percent))
  return { filled: Math.round(p / 10), cells: 10, isHot: p >= 70 }
}

// Implementers pink, reviewers cyan, everything else violet.
export function typeColor(type: string): string {
  if (type === 'spine-implementer') return PAL.hot
  return /reviewer$/.test(type) ? PAL.cyan : PAL.purple
}

export function verbOf(type: string): string {
  if (type === 'spine-implementer') return 'building'
  if (/reviewer$/.test(type)) return 'checking'
  return type === 'spine-fix' ? 'fixing' : 'working'
}
