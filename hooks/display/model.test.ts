import { expect, test } from 'claude-code/testing'

import {
  addRow,
  bar,
  computeProgress,
  formatElapsed,
  isAsciiEnv,
  newestPlan,
  parseBarMode,
  parseDisplay,
  parseLedgerDone,
  planLayout,
  parseTasks,
  pickGlyphs,
  removeRow,
  visibleRows,
} from './model'

const PLAN = [
  '# Plan',
  '- [ ] a step, not a task',
  '### Task 1: Parser',
  'body',
  '### Task 2: Band',
  '### Task 3: Docs',
  '#### Task 9: too deep, ignored',
].join('\n')

test('newestPlan picks the newest date in the filename', async () => {
  expect(newestPlan(['2026-01-02-a.md', '2026-03-01-b.md', '2025-12-31-c.md'])).toBe('2026-03-01-b.md')
})

test('newestPlan breaks a date tie by name and skips non-plans', async () => {
  expect(newestPlan(['2026-03-01-a.md', '2026-03-01-b.md', 'notes.md', 'README.md'])).toBe('2026-03-01-b.md')
  expect(newestPlan(['notes.md', '2026-3-1-x.md', '2026-03-01-x.txt'])).toBeNull()
  expect(newestPlan([])).toBeNull()
})

test('parseTasks reads only ### Task N: headings', async () => {
  expect(parseTasks(PLAN)).toEqual([
    { n: 1, name: 'Parser' },
    { n: 2, name: 'Band' },
    { n: 3, name: 'Docs' },
  ])
})

test('parseTasks copes with CRLF', async () => {
  expect(parseTasks('### Task 1: A\r\n### Task 2: B\r\n').map(t => t.n)).toEqual([1, 2])
})

test('parseLedgerDone reads both ledger formats', async () => {
  const ledger = [
    '# header',
    '<!-- [task-id] DONE example -->',
    'Task 1: complete (commits abc1234..def5678, review clean)',
    '[3] DONE docs 1a2b3c4',
    '[task-2] DONE band 9f9f9f9',
    'Task 7: logic=0 style=0 verdict=approved',
  ].join('\n')
  expect([...parseLedgerDone(ledger)].sort()).toEqual([1, 2, 3])
})

test('computeProgress counts done, percent and the lowest undone task', async () => {
  const p = computeProgress(PLAN, 'Task 1: complete (x)\n[3] DONE y z')
  expect(p).toEqual({ total: 3, done: 2, percent: 67, active: { n: 2, name: 'Band' } })
})

test('a ledger line for a task absent from the plan is not counted', async () => {
  const p = computeProgress(PLAN, 'Task 1: complete\nTask 8: complete')
  expect(p?.done).toBe(1)
})

test('computeProgress is null with no tasks and active is null when all done', async () => {
  expect(computeProgress('# empty', 'Task 1: complete')).toBeNull()
  const all = computeProgress(PLAN, 'Task 1: complete\nTask 2: complete\nTask 3: complete')
  expect(all).toEqual({ total: 3, done: 3, percent: 100, active: null })
})

test('hostile input stays fast and bounded', async () => {
  const big = 'Task 1: complete'.repeat(200000) + '\n' + '['.repeat(500000) + '\n' + '### Task 1: '.repeat(100000)
  const t0 = Date.now()
  computeProgress(PLAN + '\n' + big, big)
  expect(Date.now() - t0 < 1500).toBe(true)
})

test('rows: add, remove, cap at 4 shown with +N more', async () => {
  let rows = [] as ReturnType<typeof addRow>
  for (let i = 0; i < 6; i++) rows = addRow(rows, { id: 'a' + i, type: 'Explore', startedAt: i })
  expect(visibleRows(rows, 4).shown.map(r => r.id)).toEqual(['a0', 'a1', 'a2', 'a3'])
  expect(visibleRows(rows, 4).more).toBe(2)
  rows = removeRow(rows, 'a1')
  expect(rows.length).toBe(5)
  expect(removeRow(rows, 'nope')).toBe(rows)
})

test('rows: a repeated id replaces, the list never outgrows its cap', async () => {
  let rows = [] as ReturnType<typeof addRow>
  rows = addRow(rows, { id: 'x', type: 'A', startedAt: 1 })
  rows = addRow(rows, { id: 'x', type: 'B', startedAt: 2 })
  expect(rows).toEqual([{ id: 'x', type: 'B', startedAt: 2 }])
  for (let i = 0; i < 500; i++) rows = addRow(rows, { id: 'r' + i, type: 'A', startedAt: i })
  expect(rows.length <= 50).toBe(true)
})

