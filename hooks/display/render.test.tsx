import { expect, test } from 'claude-code/testing'

import { TICK } from './band'
import { pickGlyphs } from './model'
import { type BandData, drawBand } from './render'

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
  title: 'BAND-TEST',
  agents: [],
  ctx: { percent: 7, est: false, hint: false },
  g: pickGlyphs(false),
  now: 100000,
  leftText: '~6m left',
  nowText: 'running 2m · ~4m to go',
  ...over,
})

const mountWith = async ($: never, on: never, d: BandData, p: never = props()) => {
  ;(on as (e: string, h: unknown) => void)('ui.render', ($: never, e: never) => drawBand($, e, d))
  return ($ as { ui: { mount: (a: never) => Promise<never> } }).ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: p } as never)
}

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }
type Ui = { find: (q: object) => Promise<unknown>; unmount: () => Promise<void>; drawn: () => Promise<Node> }

const ownText = (n: Node) => (n.children ?? []).filter((x): x is string => typeof x === 'string').join('')
// Everything a node draws, in order, strings of nested Texts included.
const allText = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(allText).join(''))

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
  if (node.type === 'Text' && text.test(ownText(node)) && Object.entries(props).every(([k, v]) => node.props?.[k] === v)) return true
  return (node.children ?? []).some(c => hasText(c, text, props))
}

const drawnWith = async ($: never, on: never, d: BandData, p: never = props()) => {
  const ui = (await mountWith($, on, d, p)) as Ui
  const tree = await ui.drawn()
  return { ui, tree }
}

test('line 1: title, one numbered pill per task, done/total, percent, the estimate and the memory gauge', async ($, on) => {
  const { ui } = await drawnWith($ as never, on as never, data())
  for (const text of [/◆ BAND-TEST/, /1–3 /, /▶ 4/, /3\/4/, /75%/, /~6m left/, /memory/, /7%/]) expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await ui.unmount()
})

test('the title is the folder name, solid Claude orange and bold, with no plan name and no gradient', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data())
  expect(hasText(tree, /^◆ BAND-TEST$/, { color: '#D97757', bold: true })).toBe(true)
  const json = JSON.stringify(tree)
  for (const neon of ['#5ee7ff', '#7cc8ff', '#9aa8ff', '#b48cff', '#cf70ff', '#ff3d9a']) expect(json).not.toContain(neon)
  expect(json).not.toContain('Demo plan')
  await ui.unmount()
})

test('pills: done dark green with a bold tick, current orange bold, upcoming grey, joined by connectors', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(5, 2) }))
  expect(hasText(tree, /^ {2}1–2 $/, { backgroundColor: '#2d3a2a', color: '#b8d8a8' })).toBe(true)
  expect(hasText(tree, new RegExp('^' + TICK + '$'), { bold: true })).toBe(true)
  expect(hasText(tree, /^ ▶ 3 $/, { backgroundColor: '#D97757', color: '#1c0b06', bold: true })).toBe(true)
  expect(hasText(tree, /^ 4–5 $/, { backgroundColor: '#2a2622', color: '#a39890' })).toBe(true)
  expect(hasText(tree, /^━━$/, { color: '#7c9a6e' })).toBe(true)
  expect(hasText(tree, /^──$/, { color: '#4a423a' })).toBe(true)
  expect(hasText(tree, /^ ▶ 3 $/, { backgroundColor: '#ff3d9a' })).toBe(false)
  await ui.unmount()
})

test('the three pills read in order, the connectors between them and no other spaces', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(5, 2) }))
  const line1 = (tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node
  expect(allText(line1)).toContain(' ' + TICK + ' 1–2 ━━ ▶ 3 ── 4–5 ')
  await ui.unmount()
})

