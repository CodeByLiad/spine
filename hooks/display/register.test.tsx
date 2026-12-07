import { expect, mock, test } from 'claude-code/testing'

// The test kit's `$` has no fs, so the plan/ledger path is covered by model.test.ts and the live run.
// Here the band is driven through real events: agent.spawn adds a row.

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

const spawnMany = async ($: Parameters<Parameters<typeof test>[1] & ((...a: never[]) => unknown)>[0], n: number) => {
  for (let i = 0; i < n; i++) await $.agent.spawn({ prompt: 'p' + i, subagentType: 'spine-implementer', description: 'd' })
}

test('band draws one row per running subagent on terminal and desktop', async ($, on) => {
  beneath(on)
  let n = 0
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-' + n++ }))
  await spawnMany($ as never, 2)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'spine', surface, component: 'AbovePrompt', props: PROPS })
    expect(await ui.find({ type: 'Text', text: /spine-implementer/ })).toBeDefined()
    await ui.unmount()
  }
})

test('auto bar mode draws block glyphs on a terminal with no environment hints', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-0' }))
  await spawnMany($ as never, 1)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /●/ })).toBeDefined()
  await ui.unmount()
})

test('more than four agents collapse into +N more', async ($, on) => {
  beneath(on)
  let n = 0
  on('agent.spawn', () => ({ model: 'm', agentId: 'agent-' + n++ }))
  await spawnMany($ as never, 6)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /\+2 more/ })).toBeDefined()
  await ui.unmount()
})

test('a short but wide window still draws the agent row with type and elapsed time', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'only' }))
  await spawnMany($ as never, 1)
  for (const maxRows of [6, 4]) {
    const props = { ...(PROPS as object), maxRows } as never
    const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props })
    expect(await ui.find({ type: 'Text', text: /spine-implementer/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\ds/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /1 agent/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('narrow window draws the one-line form', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'only' }))
  await spawnMany($ as never, 1)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: NARROW })
  expect(await ui.find({ type: 'Text', text: /1 agent/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /PROGRESS/ })).toBeUndefined()
  await ui.unmount()
})

test('nothing to show draws nothing of ours', async ($, on) => {
  beneath(on)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /PROGRESS|agent/ })).toBeUndefined()
  await ui.unmount()
})

const complete = ($: never, usage: object) =>
  ($ as { turn: { complete: (i: never) => Promise<unknown> } }).turn.complete({
    turnId: 't1',
    reason: 'answer',
    usage: { model: 'm', input_tokens: 1000, output_tokens: 10, cache_read_input_tokens: 99000, cache_creation_input_tokens: 0, ...usage },
  } as never)

test('economy row shows an estimated context fill and a cache countdown after a turn', async ($, on) => {
  beneath(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, {})
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /context 50% est\./ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /cache 5:00 est\./ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /consider \/compact/ })).toBeUndefined()
  await ui.unmount()
})

test('economy row warns to compact at 70 percent', async ($, on) => {
  beneath(on)
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, { cache_read_input_tokens: 139000 })
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /consider \/compact/ })).toBeDefined()
  await ui.unmount()
})

test('cache countdown ticks down and reads cold at zero', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>base</Text>
  })
  on('turn.complete', () => ({ text: '' }))
  await complete($ as never, {})
  await clock.advance(60000)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /cache 4:00 est\./ })).toBeDefined()
  await clock.advance(300000)
  expect(await ui.find({ type: 'Text', text: /cache cold est\./ })).toBeDefined()
  await ui.unmount()
})

test('no turn yet draws no economy row', async ($, on) => {
  beneath(on)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /ECONOMY/ })).toBeUndefined()
  await ui.unmount()
})

test('monitor section: header, description and a per-agent tool count', async ($, on) => {
  beneath(on)
  on('agent.spawn', () => ({ model: 'm', agentId: 'ag1' }))
  on('tool.call', () => ({ result: 'ok' }) as never)
  await $.agent.spawn({ prompt: 'p', subagentType: 'spine-implementer', description: 'Task 3: parser' })
  await ($ as never as { tool: { call: (i: never) => Promise<unknown> } }).tool.call({ tool: 'Bash', tool_use_id: 'u1', agentId: 'ag1', command: 'ls' } as never)
  const ui = await $.ui.mount({ plugin: 'spine', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ type: 'Text', text: /1 running/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Task 3: parser/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 tools \(Bash\)/ })).toBeDefined()
  await ui.unmount()
})
