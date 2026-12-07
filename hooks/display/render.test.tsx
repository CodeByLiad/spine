import { expect, test } from 'claude-code/testing'

import { type BandData, drawBand } from './render'
import { pickGlyphs } from './model'

// The kit has no fs, so the plan-driven band is drawn here from synthetic data through the real drawBand.

const props = (over: object = {}) => ({ hasSurvey: false, isWorking: false, maxRows: 12, bodyColumns: 120, scroll: { offset: 0, bodyRows: 12 }, view: {}, ...over }) as never

const items = (n: number, doneUpTo: number) => Array.from({ length: n }, (_, i) => ({ n: i + 1, done: i + 1 <= doneUpTo }))

const prog = (n: number, doneUpTo: number, name = 'Write the README section') => ({
  total: n,
  done: doneUpTo,
  percent: Math.round((doneUpTo / n) * 100),
  active: doneUpTo < n ? { n: doneUpTo + 1, name } : null,
  items: items(n, doneUpTo),
})

const agent = (id: string, type: string, startedAt: number, extra: object = {}) => ({ id, type, startedAt, ...extra })

const data = (over: Partial<BandData> = {}): BandData => ({
  prog: prog(4, 3),
  planName: '2026-12-07-demo-plan.md',
  agents: [],
  ctx: { percent: 7, est: false, hint: false },
  g: pickGlyphs(false),
  now: 100000,
  ...over,
})

const mountWith = async ($: never, on: never, d: BandData, p: never = props()) => {
  ;(on as (e: string, h: unknown) => void)('ui.render', ($: never, e: never) => drawBand($, e, d))
  return ($ as { ui: { mount: (a: never) => Promise<never> } }).ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: p } as never)
}

type Ui = { find: (q: object) => Promise<unknown>; unmount: () => Promise<void>; drawn: () => Promise<Node> }
type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

// A Box (any child depth) whose props match every entry of `props`.
const hasBox = (node: Node | string, props: Record<string, unknown>): boolean => {
  if (typeof node === 'string') return false
  if (node.type === 'Box' && Object.entries(props).every(([k, v]) => node.props?.[k] === v)) return true
  return (node.children ?? []).some(c => hasBox(c, props))
}

// `find` matches on text and key only, so colours are read off the drawn tree: a Text whose own text matches
// and whose props match every entry of `props`.
const hasText = (node: Node | string, text: RegExp, props: Record<string, unknown>): boolean => {
  if (typeof node === 'string') return false
  const own = (node.children ?? []).filter((c): c is string => typeof c === 'string').join('')
  if (node.type === 'Text' && text.test(own) && Object.entries(props).every(([k, v]) => node.props?.[k] === v)) return true
  return (node.children ?? []).some(c => hasText(c, text, props))
}

test('line 1: SPINE, plan name, one numbered pill per task, done/total, percent and the memory gauge', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data())) as Ui
  for (const text of [/◆ SPINE/, /Demo plan/, /✔1/, /✔2/, /✔3/, /▶4/, /3\/4/, /75%/, /memory/, /7%/]) expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await ui.unmount()
})

test('pills use the preview hex colours: done light-on-dark-green, current dark-on-amber bold, upcoming grey', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(5, 2) }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /✔1/, { backgroundColor: '#0e6b0a', color: '#e9ffe6' })).toBe(true)
  expect(hasText(tree, /▶3/, { backgroundColor: '#c19c00', color: '#0c0c0c', bold: true })).toBe(true)
  expect(hasText(tree, / 4 /, { backgroundColor: '#262626', color: '#9a9a9a' })).toBe(true)
  expect(hasText(tree, /✔1/, { backgroundColor: 'error' })).toBe(false)
  await ui.unmount()
})

test('SPINE is blue bold, the percent green bold, the card border and NOW line amber', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data())) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /◆ SPINE/, { color: '#3b78ff', bold: true })).toBe(true)
  expect(hasText(tree, /75%/, { color: '#16c60c', bold: true })).toBe(true)
  expect(hasText(tree, /▶ NOW/, { color: '#e5a50a', bold: true })).toBe(true)
  expect(hasBox(tree, { borderColor: '#c19c00' })).toBe(true)
  await ui.unmount()
})