test('a big plan in a narrow window still draws exactly three pills, never a fold or +N', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(10, 7), title: 'BILLING-SERVICE' }), props({ bodyColumns: 70 }))
  const line1 = allText((tree.children as Node[]).find(k => allText(k).includes('BILLING')) as Node)
  expect(line1).toContain(' ' + TICK + ' 1–7 ━━ ▶ 8 ── 9–10 ')
  expect(line1).not.toContain('+')
  await ui.unmount()
})

test('nothing done: no done pill and no connector in front of the current one', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(4, 0) }))
  const line1 = allText((tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node)
  expect(line1).toContain(' ▶ 1 ── 2–4 ')
  expect(line1).not.toContain(TICK)
  expect(line1).not.toContain('━━')
  await ui.unmount()
})

test('one done is a single tick pill, and the last task has no upcoming pill', async ($, on) => {
  const one = await drawnWith($ as never, on as never, data({ prog: prog(4, 1) }))
  expect(allText((one.tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node)).toContain(' ' + TICK + ' 1 ━━ ▶ 2 ── 3–4 ')
  await one.ui.unmount()
})

test('on the last task there is no upcoming pill and no trailing connector', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(4, 3) }))
  const line1 = allText((tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node)
  expect(line1).toContain(' ' + TICK + ' 1–3 ━━ ▶ 4 ')
  expect(line1).not.toContain('──')
  await ui.unmount()
})

test('all done is one tick pill with the whole range', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(10, 10), leftText: null, nowText: null }))
  const line1 = allText((tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node)
  expect(line1).toContain(' ' + TICK + ' 1–10 ')
  expect(line1).not.toContain('▶')
  expect(line1).not.toContain('━━')
  expect(line1).not.toContain('──')
  await ui.unmount()
})

test('a one-task plan draws only the current pill', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(1, 0) }))
  const line1 = allText((tree.children as Node[]).find(k => allText(k).includes('BAND-TEST')) as Node)
  expect(line1).toContain(' ▶ 1 ')
  expect(line1).not.toContain('━━')
  expect(line1).not.toContain('──')
  await ui.unmount()
})

test('the connector after the last pill is not drawn', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(2, 1) }))
  expect(JSON.stringify(tree)).not.toContain('"──"')
  await ui.unmount()
})

test('counts: bold cream count, bold sage percent, a muted separator, orange clock and cream estimate', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data())
  expect(hasText(tree, /3\/4/, { color: '#f5efe6', bold: true })).toBe(true)
  expect(hasText(tree, /75%/, { color: '#b8d8a8', bold: true })).toBe(true)
  expect(hasText(tree, /·/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /^◷ $/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /~6m left/, { color: '#f5efe6' })).toBe(true)
  await ui.unmount()
})

test('with no estimate yet the text is muted, not cream', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(4, 0), leftText: 'estimate after task 1', nowText: 'running 1m' }))
  expect(hasText(tree, /estimate after task 1/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /estimate after task 1/, { color: '#f5efe6' })).toBe(false)
  expect(hasText(tree, /^◷ $/, { color: '#D97757' })).toBe(true)
  expect(await ui.find({ type: 'Text', text: /running 1m/ })).toBeDefined()
  await ui.unmount()
})

test('no estimate text means no clock and no separator', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(3, 3), leftText: null, nowText: null }))
  expect(JSON.stringify(tree)).not.toContain('◷')
  expect(hasText(tree, /^ {3}· {2}$/, {})).toBe(false)
  await ui.unmount()
})

test('a custom clock glyph from display.md replaces the default', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ clock: '◔' }))
  expect(hasText(tree, /^◔ $/, { color: '#D97757' })).toBe(true)
  expect(JSON.stringify(tree)).not.toContain('◷')
  await ui.unmount()
})

test('memory: muted label, peach filled and dusk empty separate rectangles, cream percent', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ ctx: { percent: 41, est: false, hint: false } }))
  expect(hasText(tree, /memory/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /^▮{4}$/, { color: '#f4c7a1' })).toBe(true)
  expect(hasText(tree, /^▯{6}$/, { color: '#3a332d' })).toBe(true)
  expect(hasText(tree, /41%/, { color: '#f5efe6' })).toBe(true)
  const json = JSON.stringify(tree)
  expect(json).not.toContain('░')
  expect(json).not.toContain('█')
  await ui.unmount()
})

