import { expect, test } from 'claude-code/testing'

import { TICK, chooseLayout, projectTitle, resolveTitle, countByType, verbOf, summaryPills, groupAgents, memGauge, planTitle, shortType, stripTask, taskOf, typeColor } from './band'

const items = (n: number, doneUpTo: number) => Array.from({ length: n }, (_, i) => ({ n: i + 1, done: i + 1 <= doneUpTo }))
const labels = (p: { label: string }[]) => p.map(x => x.label)

test('planTitle turns a plan filename into a name', async () => {
  expect(planTitle('2026-12-07-billing-service.md')).toBe('Billing service')
  expect(planTitle('2026-12-07-x.md')).toBe('X')
  expect(planTitle(null)).toBe('')
  expect(planTitle('notes.md')).toBe('Notes')
})

test('taskOf reads "Task N" from an agent description', async () => {
  expect(taskOf('Task 4: README section')).toBe(4)
  expect(taskOf('implement task 12 - parser')).toBe(12)
  expect(taskOf('Review Task 3')).toBe(3)
  expect(taskOf('Final review of the branch')).toBeNull()
  expect(taskOf('Tasks 4 and 5')).toBeNull()
  expect(taskOf('Task four')).toBeNull()
  expect(taskOf('')).toBeNull()
})

test('stripTask removes a leading "Task N" label and keeps the rest', async () => {
  expect(stripTask('Task 4: README section')).toBe('README section')
  expect(stripTask('Task 4 - README')).toBe('README')
  expect(stripTask('Task 4')).toBe('')
  expect(stripTask('Write docs')).toBe('Write docs')
})

test('shortType drops the spine- prefix', async () => {
  expect(shortType('spine-task-reviewer')).toBe('task-reviewer')
  expect(shortType('Explore')).toBe('Explore')
})

const active = (n: number, doneUpTo: number) => (doneUpTo < n ? doneUpTo + 1 : null)
const pills = (n: number, doneUpTo: number) => summaryPills(items(n, doneUpTo), active(n, doneUpTo))

test('summaryPills: nothing done is the current pill and the upcoming range', async () => {
  expect(labels(pills(4, 0))).toEqual(['▶ 1', '2–4'])
  expect(pills(4, 0).map(p => p.state)).toEqual(['now', 'next'])
})

test('summaryPills: one done is a single done pill, no range', async () => {
  expect(labels(pills(4, 1))).toEqual([TICK + ' 1', '▶ 2', '3–4'])
  expect(pills(4, 1).map(p => p.state)).toEqual(['done', 'now', 'next'])
})

test('summaryPills: in the middle there are three pills, done range, current, upcoming range', async () => {
  expect(labels(pills(10, 7))).toEqual([TICK + ' 1–7', '▶ 8', '9–10'])
  expect(pills(10, 7).map(p => p.state)).toEqual(['done', 'now', 'next'])
})

test('summaryPills: one upcoming task is a single number', async () => {
  expect(labels(pills(5, 3))).toEqual([TICK + ' 1–3', '▶ 4', '5'])
})

test('summaryPills: on the last task there is no upcoming pill', async () => {
  expect(labels(pills(4, 3))).toEqual([TICK + ' 1–3', '▶ 4'])
  expect(labels(pills(3, 2))).toEqual([TICK + ' 1–2', '▶ 3'])
})

test('summaryPills: all done is one done pill and nothing else', async () => {
  expect(labels(pills(10, 10))).toEqual([TICK + ' 1–10'])
  expect(pills(10, 10).map(p => p.state)).toEqual(['done'])
  expect(labels(pills(1, 1))).toEqual([TICK + ' 1'])
})

test('summaryPills: a one-task plan is just the current pill', async () => {
  expect(labels(pills(1, 0))).toEqual(['▶ 1'])
})

test('summaryPills: never more than three pills, however big the plan', async () => {
  for (const [n, d] of [[200, 0], [200, 1], [200, 100], [200, 199], [200, 200], [2, 1], [2, 0]] as const) expect(pills(n, d).length).toBeLessThanOrEqual(3)
  expect(labels(pills(200, 100))).toEqual([TICK + ' 1–100', '▶ 101', '102–200'])
})

