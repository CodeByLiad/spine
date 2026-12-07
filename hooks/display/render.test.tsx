import { expect, test } from 'claude-code/testing'

import { TICK } from './band'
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
  for (const text of [/◆ SPINE/, /Demo plan/, /🗸1/, /🗸2/, /🗸3/, /▶4/, /3\/4/, /75%/, /memory/, /7%/]) expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await ui.unmount()
})

test('SPINE is a bold per-character gradient and the plan name is lilac', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data())) as Ui
  const tree = await ui.drawn()
  for (const [text, color] of [['◆ S', '#5ee7ff'], ['P', '#7cc8ff'], ['I', '#9aa8ff'], ['N', '#b48cff'], ['E', '#cf70ff']] as const)
    expect(hasText(tree, new RegExp('^' + text + '$'), { color, bold: true })).toBe(true)
  expect(hasText(tree, /Demo plan/, { color: '#b9b4d6' })).toBe(true)
  await ui.unmount()
})

test('pills: done teal, current hot pink bold, upcoming dusk, joined by connectors with no spaces', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(5, 2) }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /🗸1/, { backgroundColor: '#0f4a4f', color: '#7ff0e6' })).toBe(true)
  expect(hasText(tree, /▶3/, { backgroundColor: '#ff3d9a', color: '#14000a', bold: true })).toBe(true)
  expect(hasText(tree, / 4 /, { backgroundColor: '#24203a', color: '#7d79a0' })).toBe(true)
  expect(hasText(tree, /^━━$/, { color: '#2fb8d4' })).toBe(true)
  expect(hasText(tree, /^──$/, { color: '#3a3560' })).toBe(true)
  const leaves = (n: Node | string): string[] =>
    typeof n === 'string' ? [] : [(n.children ?? []).filter((x): x is string => typeof x === 'string').join(''), ...(n.children ?? []).flatMap(leaves)]
  const texts = leaves(tree.children?.[1] as Node).filter(t => t !== '')
  const at = texts.findIndex(t => t === ' 🗸1 ')
  expect(texts.slice(at, at + 9)).toEqual([' 🗸1 ', '━━', ' 🗸2 ', '━━', ' ▶3 ', '──', ' 4 ', '──', ' 5 '])
  await ui.unmount()
})

test('the connector after the last pill is not drawn', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(2, 1) }))) as Ui
  expect(JSON.stringify(await ui.drawn())).not.toContain('"──"')
  await ui.unmount()
})

test('counts and gauge: white count, cyan percent, lilac label, violet filled, dusk empty, white percent', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ ctx: { percent: 41, est: false, hint: false } }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /3\/4/, { color: '#f2f2f2', bold: true })).toBe(true)
  expect(hasText(tree, /75%/, { color: '#5ee7ff', bold: true })).toBe(true)
  expect(hasText(tree, /memory/, { color: '#8d88aa' })).toBe(true)
  expect(hasText(tree, /^▮{4}$/, { color: '#b48cff' })).toBe(true)
  expect(hasText(tree, /^▯{6}$/, { color: '#3a3560' })).toBe(true)
  expect(hasText(tree, /41%/, { color: '#f2f2f2' })).toBe(true)
  expect(JSON.stringify(tree)).not.toContain('░')
  expect(JSON.stringify(tree)).not.toContain('█')
  await ui.unmount()
})

test('the live card is a callout: no border, every line behind a cyan bar', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, tools: 3, last: 'Edit' }),
    agent('b', 'spine-implementer', 59000, { task: 3 }),
    agent('c', 'spine-task-reviewer', 60000, { task: 4, tools: 5, last: 'Read' }),
  ]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  const tree = await ui.drawn()
  expect(JSON.stringify(tree)).not.toContain('borderStyle')
  expect(JSON.stringify(tree)).not.toContain('borderColor')
  expect(JSON.stringify(tree).split('"▍ "').length - 1).toBe(4)
  expect(hasText(tree, /^▍ $/, { color: '#2fb8d4' })).toBe(true)
  expect(hasText(tree, /NOW {2}Task 4/, { color: '#ff3d9a', bold: true })).toBe(true)
  expect(hasText(tree, /^ · $/, { color: '#7d79a0' })).toBe(true)
  expect(hasText(tree, /Write the README section/, { color: '#f2f2f2' })).toBe(true)
  await ui.unmount()
})

test('agent rows: half-circle dot by type, white type, verb and last tool, cyan elapsed', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, tools: 3, last: 'Edit' }),
    agent('c', 'spine-task-reviewer', 60000, { task: 4, tools: 5, last: 'Read' }),
    agent('x', 'Explore', 61000, { task: 4 }),
  ]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /^◐ $/, { color: '#ff3d9a' })).toBe(true)
  expect(hasText(tree, /^◐ $/, { color: '#5ee7ff' })).toBe(true)
  expect(hasText(tree, /^◐ $/, { color: '#cf70ff' })).toBe(true)
  expect(hasText(tree, /implementer/, { color: '#f2f2f2' })).toBe(true)
  expect(hasText(tree, /building · Edit ×3/, { color: '#8d88aa' })).toBe(true)
  expect(hasText(tree, /checking · Read ×5/, { color: '#8d88aa' })).toBe(true)
  expect(hasText(tree, /^42s$/, { color: '#5ee7ff' })).toBe(true)
  await ui.unmount()
})

test('the also-running line is muted and sits behind the bar', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4 }), agent('b', 'spine-task-reviewer', 82000, { task: 3 })]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /also running: /, { color: '#8d88aa' })).toBe(true)
  expect(hasText(tree, /1 task-reviewer/, { color: '#8d88aa' })).toBe(true)
  await ui.unmount()
})