test('memory at 70 percent: filled cells and text turn orange, with the compact hint', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ ctx: { percent: 72, est: false, hint: true } }))
  expect(hasText(tree, /^▮{7}$/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /^▯{3}$/, { color: '#3a332d' })).toBe(true)
  expect(hasText(tree, /72%/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /— \/compact soon/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /^▮{7}$/, { color: '#f4c7a1' })).toBe(false)
  await ui.unmount()
})

test('the callout: no border, an orange bar on every line, NOW and the task in the right colours', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, tools: 3, last: 'Edit' }),
    agent('b', 'spine-implementer', 59000, { task: 3 }),
    agent('c', 'spine-task-reviewer', 60000, { task: 4, tools: 5, last: 'Read' }),
  ]
  const { ui, tree } = await drawnWith($ as never, on as never, data({ agents }))
  const json = JSON.stringify(tree)
  expect(json).not.toContain('borderStyle')
  expect(json).not.toContain('borderColor')
  expect(json.split('"▍ "').length - 1).toBe(4)
  expect(hasText(tree, /^▍ $/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /NOW {2}Task 4/, { color: '#D97757', bold: true })).toBe(true)
  expect(hasText(tree, /^ · $/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /Write the README section/, { color: '#f5efe6' })).toBe(true)
  await ui.unmount()
})

test('the NOW line carries the running time and the time to go on its right, muted', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data())
  expect(hasText(tree, /running 2m · ~4m to go/, { color: '#a39890' })).toBe(true)
  const now = (tree.children as Node[]).find(k => allText(k).includes('NOW')) as Node
  const text = allText(now)
  expect(text.indexOf('Write the README section')).toBeLessThan(text.indexOf('running 2m'))
  await ui.unmount()
})

test('the NOW line shows longer than usual when the status says so', async ($, on) => {
  const a = await drawnWith($ as never, on as never, data({ nowText: 'running 9m · longer than usual' }))
  expect(await a.ui.find({ type: 'Text', text: /running 9m · longer than usual/ })).toBeDefined()
  await a.ui.unmount()
})

test('agent rows: dot by type, cream type, verb and last tool muted, sage elapsed', async ($, on) => {
  const agents = [
    agent('a', 'spine-implementer', 58000, { task: 4, tools: 3, last: 'Edit' }),
    agent('c', 'spine-task-reviewer', 60000, { task: 4, tools: 5, last: 'Read' }),
    agent('x', 'Explore', 61000, { task: 4 }),
  ]
  const { ui, tree } = await drawnWith($ as never, on as never, data({ agents }))
  expect(hasText(tree, /^◐ $/, { color: '#D97757' })).toBe(true)
  expect(hasText(tree, /^◐ $/, { color: '#b8d8a8' })).toBe(true)
  expect(hasText(tree, /^◐ $/, { color: '#f4c7a1' })).toBe(true)
  expect(hasText(tree, /implementer/, { color: '#f5efe6' })).toBe(true)
  expect(hasText(tree, /building · Edit ×3/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /checking · Read ×5/, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /^42s$/, { color: '#b8d8a8' })).toBe(true)
  await ui.unmount()
})

test('the also-running line is muted and sits behind the bar', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4 }), agent('b', 'spine-task-reviewer', 82000, { task: 3 })]
  const { ui, tree } = await drawnWith($ as never, on as never, data({ agents }))
  expect(hasText(tree, /also running: /, { color: '#a39890' })).toBe(true)
  expect(hasText(tree, /1 task-reviewer/, { color: '#a39890' })).toBe(true)
  await ui.unmount()
})

test('the card lists agents on that task only', async ($, on) => {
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
  expect(await ui.find({ type: 'Text', text: /1 implementer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /15 task-reviewer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 final-reviewer/ })).toBeDefined()
  await ui.unmount()
})