test('summaryPills: an empty plan is no pills', async () => {
  expect(summaryPills([], null)).toEqual([])
})

test('summaryPills: done tasks out of order still read first to last', async () => {
  const mixed = [
    { n: 1, done: true },
    { n: 2, done: true },
    { n: 3, done: false },
    { n: 4, done: true },
  ]
  expect(labels(summaryPills(mixed, 3))).toEqual([TICK + ' 1–4', '▶ 3'])
})

const row = (id: string, type: string, startedAt: number, task?: number) => ({ id, type, startedAt, ...(task === undefined ? {} : { task }) })

test('groupAgents: the active task gets up to 3 rows, longest-running first', async () => {
  const rows = [row('d', 'spine-implementer', 40, 4), row('a', 'spine-implementer', 10, 4), row('c', 'spine-task-reviewer', 30, 4), row('b', 'spine-task-reviewer', 20, 4)]
  const g = groupAgents(rows, 4)
  expect(g.shown.map(r => r.id)).toEqual(['a', 'b', 'c'])
  expect(g.also).toEqual([{ type: 'implementer', count: 1 }])
})

test('groupAgents: agents on other tasks or none go to the grouped line, by type', async () => {
  const rows = [
    row('a', 'spine-implementer', 1, 4),
    ...Array.from({ length: 14 }, (_, i) => row('r' + i, 'spine-task-reviewer', 10 + i, 3)),
    ...Array.from({ length: 3 }, (_, i) => row('i' + i, 'spine-implementer', 30 + i)),
    row('f', 'spine-final-reviewer', 50),
  ]
  const g = groupAgents(rows, 4)
  expect(g.shown.map(r => r.id)).toEqual(['a'])
  expect(g.also).toEqual([
    { type: 'task-reviewer', count: 14 },
    { type: 'implementer', count: 3 },
    { type: 'final-reviewer', count: 1 },
  ])
})

test('groupAgents: equal counts sort by type name', async () => {
  const g = groupAgents([row('a', 'spine-b', 1), row('b', 'spine-a', 2)], 9)
  expect(g.also.map(x => x.type)).toEqual(['a', 'b'])
})

test('groupAgents: with no active task the three longest-running show and the rest group', async () => {
  const rows = [row('a', 'x', 5), row('b', 'x', 1), row('c', 'y', 3), row('d', 'y', 9)]
  const g = groupAgents(rows, null)
  expect(g.shown.map(r => r.id)).toEqual(['b', 'c', 'a'])
  expect(g.also).toEqual([{ type: 'y', count: 1 }])
})

test('groupAgents: nothing running is nothing to show', async () => {
  expect(groupAgents([], 4)).toEqual({ shown: [], also: [] })
})

test('groupAgents: 20 agents build only 3 rows', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => row('a' + i, 'spine-task-reviewer', i, 8))
  expect(groupAgents(rows, 8).shown.length).toBe(3)
  expect(groupAgents(rows, 8).also).toEqual([{ type: 'task-reviewer', count: 17 }])
})

const L = (maxRows: number, columns = 100, agentRows = 0, hasAlso = false, hasProg = true) =>
  chooseLayout({ maxRows, columns, agentRows, hasAlso, hasProg })

test('the tick is the thin single-width text tick, one code point', async () => {
  expect(TICK).toBe('\u{1F5F8}')
  expect([...TICK].length).toBe(1)
})

test('chooseLayout: roomy and wide draws the card with both blank lines', async () => {
  expect(L(12, 100, 3, true)).toEqual({ mode: 'card', top: true, mid: true })
  expect(L(2)).toEqual({ mode: 'card', top: false, mid: false })
})

test('chooseLayout: the card needs line 1, the NOW line, each agent row and the also line', async () => {
  expect(L(6, 100, 3, true).mode).toBe('card')
  expect(L(5, 100, 3, true).mode).toBe('rich')
  expect(L(3, 100, 1, false).mode).toBe('card')
  expect(L(2, 100, 1, false).mode).toBe('line')
})

