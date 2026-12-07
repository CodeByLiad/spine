// Pure model for the Spine display band: no engine calls, so it is unit-tested directly.
// It only reads what Spine already writes (plan files, .spine/progress.md); it adds no format.

export type Task = { n: number; name: string }
export type Progress = { total: number; done: number; percent: number; active: Task | null }
export type Row = { id: string; type: string; startedAt: number; desc?: string; tools?: number; last?: string }
export type Glyphs = { full: string; empty: string; active: string; done: string; run: string }

// Scans are capped so a huge or hostile file cannot cost more than a bounded linear pass.
const MAX_TEXT = 1 << 20
const MAX_LINES = 20000
const MAX_LINE = 200
const MAX_ROWS = 50

const PLAN_FILE = /^(\d{4})-(\d{2})-(\d{2})-.+\.md$/
const TASK_HEADING = /^### Task (\d+):\s*(.*)$/
const LEDGER_PROSE = /^\s*Task (\d+):\s*complete\b/
const LEDGER_BRACKET = /^\s*\[([^\]]{1,40})\]\s+DONE\b/
const TRAILING_NUMBER = /(\d+)\s*$/

function lines(text: string): string[] {
  return text
    .slice(0, MAX_TEXT)
    .split('\n', MAX_LINES)
    .map(l => (l.endsWith('\r') ? l.slice(0, -1) : l).slice(0, MAX_LINE))
}

export function newestPlan(names: readonly string[]): string | null {
  let best: string | null = null
  for (const name of names) {
    if (!PLAN_FILE.test(name)) continue
    if (best === null || name > best) best = name
  }
  return best
}

export function parseTasks(planText: string): Task[] {
  const tasks: Task[] = []
  for (const line of lines(planText)) {
    const m = TASK_HEADING.exec(line)
    if (m) tasks.push({ n: Number(m[1]), name: m[2].trim().slice(0, 80) })
  }
  return tasks
}

// Reads both ledger formats Spine uses: the controller's `Task N: complete (...)`
// and the template's `[task-id] DONE <summary> <sha>`.
export function parseLedgerDone(ledgerText: string): Set<number> {
  const done = new Set<number>()
  for (const line of lines(ledgerText)) {
    const prose = LEDGER_PROSE.exec(line)
    if (prose) {
      done.add(Number(prose[1]))
      continue
    }
    const bracket = LEDGER_BRACKET.exec(line)
    const id = bracket ? TRAILING_NUMBER.exec(bracket[1]) : null
    if (id) done.add(Number(id[1]))
  }
  return done
}

export function computeProgress(planText: string, ledgerText: string): Progress | null {
  const tasks = parseTasks(planText)
  if (tasks.length === 0) return null
  const ledger = parseLedgerDone(ledgerText)
  const isDone = (t: Task) => ledger.has(t.n)
  const done = tasks.filter(isDone).length
  const active = tasks.filter(t => !isDone(t)).sort((a, b) => a.n - b.n)[0] ?? null
  return { total: tasks.length, done, percent: Math.round((done / tasks.length) * 100), active }
}

export function addRow(rows: readonly Row[], row: Row): Row[] {
  const next = rows.filter(r => r.id !== row.id)
  next.push(row)
  return next.length > MAX_ROWS ? next.slice(next.length - MAX_ROWS) : next
}

export function removeRow(rows: readonly Row[], id: string): Row[] {
  const i = rows.findIndex(r => r.id === id)
  if (i < 0) return rows as Row[]
  return [...rows.slice(0, i), ...rows.slice(i + 1)]
}

// One tool call by a subagent: bump its count and remember the tool's name. Other rows are shared, not copied.
export function touchRow(rows: readonly Row[], id: string, tool: string): Row[] {
  return rows.map(r => (r.id === id ? { ...r, tools: (r.tools ?? 0) + 1, last: tool.slice(0, 40) } : r))
}

// One line of free text cut to `width` characters: whitespace folded, an ellipsis when it was shortened.
export function clip(text: string, width: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= width ? flat : flat.slice(0, Math.max(0, width - 1)) + '…'
}

export function visibleRows(rows: readonly Row[], max: number): { shown: Row[]; more: number } {
  return { shown: rows.slice(0, max), more: Math.max(0, rows.length - max) }
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

export function pickGlyphs(ascii: boolean): Glyphs {
  return ascii
    ? { full: '#', empty: '-', active: '>', done: '+', run: '*' }
    : { full: '█', empty: '░', active: '▶', done: '✓', run: '●' }
}

export function bar(done: number, total: number, width: number, g: Glyphs): string {
  const filled = total > 0 ? Math.min(width, Math.max(0, Math.floor((done / total) * width))) : 0
  return g.full.repeat(filled) + g.empty.repeat(width - filled)
}

export type Sections = { progress: boolean; economy: boolean; monitor: boolean }

const DISPLAY_LINE = /^\s*(progress|economy|monitor)\s*[:=]\s*(\S+)\s*$/i
const OFF = new Set(['off', 'false', 'no', '0'])

// .spine/display.md: one `section: off` line per section to hide; anything else leaves it on.
export function parseDisplay(text: string): Sections {
  const sections: Sections = { progress: true, economy: true, monitor: true }
  for (const line of lines(text)) {
    const m = DISPLAY_LINE.exec(line)
    if (m && OFF.has(m[2].toLowerCase())) sections[m[1].toLowerCase() as keyof Sections] = false
  }
  return sections
}

export type BarMode = 'auto' | 'blocks' | 'ascii'

const BAR_LINE = /^\s*bar\s*[:=]\s*(\S+)\s*$/i

// .spine/display.md `bar: auto | blocks | ascii`; the last valid line wins, anything else is auto.
export function parseBarMode(text: string): BarMode {
  let mode: BarMode = 'auto'
  for (const line of lines(text)) {
    const m = BAR_LINE.exec(line)
    const value = m?.[1].toLowerCase()
    if (value === 'auto' || value === 'blocks' || value === 'ascii') mode = value
  }
  return mode
}

// `auto` and `blocks` both draw █ ░; only an explicit `bar: ascii` gets the # - set.
export function glyphsFor(mode: BarMode): Glyphs {
  return pickGlyphs(mode === 'ascii')
}

export type Layout = { mode: 'box' | 'plain' | 'compact'; rows: number; more: boolean }

const MAX_AGENT_ROWS = 4
const MIN_COLUMNS = 60

// Rows left for agents once `used` rows are spent; null when even one row plus its "+N more" cannot fit.
function fitAgents(avail: number, agents: number): { rows: number; more: boolean } | null {
  const want = agents <= MAX_AGENT_ROWS ? agents : MAX_AGENT_ROWS + 1
  if (want <= avail) return { rows: Math.min(agents, MAX_AGENT_ROWS), more: agents > MAX_AGENT_ROWS }
  if (avail >= 2) return { rows: avail - 1, more: true }
  return null
}

// Height sheds in order: agent rows, then the border, and only then the one-line form.
// Width alone forces the one-line form while the window is wide enough for more.
export function planLayout(input: { maxRows: number; columns: number; hasProg: boolean; agents: number; econ?: boolean; head?: boolean }): Layout {
  const compact: Layout = { mode: 'compact', rows: 0, more: false }
  if (input.columns < MIN_COLUMNS) return compact
  const base = (input.hasProg ? 2 : 0) + (input.econ ? 1 : 0) + (input.head ? 1 : 0)
  for (const [mode, border] of [['box', 2], ['plain', 0]] as const) {
    const fit = fitAgents(input.maxRows - border - base, input.agents)
    if (fit) return { mode, ...fit }
  }
  return compact
}