test('a custom tick from display.md replaces the default glyph', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ tick: '√' }))) as Ui
  expect(await ui.find({ type: 'Text', text: /√1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /🗸/ })).toBeUndefined()
  await ui.unmount()
})

test('the card says NOW with the task and name, and lists agents on that task only', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, desc: 'Task 4: README', tools: 3, last: 'Edit' }),
    agent('b', 'spine-task-reviewer', 82000, { task: 3, desc: 'Task 3: review', tools: 5, last: 'Read' }),
  ]
  const ui = (await mountWith($ as never, on as never, data({ agents }))) as Ui
  expect(await ui.find({ type: 'Text', text: /NOW {2}Task 4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /building · Edit ×3/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /42s/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /checking · Read ×5/ })).toBeUndefined()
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
  expect(await ui.find({ type: 'Text', text: /NOW {2}Task 8/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /limits d/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /1 implementer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /15 task-reviewer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 final-reviewer/ })).toBeDefined()
  await ui.unmount()
})

test('a narrow card folds the oldest done pills into one', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(10, 7), planName: '2026-12-07-billing-service.md' }), props({ bodyColumns: 70 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /🗸1–\d/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▶8/ })).toBeDefined()
  await ui.unmount()
})

test('memory at 70 percent: filled cells and text turn hot pink, with the compact hint', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ ctx: { percent: 72, est: false, hint: true } }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, /^▮{7}$/, { color: '#ff3d9a' })).toBe(true)
  expect(hasText(tree, /^▯{3}$/, { color: '#3a3560' })).toBe(true)
  expect(hasText(tree, /72%/, { color: '#ff3d9a' })).toBe(true)
  expect(hasText(tree, /— \/compact soon/, { color: '#ff3d9a' })).toBe(true)
  expect(hasText(tree, /^▮{7}$/, { color: '#b48cff' })).toBe(false)
  await ui.unmount()
})

test('a short window falls back to the 3-line compact form with NOW and MEM', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4 }), agent('b', 'spine-task-reviewer', 82000, { task: 3 })]
  const ui = (await mountWith($ as never, on as never, data({ agents }), props({ maxRows: 3 }))) as Ui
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
  expect(await ui.find({ type: 'Text', text: /NOW {2}Task/ })).toBeUndefined()
  await ui.unmount()
})

test('all tasks done: a green all-done card', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(3, 3) }))) as Ui
  expect(await ui.find({ type: 'Text', text: /🗸 all tasks done/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NOW/ })).toBeUndefined()
  await ui.unmount()
})

test('ascii bar mode swaps the pill and card glyphs', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ g: pickGlyphs(true) }))) as Ui
  expect(await ui.find({ type: 'Text', text: /\+1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: />4/ })).toBeDefined()
  expect(JSON.stringify(await ui.drawn())).not.toContain('▍')
  expect(await ui.find({ type: 'Text', text: /🗸|▶/ })).toBeUndefined()
  await ui.unmount()
})

test('the tick is one code point drawn in the pill text colour, and the pill is exactly as wide as its label plus padding', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(12, 11) }), props({ bodyColumns: 200 }))) as Ui
  const tree = await ui.drawn()
  expect(hasText(tree, new RegExp(TICK + '1 '), { color: '#7ff0e6', backgroundColor: '#0f4a4f' })).toBe(true)
  const pillTexts: string[] = []
  const walk = (n: Node | string) => {
    if (typeof n === 'string') return
    if (n.type === 'Text' && n.props?.backgroundColor !== undefined) pillTexts.push((n.children ?? []).filter((x): x is string => typeof x === 'string').join(''))
    ;(n.children ?? []).forEach(walk)
  }
  walk(tree)
  expect(pillTexts.length).toBe(12)
  for (const t of pillTexts) {
    const label = t.trim()
    // one code point per tick, one per digit or arrow: cells == code points, plus one padding cell either side
    expect([...t].length).toBe([...label].length + 2)
    if (label.startsWith(TICK)) expect([...label.slice(TICK.length)].every(c => c >= '0' && c <= '9')).toBe(true)
  }
  await ui.unmount()
})

test('a blank line sits above the band and another between line 1 and the callout', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data(), props({ maxRows: 12 }))) as Ui
  const tree = await ui.drawn()
  const kids = tree.children as Node[]
  const own = (n: Node) => (n.children ?? []).filter((x): x is string => typeof x === 'string').join('')
  expect(kids.length).toBe(4)
  expect(own(kids[0] as Node).trim()).toBe('')
  expect(JSON.stringify(kids[1])).toContain('SPINE'.slice(0, 0) + 'Demo plan')
  expect(own(kids[2] as Node).trim()).toBe('')
  expect(JSON.stringify(kids[3])).toContain('NOW')
  await ui.unmount()
})

const shape = async ($: never, on: never, maxRows: number) => {
  const ui = (await mountWith($, on, data(), props({ maxRows }))) as Ui
  const kids = (await ui.drawn()).children as Node[]
  await ui.unmount()
  return kids.map(k => (JSON.stringify(k).includes('NOW') ? 'callout' : JSON.stringify(k).includes('Demo plan') ? 'line1' : 'blank'))
}

// No agents here, so the callout is the NOW line alone and 2 rows is the card with no blank lines.
test('with 2 spare rows both blank lines are drawn', async ($, on) => {
  expect(await shape($ as never, on as never, 4)).toEqual(['blank', 'line1', 'blank', 'callout'])
})

test('with 1 spare row the top blank line is dropped first', async ($, on) => {
  expect(await shape($ as never, on as never, 3)).toEqual(['line1', 'blank', 'callout'])
})

test('with no spare row no blank line is drawn, and the content is all still there', async ($, on) => {
  expect(await shape($ as never, on as never, 2)).toEqual(['line1', 'callout'])
})