test('formatElapsed', async () => {
  expect(formatElapsed(-5)).toBe('0s')
  expect(formatElapsed(42_000)).toBe('42s')
  expect(formatElapsed(185_000)).toBe('3m05s')
  expect(formatElapsed(3_720_000)).toBe('1h02m')
})

test('bar fills proportionally in either glyph set', async () => {
  expect(bar(1, 4, 8, pickGlyphs(false))).toBe('██░░░░░░')
  expect(bar(1, 4, 8, pickGlyphs(true))).toBe('##------')
  expect(bar(0, 0, 4, pickGlyphs(true))).toBe('----')
  expect(bar(9, 4, 4, pickGlyphs(true))).toBe('####')
})

test('pickGlyphs ASCII set carries # - >', async () => {
  const g = pickGlyphs(true)
  expect([g.full, g.empty, g.active]).toEqual(['#', '-', '>'])
})

test('parseDisplay: every section on unless switched off', async () => {
  expect(parseDisplay('')).toEqual({ progress: true, economy: true, monitor: true })
  expect(parseDisplay('# c\nprogress: off\nmonitor = false\neconomy: on\n')).toEqual({
    progress: false,
    economy: true,
    monitor: false,
  })
  expect(parseDisplay('PROGRESS: Off\r\n').progress).toBe(false)
  expect(parseDisplay('progress: maybe').progress).toBe(true)
})

test('isAsciiEnv: block glyphs only where they are likely to draw', async () => {
  expect(isAsciiEnv({ surface: 'desktop' })).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal', wt: '1234' })).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal', term: 'vscode' })).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal', lang: 'en_US.UTF-8' })).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal' })).toBe(true)
})

test('isAsciiEnv: Windows Terminal (WT_SESSION) draws blocks without TERM_PROGRAM or a UTF-8 locale', async () => {
  expect(isAsciiEnv({ surface: 'terminal', wt: 'b3c1-77', lang: 'C' })).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal', lang: 'C' })).toBe(true)
  expect(isAsciiEnv({ surface: 'terminal', wt: '' })).toBe(true)
})

test('isAsciiEnv: a bar override wins over detection, auto defers to it', async () => {
  expect(isAsciiEnv({ surface: 'terminal' }, 'blocks')).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal', wt: '1' }, 'ascii')).toBe(true)
  expect(isAsciiEnv({ surface: 'desktop' }, 'ascii')).toBe(true)
  expect(isAsciiEnv({ surface: 'desktop' }, 'auto')).toBe(false)
  expect(isAsciiEnv({ surface: 'terminal' }, 'auto')).toBe(true)
})

test('parseBarMode: auto | blocks | ascii, anything else is auto, last line wins', async () => {
  expect(parseBarMode('')).toBe('auto')
  expect(parseBarMode('bar: blocks')).toBe('blocks')
  expect(parseBarMode('# c\nprogress: off\nBAR = ASCII\r\n')).toBe('ascii')
  expect(parseBarMode('bar: auto')).toBe('auto')
  expect(parseBarMode('bar: fancy')).toBe('auto')
  expect(parseBarMode('bar: ascii\nbar: blocks')).toBe('blocks')
})

const L = (maxRows: number, agents: number, hasProg = true, columns = 100) =>
  planLayout({ maxRows, columns, hasProg, agents })

test('planLayout: roomy and wide draws the full box with every agent row', async () => {
  expect(L(12, 1)).toEqual({ mode: 'box', rows: 1, more: false })
  expect(L(12, 6)).toEqual({ mode: 'box', rows: 4, more: true })
})

test('planLayout: a short window keeps the box and an agent row before anything else goes', async () => {
  expect(L(6, 1)).toEqual({ mode: 'box', rows: 1, more: false })
  expect(L(5, 1)).toEqual({ mode: 'box', rows: 1, more: false })
  expect(L(4, 1)).toEqual({ mode: 'plain', rows: 1, more: false })
})

test('planLayout: drops the border, then rows, before going one-line', async () => {
  expect(L(5, 3)).toEqual({ mode: 'plain', rows: 3, more: false })
  expect(L(5, 6)).toEqual({ mode: 'plain', rows: 2, more: true })
  expect(L(2, 1)).toEqual({ mode: 'compact', rows: 0, more: false })
  expect(L(1, 0)).toEqual({ mode: 'compact', rows: 0, more: false })
})

test('planLayout: only a narrow window forces the one-line form while height allows more', async () => {
  expect(L(40, 2, true, 40).mode).toBe('compact')
  expect(L(40, 2, true, 60).mode).toBe('box')
})

test('planLayout: without a plan only agent rows are drawn', async () => {
  expect(L(4, 2, false)).toEqual({ mode: 'box', rows: 2, more: false })
  expect(L(3, 0, true)).toEqual({ mode: 'plain', rows: 0, more: false })
})