test('memory gauge: violet filled and faint empty solid blocks, white percent', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ ctx: { percent: 41, est: false, hint: false } }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /^█{4}$/, { color: '#8a7cff' })).toBe(true)
  expect(hasText(tree, /^█{6}$/, { color: '#2c2c2c' })).toBe(true)
  expect(hasText(tree, /41%/, { color: '#f2f2f2' })).toBe(true)
  expect(JSON.stringify(tree)).not.toContain('░')
  await ui.unmount()
})

test('the card says NOW with the task and name, and lists agents on that task only', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, desc: 'Task 4: README', tools: 3, last: 'Edit' }),
    agent('b', 'spine-task-reviewer', 82000, { task: 3, desc: 'Task 3: review', tools: 5, last: 'Read' }),
  ]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  expect(await ui.find({ type: 'Text', text: /▶ NOW {2}Task 4 · Write the README section/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /README · Edit ×3/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /42s/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /review · Read ×5/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /1 task-reviewer/ })).toBeDefined()
  await ui.unmount()
})

test('no other agents running means no also-running line', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4, desc: 'Task 4: README' })]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  expect(await ui.find({ type: 'Text', text: /also running/ })).toBeUndefined()
  await ui.unmount()
})

test('stress: 10 tasks, 20 agents draw 3 rows and one grouped line', async ($, on) => {
  const agents = [
    agent('i0', 'spine-implementer', 1000, { task: 8, desc: 'Task 8: limits' }),
    agent('i1', 'spine-implementer', 2000, { task: 8, desc: 'Task 8: limits b' }),
    agent('i2', 'spine-implementer', 3000, { task: 8, desc: 'Task 8: limits c' }),
    agent('i3', 'spine-implementer', 4000, { task: 8, desc: 'Task 8: limits d' }),
    ...Array.from({ length: 15 }, (_, i) => agent('r' + i, 'spine-task-reviewer', 5000 + i, { task: 7 })),
    agent('f', 'spine-final-reviewer', 9000),
  ]
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(10, 7, 'Add rate limits'), agents }), props({ maxRows: 14 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /▶ NOW {2}Task 8/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /limits d/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /1 implementer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /15 task-reviewer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 final-reviewer/ })).toBeDefined()
  await ui.unmount()
})

test('a narrow card folds the oldest done pills into one', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(10, 7), planName: '2026-12-07-billing-service.md' }), props({ bodyColumns: 70 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /✔1–\d/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▶8/ })).toBeDefined()
  await ui.unmount()
})

test('memory at 70 percent: filled cells and text turn amber, with the compact hint', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ ctx: { percent: 72, est: false, hint: true } }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /^█{7}$/, { color: '#e5a50a' })).toBe(true)
  expect(hasText(tree, /72%/, { color: '#e5a50a' })).toBe(true)
  expect(hasText(tree, /— \/compact soon/, { color: '#e5a50a' })).toBe(true)
  expect(hasText(tree, /^█{7}$/, { color: '#8a7cff' })).toBe(false)
  await ui.unmount()
})

test('a short window falls back to the 3-line compact form with NOW and MEM', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4 }), agent('b', 'spine-task-reviewer', 82000, { task: 3 })]
  const ui = (await mountWith($ as never, on as never, data({ agents }), props({ maxRows: 4 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /NOW/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Task 4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /MEM/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /AGENTS/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▶4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /also running/ })).toBeUndefined()
  await ui.unmount()
})

test('under 60 columns it is the one-line form', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data(), props({ bodyColumns: 50 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /3\/4 75% \| ▶ Task 4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▶ NOW/ })).toBeUndefined()
  await ui.unmount()
})

test('all tasks done: a green all-done card', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(3, 3) }))) as Ui
  expect(await ui.find({ type: 'Text', text: /✔ all tasks done/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NOW/ })).toBeUndefined()
  await ui.unmount()
})

test('ascii bar mode swaps the pill and card glyphs', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ g: pickGlyphs(true) }))) as Ui
  expect(await ui.find({ type: 'Text', text: /\+1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: />4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✔|▶/ })).toBeUndefined()
  await ui.unmount()
})
