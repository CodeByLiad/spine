import { expect, test } from 'claude-code/testing'

import { formatSpan, leftText, nowText, parseGitTimes, parseLedgerRefs, taskDurations, estimateTimes, type Timing } from './estimate'

const MIN = 60_000
const items = (n: number, doneUpTo: number) => Array.from({ length: n }, (_, i) => ({ n: i + 1, done: i + 1 <= doneUpTo }))
const timing = (over: Partial<Timing> = {}): Timing => ({ finishes: {}, bases: {}, seen: null, ...over })

test('formatSpan rounds to minutes and switches to hours', async () => {
  expect(formatSpan(0)).toBe('<1m')
  expect(formatSpan(29_000)).toBe('<1m')
  expect(formatSpan(31_000)).toBe('1m')
  expect(formatSpan(6 * MIN + 10_000)).toBe('6m')
  expect(formatSpan(59 * MIN)).toBe('59m')
  expect(formatSpan(70 * MIN)).toBe('1h 10m')
  expect(formatSpan(60 * MIN)).toBe('1h')
  expect(formatSpan(125 * MIN)).toBe('2h 5m')
  expect(formatSpan(-5)).toBe('<1m')
})

test('parseLedgerRefs reads the commit range and the last sha of the prose format', async () => {
  const refs = parseLedgerRefs('Task 1: complete (commits a1b2c3d..e4f5a6b, review clean)')
  expect(refs).toEqual([{ n: 1, base: 'a1b2c3d', last: 'e4f5a6b' }])
})

test('parseLedgerRefs reads the bracket format and takes its trailing sha', async () => {
  expect(parseLedgerRefs('[task-3] DONE wired the CLI 9f8e7d6c5')).toEqual([{ n: 3, last: '9f8e7d6c5' }])
  expect(parseLedgerRefs('[3] DONE no sha here')).toEqual([{ n: 3 }])
})

test('parseLedgerRefs: a single commit, three-dot ranges, and the last line for a task wins', async () => {
  expect(parseLedgerRefs('Task 2: complete (commit abc1234)')).toEqual([{ n: 2, last: 'abc1234' }])
  expect(parseLedgerRefs('Task 2: complete (commits abc1234...def5678)')).toEqual([{ n: 2, base: 'abc1234', last: 'def5678' }])
  expect(parseLedgerRefs(['Task 2: complete (commit abc1234)', 'Task 2: complete (commit fed9876)'].join(String.fromCharCode(10)))).toEqual([{ n: 2, last: 'fed9876' }])
})

test('parseLedgerRefs ignores words that only look like shas, and lines that are not ledger lines', async () => {
  expect(parseLedgerRefs('Task 1: complete (effaced and defaced cabbage)')).toEqual([{ n: 1 }])
  expect(parseLedgerRefs('note: nothing here abc1234')).toEqual([])
})

test('parseLedgerRefs is bounded on hostile input', async () => {
  const big = ('Task 1: complete (commits ' + 'a1'.repeat(30) + '..' + 'b2'.repeat(30) + ')\n').repeat(50000)
  const t0 = Date.now()
  parseLedgerRefs(big)
  expect(Date.now() - t0 < 1500).toBe(true)
})

test('parseGitTimes maps each requested sha to a commit time in ms by prefix', async () => {
  const out = ['e4f5a6b0000000000000000000000000000000aa 1000', 'a1b2c3d0000000000000000000000000000000bb 400'].join(String.fromCharCode(10))
  const t = parseGitTimes(out, ['a1b2c3d', 'e4f5a6b', 'ffffff1'])
  expect(t).toEqual({ a1b2c3d: 400_000, e4f5a6b: 1_000_000 })
})

test('parseGitTimes survives junk and CRLF', async () => {
  expect(parseGitTimes('junk\r\nxyz 12\r\n', ['abc1234'])).toEqual({})
  expect(parseGitTimes('', ['abc1234'])).toEqual({})
})

test('taskDurations: each task runs from the previous task finish to its own; the first from its base commit', async () => {
  const d = taskDurations(items(4, 3), { 1: 10 * MIN, 2: 14 * MIN, 3: 24 * MIN }, { 1: 4 * MIN })
  expect(d).toEqual([6 * MIN, 4 * MIN, 10 * MIN])
})

test('taskDurations: a first task without a base commit has no duration, a gap without times is skipped', async () => {
  expect(taskDurations(items(3, 2), { 1: 10 * MIN, 2: 15 * MIN }, {})).toEqual([5 * MIN])
  expect(taskDurations(items(3, 3), { 1: 10 * MIN, 3: 30 * MIN }, { 1: 5 * MIN })).toEqual([5 * MIN, 20 * MIN])
})