test('a short window falls back to the 3-line compact form with NOW and MEM', async ($, on) => {
  const agents = [agent('a', 'spine-implementer', 58000, { task: 4 }), agent('b', 'spine-task-reviewer', 82000, { task: 3 })]
  const ui = (await mountWith($ as never, on as never, data({ agents }), props({ maxRows: 3 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /NOW/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Task 4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /MEM/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /AGENTS/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▶ 4|▶4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /also running/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /running 2m/ })).toBeDefined()
  await ui.unmount()
})

test('under 60 columns it is the one-line form', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data(), props({ bodyColumns: 50 }))) as Ui
  expect(await ui.find({ type: 'Text', text: /3\/4 75% \| ▶ Task 4/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NOW {2}Task/ })).toBeUndefined()
  await ui.unmount()
})

test('all tasks done: a green all-done line', async ($, on) => {
  const ui = (await mountWith($ as never, on as never, data({ prog: prog(3, 3), leftText: null, nowText: null }))) as Ui
  expect(await ui.find({ type: 'Text', text: new RegExp(TICK + ' all tasks done') })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NOW {2}Task/ })).toBeUndefined()
  await ui.unmount()
})

test('ascii bar mode swaps the pill, bar, dot and gauge glyphs', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ g: pickGlyphs(true), agents: [agent('a', 'spine-implementer', 58000, { task: 4 })] }))
  expect(await ui.find({ type: 'Text', text: /\+ 1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: />\s4/ })).toBeDefined()
  const json = JSON.stringify(tree)
  expect(json).not.toContain('▍')
  expect(json).not.toContain('▮')
  expect(json).not.toContain('▯')
  expect(json).not.toContain(TICK)
  expect(json).not.toContain('◐')
  await ui.unmount()
})

test('a custom tick from display.md replaces the default glyph', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ tick: '√' }))
  expect(hasText(tree, /^√$/, { bold: true })).toBe(true)
  expect(JSON.stringify(tree)).not.toContain(TICK)
  await ui.unmount()
})

test('the tick is one code point and each pill is its label plus one padding cell either side', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data({ prog: prog(12, 11) }), props({ bodyColumns: 200 }))
  const pills: string[] = []
  const walk = (n: Node | string) => {
    if (typeof n === 'string') return
    if (n.type === 'Text' && n.props?.backgroundColor !== undefined) pills.push(allText(n))
    ;(n.children ?? []).forEach(walk)
  }
  walk(tree)
  expect(pills.length).toBe(2)
  for (const t of pills) {
    const label = t.trim()
    expect([...t].length).toBe([...label].length + 2)
    if (label.startsWith(TICK)) {
      expect([...TICK].length).toBe(1)
      expect(label.slice(TICK.length)).toMatch(/^ \d+(–\d+)?$/)
    }
  }
  await ui.unmount()
})

test('a blank line sits above the band and another between line 1 and the callout', async ($, on) => {
  const { ui, tree } = await drawnWith($ as never, on as never, data(), props({ maxRows: 12 }))
  const kids = tree.children as Node[]
  expect(kids.length).toBe(4)
  expect(allText(kids[0] as Node).trim()).toBe('')
  expect(allText(kids[1] as Node)).toContain('BAND-TEST')
  expect(allText(kids[2] as Node).trim()).toBe('')
  expect(allText(kids[3] as Node)).toContain('NOW')
  expect(hasBox(tree, { borderStyle: 'round' })).toBe(false)
  await ui.unmount()
})

const shape = async ($: never, on: never, maxRows: number) => {
  const ui = (await mountWith($, on, data(), props({ maxRows }))) as Ui
  const kids = (await ui.drawn()).children as Node[]
  await ui.unmount()
  return kids.map(k => (allText(k).includes('NOW') ? 'callout' : allText(k).includes('BAND-TEST') ? 'line1' : 'blank'))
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
