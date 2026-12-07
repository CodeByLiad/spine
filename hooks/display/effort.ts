// Simple-prompt classifier and the effort rule built on it. Pure and local: no model call, no network.
import { dropEffort } from './economy'

export type EffortRules = {
  maxChars: number
  mechanicalStarts: readonly string[]
  shortReplies: readonly string[]
  skipWords: readonly string[]
}

export type Verdict = { isSimple: boolean; reason: 'mechanical' | 'reply' | 'slash' | 'complex' | 'long' | 'other' }

const no = (reason: Verdict['reason']): Verdict => ({ isSimple: false, reason })
const SPECIAL = '.*+?^$' + '{}()|[]' + String.fromCharCode(92)
const escape = (w: string) => [...w].map(c => (SPECIAL.includes(c) ? String.fromCharCode(92) + c : c)).join('')

// Built once per rules object: a word-boundary pattern, so `bug` does not match `debugger` and `move` not `moveit`.
const compiled = new WeakMap<EffortRules, { start: RegExp; skip: RegExp }>()
function patterns(rules: EffortRules) {
  let c = compiled.get(rules)
  if (!c) {
    c = {
      start: new RegExp(`^(?:${rules.mechanicalStarts.map(escape).join('|')})(?![a-z0-9])`),
      skip: new RegExp(`(?<![a-z0-9])(?:${rules.skipWords.map(escape).join('|')})(?![a-z0-9])`),
    }
    compiled.set(rules, c)
  }
  return c
}

export function classifyPrompt(text: string, rules: EffortRules): Verdict {
  // Length is checked on the raw text first, so a huge paste never reaches a regex.
  if (text.length > rules.maxChars * 4) return no('long')
  const t = text.trim().toLowerCase()
  if (t.startsWith('/')) return no('slash')
  if (t.length > rules.maxChars) return no('long')
  if (rules.shortReplies.includes(t.replace(/[.!?\s]+$/, ''))) return no('reply')
  const { start, skip } = patterns(rules)
  if (!start.test(t)) return no('other')
  if (skip.test(t)) return no('complex')
  return { isSimple: true, reason: 'mechanical' }
}

// One level down on the main loop of a simple turn; a subagent, a numeric budget or a missing effort is untouched.
export function stepEffort(step: { effort?: string | number; agentId?: string }, isSimpleTurn: boolean) {
  return isSimpleTurn && step.agentId === undefined ? dropEffort(step.effort) : step.effort
}
