// Alert thresholds and the decision of when to toast. Pure: register.tsx calls it from events it already handles
// (session.measure, and the one existing 5 s redraw while an agent row shows); it adds no timer of its own.
import { formatSpan } from './estimate'
import { shortType } from './band'

export type Thresholds = { memory: number | null; agentMin: number | null; replyMin: number | null }
export type AlertState = { memoryHot: boolean; agents: string[]; replyFor: number | null; replyAlerted: boolean }
export type AlertAgent = { id: string; type: string; startedAt: number }

export const DEFAULT_ALERTS: Thresholds = { memory: 70, agentMin: 15, replyMin: 10 }

const MAX_TOASTS = 3
const HYSTERESIS = 5
const MIN = 60_000
const MAX_LINES = 2000

export const fresh = (): AlertState => ({ memoryHot: false, agents: [], replyFor: null, replyAlerted: false })

const LINE = /^\s*(alerts|alert-memory|alert-agent|alert-reply)\s*[:=]\s*(\S+)\s*$/i

// A whole number from 1 to `max`, or `off`; anything else keeps the default.
function value(raw: string, max: number, fallback: number | null): number | null {
  if (raw.toLowerCase() === 'off') return null
  return /^\d{1,6}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= max ? Number(raw) : fallback
}

// .spine/display.md: `alert-memory: 80`, `alert-agent: 30`, `alert-reply: 5` (minutes), each `off` to silence it,
// or `alerts: off` for all three. The last valid line for a key wins; `alerts: off` only sets the starting point.
export function parseAlerts(text: string): Thresholds {
  const out: Thresholds = { ...DEFAULT_ALERTS }
  for (const raw of text.slice(0, 1 << 20).split('\n', MAX_LINES)) {
    const m = LINE.exec((raw.endsWith('\r') ? raw.slice(0, -1) : raw).slice(0, 200))
    if (!m) continue
    const key = m[1].toLowerCase()
    if (key === 'alerts') {
      if (m[2].toLowerCase() === 'off') Object.assign(out, { memory: null, agentMin: null, replyMin: null })
    } else if (key === 'alert-memory') out.memory = value(m[2], 100, out.memory)
    else if (key === 'alert-agent') out.agentMin = value(m[2], 10080, out.agentMin)
    else out.replyMin = value(m[2], 10080, out.replyMin)
  }
  return out
}

export type AlertInput = {
  now: number
  memoryPercent: number | null
  agents: readonly AlertAgent[]
  lastReplyAt: number | null
  thresholds: Thresholds
  state: AlertState
}

// What to toast right now, and the state to carry to the next check. Each alert fires once per episode:
// memory until it has fallen 5 points below the threshold, an agent once for its whole run, a silent gap until
// the next reply. At most three toasts per check; the rest wait for the next one.
export function checkAlerts(input: AlertInput): { toasts: string[]; state: AlertState } {
  const { now, thresholds: t } = input
  const toasts: string[] = []
  const state: AlertState = { ...input.state, agents: input.state.agents.filter(id => input.agents.some(a => a.id === id)) }

  if (t.memory !== null && input.memoryPercent !== null) {
    if (input.memoryPercent >= t.memory && !state.memoryHot) {
      state.memoryHot = true
      toasts.push(`memory ${input.memoryPercent}% · /compact soon`)
    } else if (input.memoryPercent < Math.max(1, t.memory - HYSTERESIS)) {
      state.memoryHot = false
    }
  }

  if (t.agentMin !== null) {
    for (const a of input.agents) {
      if (toasts.length >= MAX_TOASTS) break
      if (state.agents.includes(a.id) || now - a.startedAt < t.agentMin * MIN) continue
      state.agents = [...state.agents, a.id]
      toasts.push(`${shortType(a.type)} has been running ${formatSpan(now - a.startedAt)}`)
    }
  }

  if (input.lastReplyAt !== state.replyFor) {
    state.replyFor = input.lastReplyAt
    state.replyAlerted = false
  }
  if (t.replyMin !== null && input.lastReplyAt !== null && input.agents.length > 0 && !state.replyAlerted && toasts.length < MAX_TOASTS) {
    const gap = now - input.lastReplyAt
    if (gap >= t.replyMin * MIN) {
      state.replyAlerted = true
      toasts.push(`no reply for ${formatSpan(gap)} while ${input.agents.length} agent${input.agents.length === 1 ? '' : 's'} work${input.agents.length === 1 ? 's' : ''}`)
    }
  }
  return { toasts, state }
}