test('chooseLayout: blank lines come from spare height only, the top one is dropped first', async () => {
  expect(L(6, 100, 3, true)).toEqual({ mode: 'card', top: false, mid: false })
  expect(L(7, 100, 3, true)).toEqual({ mode: 'card', top: false, mid: true })
  expect(L(8, 100, 3, true)).toEqual({ mode: 'card', top: true, mid: true })
  expect(L(40, 100, 3, true)).toEqual({ mode: 'card', top: true, mid: true })
})

test('chooseLayout: blank lines go before the card gives way to the 3-line form', async () => {
  // 6 rows is the card with no blank lines; one fewer is the 3-line form, not a card squeezed further
  expect(L(6, 100, 3, true).mode).toBe('card')
  expect(L(5, 100, 3, true)).toEqual({ mode: 'rich', top: true, mid: false })
})

test('chooseLayout: a short window falls back to the 3-line form, then to one line', async () => {
  expect(L(3, 100, 2, true)).toEqual({ mode: 'rich', top: false, mid: false })
  expect(L(4, 100, 2, true)).toEqual({ mode: 'rich', top: true, mid: false })
  expect(L(2, 100, 2, true)).toEqual({ mode: 'line', top: true, mid: false })
  expect(L(1, 100, 2, true)).toEqual({ mode: 'line', top: false, mid: false })
  expect(L(0).mode).toBe('line')
})

test('chooseLayout: under 60 columns is always the one-line form', async () => {
  expect(L(40, 59, 3, true).mode).toBe('line')
  expect(L(40, 60, 3, true).mode).toBe('card')
})

test('chooseLayout: without a plan a short window is one line', async () => {
  expect(L(12, 100, 2, false, false)).toEqual({ mode: 'card', top: true, mid: true })
  expect(L(4, 100, 2, false, false)).toEqual({ mode: 'card', top: false, mid: false })
  expect(L(3, 100, 2, false, false).mode).toBe('line')
})

test('chooseLayout: line 1 alone has no callout, so no middle blank line', async () => {
  expect(L(1, 100, 0, false, false)).toEqual({ mode: 'card', top: false, mid: false })
  expect(L(5, 100, 0, false, false)).toEqual({ mode: 'card', top: true, mid: false })
})

test('memGauge fills ten cells, and is hot from 70 percent', async () => {
  expect(memGauge(7)).toEqual({ filled: 1, cells: 10, isHot: false })
  expect(memGauge(0)).toEqual({ filled: 0, cells: 10, isHot: false })
  expect(memGauge(41)).toEqual({ filled: 4, cells: 10, isHot: false })
  expect(memGauge(69).isHot).toBe(false)
  expect(memGauge(70)).toEqual({ filled: 7, cells: 10, isHot: true })
  expect(memGauge(100)).toEqual({ filled: 10, cells: 10, isHot: true })
  expect(memGauge(250).filled).toBe(10)
})

test('typeColor: implementer orange, reviewers sage, everything else peach', async () => {
  expect(typeColor('spine-implementer')).toBe('#D97757')
  expect(typeColor('spine-task-reviewer')).toBe('#b8d8a8')
  expect(typeColor('spine-final-reviewer')).toBe('#b8d8a8')
  expect(typeColor('spine-fix')).toBe('#f4c7a1')
  expect(typeColor('Explore')).toBe('#f4c7a1')
})

test('verbOf says what each Spine agent is doing', async () => {
  expect(verbOf('spine-implementer')).toBe('building')
  expect(verbOf('spine-task-reviewer')).toBe('checking')
  expect(verbOf('spine-final-reviewer')).toBe('checking')
  expect(verbOf('spine-fix')).toBe('fixing')
  expect(verbOf('Explore')).toBe('working')
})

test('countByType counts every agent by short type, biggest group first', async () => {
  const rows = [row('a', 'spine-implementer', 1), row('b', 'spine-task-reviewer', 2), row('c', 'spine-task-reviewer', 3)]
  expect(countByType(rows)).toEqual([
    { type: 'task-reviewer', count: 2 },
    { type: 'implementer', count: 1 },
  ])
  expect(countByType([])).toEqual([])
})

