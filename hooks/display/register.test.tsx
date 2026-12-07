import { expect, mock, test } from 'claude-code/testing'

// The test kit's `$` has no fs, so the plan/ledger path is covered by model.test.ts and the live run.
// Here the band is driven through real events: agent.spawn adds a row, turn.complete feeds the memory gauge.
// The plan-driven drawing (pills, NOW card) is covered by render.test.tsx with synthetic data.

const PROPS = {
  hasSurvey: false,
  isWorking: false,
  maxRows: 12,
  bodyColumns: 100,
  scroll: { offset: 0, bodyRows: 12 },
  view: {},
} as never

const NARROW = { ...(PROPS as object), maxRows: 3, bodyColumns: 40 } as never

// What the engine would answer beneath the mod: a clock, and a plain base row where no plugin draws.
const beneath = (on: Parameters<typeof mock.clock>[0]) => {
  mock.clock(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>base</Text>
  })
}

const spawnMany = async ($: Parameters<Parameters<typeof test>[1] & ((...a: never[]) => unknown)>[0], n: number, description = 'd') => {
  for (let i = 0; i < n; i++) await $.agent.spawn({ prompt: 'p' + i, subagentType: 'spine-implementer', description })
}

test('band draws one row per running subagent on terminal and desktop', async ($, on) => {
  beneath(on)
  let n = 0
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-' + n++ }))
  await spawnMany($ as never, 2)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'spine', surface, component: 'AbovePrompt', props: PROPS })
    expect(await ui.find({ type: 'Text', text: /implementer/ })).toBeDefined()
    await ui.unmount()
  }
})

test('auto bar mode draws block glyphs on a terminal with no environment hints', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-0' }))
  await spawnMany($ as never, 1)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /◐/ })).toBeDefined()
  await ui.unmount()
})

test('only three agent rows are drawn; the rest are counted in the also-running line', async ($, on) => {
  beneath(on)
  let n = 0
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-' + n++ }))
  await spawnMany($ as never, 6)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /also running: / })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /3 implementer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\/tasks to see all/ })).toBeDefined()
  await ui.unmount()
})

test('a short window falls back to the one-line form when there is no plan', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'only' }))
  await spawnMany($ as never, 1)
  const wide = { ...(PROPS as object), maxRows: 5 } as never
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: wide })
  expect(await ui.find({ type: 'Text', text: /implementer/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\ds/ })).toBeDefined()
  await ui.unmount()
  const short = { ...(PROPS as object), maxRows: 2 } as never
  const ui2 = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: short })
  expect(await ui2.find({ type: 'Text', text: /1 agent\b/ })).toBeDefined()
  await ui2.unmount()
})

test('narrow window draws the one-line form, with 1 agent singular', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'only' }))
  await spawnMany($ as never, 1)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: NARROW })
  expect(await ui.find({ type: 'Text', text: /1 agent\b/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 agents/ })).toBeUndefined()
  await ui.unmount()
})

test('nothing to show draws nothing of ours', async ($, on) => {
  beneath(on)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /SPINE|agent/ })).toBeUndefined()
  await ui.unmount()
})

const complete = ($: never, usage: object) =>
  ($ as { turn: { complete: (i: never) => Promise<unknown> } }).turn.complete({
    turnId: 't1',
    reason: 'answer',
    usage: { model: 'm', input_tokens: 1000, output_tokens: 10, cache_read_input_tokens: 99000, cache_creation_input_tokens: 0, ...usage },
  } as never)

test('memory gauge shows the context fill on line 1, with no cache line anywhere', async ($, on) => {
  beneath(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, {})
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /memory/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /50%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /compact soon/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /cache|est\.|ECONOMY/ })).toBeUndefined()
  await ui.unmount()
})

test('memory gauge turns to a compact warning at 70 percent', async ($, on) => {
  beneath(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, { cache_read_input_tokens: 139000 })
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /— \/compact soon/ })).toBeDefined()
  await ui.unmount()
})

test('no turn yet draws no memory gauge', async ($, on) => {
  beneath(on)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /memory/ })).toBeUndefined()
  await ui.unmount()
})

test('agent row: task label stripped, last tool with count, no "1 tools"', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'ag1' }))
  on('tool.call', () => ({ result: 'ok' }) as never)
  await $.agent.spawn({ prompt: 'p', subagentType: 'spine-implementer', description: 'Task 3: parser' })
  await ($ as never as { tool: { call: (i: never) => Promise<unknown> } }).tool.call({ tool: 'Bash', tool_use_id: 'u1', agentId: 'ag1', command: 'ls' } as never)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /building · Bash ×1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 tools/ })).toBeUndefined()
  await ui.unmount()
})

const toasts = (on: Parameters<typeof mock.clock>[0]) => {
  const seen: string[] = []
  ;(on as (e: string, h: unknown) => void)('ui.toast', (_$: never, e: { text: string }) => {
    seen.push(e.text)
    return { value: undefined }
  })
  return seen
}

test('alerts: an agent running past 15 minutes toasts once, from the existing redraw, with no new timer', async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>base</Text>
  })
  const seen = toasts(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'long' }))
  await $.agent.spawn({ prompt: 'p', subagentType: 'spine-implementer', description: 'Task 1: x' })
  await clock.advance(14 * 60_000)
  expect(seen).toEqual([])
  await clock.advance(2 * 60_000)
  expect(seen).toEqual(['implementer has been running 15m'])
  await clock.advance(10 * 60_000)
  expect(seen.length).toBe(1)
})

test('alerts: memory at 70 percent toasts once when a turn completes', async ($, on) => {
  beneath(on)
  const seen = toasts(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, { cache_read_input_tokens: 139000 })
  await complete($ as never, { cache_read_input_tokens: 149000 })
  expect(seen).toEqual(['memory 70% · /compact soon'])
})

test('alerts: below the threshold nothing is toasted', async ($, on) => {
  beneath(on)
  const seen = toasts(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, {})
  expect(seen).toEqual([])
})