test('taskDurations ignores times that go backwards and tasks not marked done', async () => {
  expect(taskDurations(items(3, 2), { 1: 10 * MIN, 2: 9 * MIN, 3: 99 * MIN }, { 1: 4 * MIN })).toEqual([6 * MIN])
})

test('estimate: average of finished tasks times tasks left, minus what the current task already ran', async () => {
  // task 1 took 6m, task 2 took 4m: average 5m. Tasks 3 and 4 are left; task 3 started at 14m, now is 16m.
  const est = estimateTimes({ items: items(4, 2), activeN: 3, timing: timing({ finishes: { 1: 10 * MIN, 2: 14 * MIN }, bases: { 1: 4 * MIN } }), now: 16 * MIN })
  expect(est.current).toEqual({ elapsedMs: 2 * MIN, toGoMs: 3 * MIN })
  expect(est.leftMs).toBe(2 * 5 * MIN - 2 * MIN)
})

test('estimate: past the average the current task is longer than usual and left never goes negative', async () => {
  const est = estimateTimes({ items: items(3, 2), activeN: 3, timing: timing({ finishes: { 1: 5 * MIN, 2: 10 * MIN }, bases: { 1: 0 } }), now: 25 * MIN })
  expect(est.current?.toGoMs).toBeLessThan(0)
  expect(est.leftMs).toBe(0)
})

test('estimate: before any task is done there is no average, only the running time from when it was first seen', async () => {
  const est = estimateTimes({ items: items(4, 0), activeN: 1, timing: timing({ seen: { n: 1, at: 5 * MIN } }), now: 6 * MIN })
  expect(est).toEqual({ current: { elapsedMs: MIN, toGoMs: null }, leftMs: null })
})

test('estimate: all tasks done, or an unknown start, gives nothing for the current task', async () => {
  expect(estimateTimes({ items: items(3, 3), activeN: null, timing: timing({ finishes: { 1: 1, 2: 2, 3: 3 } }), now: 9 }).current).toBeNull()
  expect(estimateTimes({ items: items(3, 0), activeN: 1, timing: timing(), now: 9 })).toEqual({ current: null, leftMs: null })
})

test('estimate: the current task starts when the nearest earlier task finished, not the session', async () => {
  const est = estimateTimes({ items: items(3, 1), activeN: 2, timing: timing({ finishes: { 1: 10 * MIN }, bases: { 1: 0 }, seen: { n: 2, at: 50 * MIN } }), now: 12 * MIN })
  expect(est.current?.elapsedMs).toBe(2 * MIN)
})

test('estimate: a clock that runs backwards never gives a negative running time', async () => {
  const est = estimateTimes({ items: items(2, 1), activeN: 2, timing: timing({ finishes: { 1: 10 * MIN }, bases: { 1: 0 } }), now: 5 * MIN })
  expect(est.current?.elapsedMs).toBe(0)
})

test('leftText: the estimate for line 1, or why there is none yet', async () => {
  const items4 = items(4, 2)
  const ready = estimateTimes({ items: items4, activeN: 3, timing: timing({ finishes: { 1: 10 * MIN, 2: 14 * MIN }, bases: { 1: 4 * MIN } }), now: 16 * MIN })
  expect(leftText(ready, 2, 4)).toBe('~8m left')
  expect(leftText({ current: null, leftMs: null }, 0, 4)).toBe('estimate after task 1')
  expect(leftText({ current: { elapsedMs: 1, toGoMs: null }, leftMs: null }, 0, 4)).toBe('estimate after task 1')
  expect(leftText({ current: { elapsedMs: 1, toGoMs: null }, leftMs: null }, 2, 4)).toBe('no estimate yet')
  expect(leftText({ current: null, leftMs: null }, 4, 4)).toBeNull()
  expect(leftText({ current: { elapsedMs: 0, toGoMs: 0 }, leftMs: 10_000 }, 3, 4)).toBe('<1m left')
  expect(leftText({ current: { elapsedMs: 0, toGoMs: 0 }, leftMs: 70 * MIN }, 3, 4)).toBe('~1h 10m left')
})

test('nowText: the NOW line status', async () => {
  expect(nowText({ current: { elapsedMs: 2 * MIN, toGoMs: 4 * MIN }, leftMs: 1 })).toBe('running 2m · ~4m to go')
  expect(nowText({ current: { elapsedMs: 9 * MIN, toGoMs: -4 * MIN }, leftMs: 0 })).toBe('running 9m · longer than usual')
  expect(nowText({ current: { elapsedMs: MIN, toGoMs: null }, leftMs: null })).toBe('running 1m')
  expect(nowText({ current: { elapsedMs: 3 * MIN, toGoMs: 20_000 }, leftMs: 1 })).toBe('running 3m · <1m to go')
  expect(nowText({ current: null, leftMs: null })).toBeNull()
})
