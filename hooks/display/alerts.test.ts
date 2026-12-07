import { expect, test } from 'claude-code/testing'

import { type AlertState, DEFAULT_ALERTS, checkAlerts, fresh, parseAlerts } from './alerts'

const MIN = 60_000
const NL = String.fromCharCode(10)

test('parseAlerts: defaults are memory 70, agent 15 minutes, reply 10 minutes', async () => {
  expect(DEFAULT_ALERTS).toEqual({ memory: 70, agentMin: 15, replyMin: 10 })
  expect(parseAlerts('')).toEqual(DEFAULT_ALERTS)
  expect(parseAlerts('progress: off')).toEqual(DEFAULT_ALERTS)
})

test('parseAlerts: each threshold is set by its own line, off turns it off, the last line wins', async () => {
  expect(parseAlerts(['alert-memory: 85', 'alert-agent: 30', 'alert-reply: 5'].join(NL))).toEqual({ memory: 85, agentMin: 30, replyMin: 5 })
  expect(parseAlerts(['alert-memory: off', 'alert-agent = OFF'].join(NL))).toEqual({ memory: null, agentMin: null, replyMin: 10 })
  expect(parseAlerts(['alert-agent: 5', 'alert-agent: 9'].join(NL)).agentMin).toBe(9)
})

test('parseAlerts: `alerts: off` turns every alert off', async () => {
  expect(parseAlerts('alerts: off')).toEqual({ memory: null, agentMin: null, replyMin: null })
  expect(parseAlerts(['alerts: off', 'alert-agent: 5'].join(NL)).agentMin).toBe(5)
})

test('parseAlerts: junk, zero, negative and out-of-range values keep the default', async () => {
  expect(parseAlerts('alert-memory: abc').memory).toBe(70)
  expect(parseAlerts('alert-memory: 0').memory).toBe(70)
  expect(parseAlerts('alert-memory: 101').memory).toBe(70)
  expect(parseAlerts('alert-agent: -4').agentMin).toBe(15)
  expect(parseAlerts('alert-agent: 100000').agentMin).toBe(15)
  expect(parseAlerts('alert-reply: 2.5').replyMin).toBe(10)
})

const input = (over: Partial<Parameters<typeof checkAlerts>[0]> = {}): Parameters<typeof checkAlerts>[0] => ({
  now: 100 * MIN,
  memoryPercent: null,
  agents: [],
  lastReplyAt: null,
  thresholds: DEFAULT_ALERTS,
  state: fresh(),
  ...over,
})

test('memory: a toast when the fill reaches the threshold, once, and again only after it fell away', async () => {
  const first = checkAlerts(input({ memoryPercent: 71 }))
  expect(first.toasts).toEqual(['memory 71% · /compact soon'])
  const again = checkAlerts(input({ memoryPercent: 75, state: first.state }))
  expect(again.toasts).toEqual([])
  const dipped = checkAlerts(input({ memoryPercent: 60, state: again.state }))
  expect(dipped.toasts).toEqual([])
  const back = checkAlerts(input({ memoryPercent: 72, state: dipped.state }))
  expect(back.toasts).toEqual(['memory 72% · /compact soon'])
})

test('memory: just under the threshold is quiet, a small wobble across it does not repeat the toast', async () => {
  expect(checkAlerts(input({ memoryPercent: 69 })).toasts).toEqual([])
  const hot = checkAlerts(input({ memoryPercent: 70 }))
  const wobble = checkAlerts(input({ memoryPercent: 68, state: hot.state }))
  expect(checkAlerts(input({ memoryPercent: 70, state: wobble.state })).toasts).toEqual([])
})

test('memory: no reading, or the alert off, is silent', async () => {
  expect(checkAlerts(input({ memoryPercent: null })).toasts).toEqual([])
  expect(checkAlerts(input({ memoryPercent: 99, thresholds: { ...DEFAULT_ALERTS, memory: null } })).toasts).toEqual([])
})