test('projectTitle: the folder name, upper-case, from either kind of path', async () => {
  expect(projectTitle('D:\\Projects\\Spine\\band-test')).toBe('BAND-TEST')
  expect(projectTitle('/home/u/billing-service/')).toBe('BILLING-SERVICE')
  expect(projectTitle('C:\\work\\repo\\')).toBe('REPO')
})

test('projectTitle: clipped at 20 characters with an ellipsis, 20 exactly is kept whole', async () => {
  expect(projectTitle('/x/a-very-long-project-name-here')).toBe('A-VERY-LONG-PROJECT…')
  expect([...projectTitle('/x/a-very-long-project-name-here')].length).toBe(20)
  expect(projectTitle('/x/' + 'a'.repeat(20))).toBe('A'.repeat(20))
  expect(projectTitle('/x/' + 'a'.repeat(21))).toBe('A'.repeat(19) + '…')
})

test('projectTitle: an empty path falls back to SPINE', async () => {
  expect(projectTitle('')).toBe('SPINE')
  expect(projectTitle('///')).toBe('SPINE')
})

test('resolveTitle: the git root of the session folder gives the title', async () => {
  expect(resolveTitle({ gitRoot: 'D:/Projects/Spine/band-test', cwd: 'D:\\Projects\\Spine\\band-test' })).toEqual({ title: 'BAND-TEST', source: 'git-root' })
})

test('resolveTitle: a git root above the session folder is the title, a subfolder of it too', async () => {
  expect(resolveTitle({ gitRoot: 'D:/Projects/Spine/spine-repo', cwd: 'D:/Projects/Spine/spine-repo/hooks' })).toEqual({ title: 'SPINE-REPO', source: 'git-root' })
  expect(resolveTitle({ gitRoot: 'd:\\projects\\spine\\spine-repo\\', cwd: 'D:/Projects/Spine/spine-repo/hooks/display' }).source).toBe('git-root')
})

test('resolveTitle: when git fails the title is the session working folder', async () => {
  expect(resolveTitle({ gitRoot: null, cwd: 'D:\\Projects\\Spine\\band-test' })).toEqual({ title: 'BAND-TEST', source: 'session-cwd' })
  expect(resolveTitle({ gitRoot: '', cwd: '/home/u/billing-service/' })).toEqual({ title: 'BILLING-SERVICE', source: 'session-cwd' })
})

test('resolveTitle: a git root that is not around the session folder is not trusted', async () => {
  expect(resolveTitle({ gitRoot: 'D:/Other/place', cwd: 'D:/Projects/Spine/band-test' })).toEqual({ title: 'BAND-TEST', source: 'session-cwd' })
  expect(resolveTitle({ gitRoot: 'D:/Projects/Spine/band-test-2', cwd: 'D:/Projects/Spine/band-test' }).source).toBe('session-cwd')
})

test('resolveTitle: a machine name is never the title, as a git root or as a folder', async () => {
  expect(resolveTitle({ gitRoot: '//SPARE-ZA892P', cwd: 'D:/Projects/Spine/band-test' })).toEqual({ title: 'BAND-TEST', source: 'session-cwd' })
  expect(resolveTitle({ gitRoot: '\\\\SPARE-ZA892P', cwd: 'D:/Projects/Spine/band-test' }).title).toBe('BAND-TEST')
  expect(resolveTitle({ gitRoot: null, cwd: 'SPARE-ZA892P' })).toEqual({ title: 'SPINE', source: 'none' })
  expect(resolveTitle({ gitRoot: null, cwd: '\\\\SPARE-ZA892P' })).toEqual({ title: 'SPINE', source: 'none' })
  expect(resolveTitle({ gitRoot: null, cwd: '' })).toEqual({ title: 'SPINE', source: 'none' })
})

test('resolveTitle: a share path with a folder under it is fine', async () => {
  expect(resolveTitle({ gitRoot: null, cwd: '//server/share/band-test' })).toEqual({ title: 'BAND-TEST', source: 'session-cwd' })
})
