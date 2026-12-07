import { expect, test } from 'claude-code/testing'

import { EFFORT_RULES } from './effort-rules'
import { classifyPrompt, stepEffort, type EffortRules } from './effort'

const R: EffortRules = EFFORT_RULES
const simple = (t: string) => classifyPrompt(t, R)

test('the rules file carries the agreed thresholds and verbs', async () => {
  expect(R.maxChars).toBe(120)
  for (const v of ['rename', 'move', 'delete', 'what is', 'show']) expect(R.mechanicalStarts).toContain(v)
})

test('a short mechanical request is simple', async () => {
  for (const t of ['rename foo to bar in src/a.ts', 'Move the config to ./conf', 'delete the tmp folder', 'what is a mutex?', 'show me the git log', '  Show status  '])
    expect(simple(t)).toEqual({ isSimple: true, reason: 'mechanical' })
})

test('a verb must start the prompt on a word boundary', async () => {
  expect(simple('renamed things').isSimple).toBe(false)
  expect(simple('please rename foo to bar').isSimple).toBe(false)
  expect(simple('moveit now').isSimple).toBe(false)
  expect(simple('what issue is this').isSimple).toBe(false)
  expect(simple('showcase the app').isSimple).toBe(false)
})

test('short replies are left alone', async () => {
  for (const t of ['ok', 'Yes', 'yes.', 'no', 'thanks!', 'continue']) expect(simple(t)).toEqual({ isSimple: false, reason: 'reply' })
})

test('slash commands are left alone', async () => {
  expect(simple('/compact now')).toEqual({ isSimple: false, reason: 'slash' })
  expect(simple('  /rename foo')).toEqual({ isSimple: false, reason: 'slash' })
})

test('design, debugging and review wording is left alone even if it starts mechanical', async () => {
  for (const t of ['rename the module to fix the bug', 'show why the build fails', 'delete this after review', 'what is the best architecture', 'move to a new design'])
    expect(simple(t)).toEqual({ isSimple: false, reason: 'complex' })
})

test('a long prompt is left alone, 120 is the edge', async () => {
  const at = 'rename ' + 'a'.repeat(113)
  expect(at.length).toBe(120)
  expect(simple(at).isSimple).toBe(true)
  expect(simple(at + 'a')).toEqual({ isSimple: false, reason: 'long' })
})

test('empty or non-matching prompts are not simple', async () => {
  expect(simple('')).toEqual({ isSimple: false, reason: 'other' })
  expect(simple('add a login page')).toEqual({ isSimple: false, reason: 'other' })
})

test('a hostile prompt is classified without trouble', async () => {
  const big = 'rename ' + 'x'.repeat(5_000_000)
  expect(simple(big)).toEqual({ isSimple: false, reason: 'long' })
  expect(simple('é'.repeat(200000)).isSimple).toBe(false)
})

test('stepEffort lowers one level only on the main loop of a simple turn', async () => {
  expect(stepEffort({ effort: 'high' }, true)).toBe('medium')
  expect(stepEffort({ effort: 'medium' }, true)).toBe('low')
  expect(stepEffort({ effort: 'low' }, true)).toBe('low')
  expect(stepEffort({ effort: 'max' }, true)).toBe('xhigh')
})

test('stepEffort never touches a subagent, a non-simple turn, a number, or a missing effort', async () => {
  expect(stepEffort({ effort: 'high', agentId: 'a1' }, true)).toBe('high')
  expect(stepEffort({ effort: 'high' }, false)).toBe('high')
  expect(stepEffort({ effort: 8000 }, true)).toBe(8000)
  expect(stepEffort({}, true)).toBeUndefined()
})