test('agent: a toast once per agent that has run past the threshold', async () => {
  const agents = [
    { id: 'a', type: 'spine-implementer', startedAt: 100 * MIN - 16 * MIN },
    { id: 'b', type: 'spine-task-reviewer', startedAt: 100 * MIN - 3 * MIN },
  ]
  const first = checkAlerts(input({ agents }))
  expect(first.toasts).toEqual(['implementer has been running 16m'])
  expect(checkAlerts(input({ agents, state: first.state })).toasts).toEqual([])
  const later = checkAlerts(input({ now: 100 * MIN + 13 * MIN, agents, state: first.state }))
  expect(later.toasts).toEqual(['task-reviewer has been running 16m'])
})

test('agent: a finished agent is forgotten, so the state never grows', async () => {
  const agents = [{ id: 'a', type: 'spine-implementer', startedAt: 0 }]
  const s1 = checkAlerts(input({ agents })).state
  expect(s1.agents).toEqual(['a'])
  expect(checkAlerts(input({ agents: [], state: s1 })).state.agents).toEqual([])
})

test('agent: many long agents give at most three toasts at once, the rest wait for the next check', async () => {
  const agents = Array.from({ length: 8 }, (_, i) => ({ id: 'x' + i, type: 'spine-task-reviewer', startedAt: 0 }))
  const first = checkAlerts(input({ agents }))
  expect(first.toasts.length).toBe(3)
  const second = checkAlerts(input({ agents, state: first.state }))
  expect(second.toasts.length).toBe(3)
  const third = checkAlerts(input({ agents, state: second.state }))
  expect(third.toasts.length).toBe(2)
  expect(checkAlerts(input({ agents, state: third.state })).toasts).toEqual([])
})

test('reply: with agents running and no reply for the threshold, one toast until the next reply', async () => {
  const agents = [{ id: 'a', type: 'spine-implementer', startedAt: 99 * MIN }]
  const lastReplyAt = 100 * MIN - 11 * MIN
  const first = checkAlerts(input({ agents, lastReplyAt }))
  expect(first.toasts).toEqual(['no reply for 11m while 1 agent works'])
  expect(checkAlerts(input({ agents, lastReplyAt, state: first.state })).toasts).toEqual([])
  const next = checkAlerts(input({ now: 100 * MIN + 12 * MIN, agents, lastReplyAt: 100 * MIN + 1 * MIN, state: first.state }))
  expect(next.toasts).toEqual(['no reply for 11m while 1 agent works'])
})

test('reply: nothing running, no reply yet, or the alert off, is silent; plural agents read right', async () => {
  const lastReplyAt = 100 * MIN - 30 * MIN
  expect(checkAlerts(input({ lastReplyAt })).toasts).toEqual([])
  expect(checkAlerts(input({ agents: [{ id: 'a', type: 't', startedAt: 99 * MIN }] })).toasts).toEqual([])
  expect(checkAlerts(input({ agents: [{ id: 'a', type: 't', startedAt: 99 * MIN }], lastReplyAt, thresholds: { ...DEFAULT_ALERTS, replyMin: null } })).toasts).toEqual([])
  const two = [
    { id: 'a', type: 't', startedAt: 99 * MIN },
    { id: 'b', type: 't', startedAt: 99 * MIN },
  ]
  expect(checkAlerts(input({ agents: two, lastReplyAt })).toasts).toEqual(['no reply for 30m while 2 agents work'])
})

test('a clock that runs backwards raises nothing', async () => {
  const agents = [{ id: 'a', type: 'spine-implementer', startedAt: 500 * MIN }]
  expect(checkAlerts(input({ agents, lastReplyAt: 500 * MIN })).toasts).toEqual([])
})

test('state is plain data a later call can carry on from', async () => {
  const s: AlertState = checkAlerts(input({ memoryPercent: 80, agents: [{ id: 'a', type: 'x', startedAt: 0 }], lastReplyAt: 0 })).state
  expect(JSON.parse(JSON.stringify(s))).toEqual(s)
})
