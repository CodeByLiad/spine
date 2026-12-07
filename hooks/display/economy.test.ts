import { expect, test } from 'claude-code/testing'

import {
  COMPACT_AT,
  contextView,
  dropEffort,
  parseEconomy,
} from './economy'

test('dropEffort lowers one level and stops at low', async () => {
  expect(dropEffort('max')).toBe('xhigh')
  expect(dropEffort('xhigh')).toBe('high')
  expect(dropEffort('high')).toBe('medium')
  expect(dropEffort('medium')).toBe('low')
  expect(dropEffort('low')).toBe('low')
})

test('dropEffort leaves a numeric, unknown or missing effort alone', async () => {
  expect(dropEffort(8000)).toBe(8000)
  expect(dropEffort('turbo')).toBe('turbo')
  expect(dropEffort(undefined)).toBeUndefined()
})

test('contextView uses the real percent and marks it real', async () => {
  expect(contextView({ percent: 42, tokens: 84000, window: 200000 }, null)).toEqual({ percent: 42, est: false, hint: false })
})

test('contextView falls back to the last turn usage and marks it est.', async () => {
  const last = { input: 100000, window: 200000 }
  expect(contextView(undefined, last)).toEqual({ percent: 50, est: true, hint: false })
})

test('contextView has nothing without a reading', async () => {
  expect(contextView(undefined, null)).toBeNull()
  expect(contextView({ window: 200000 }, null)).toBeNull()
})

test('contextView raises the compact hint at 70 percent and above', async () => {
  expect(COMPACT_AT).toBe(70)
  expect(contextView({ percent: 69, window: 1 }, null)?.hint).toBe(false)
  expect(contextView({ percent: 70, window: 1 }, null)?.hint).toBe(true)
  expect(contextView({ percent: 100, window: 1 }, null)?.hint).toBe(true)
})

test('contextView clamps a wild percent into 0 to 100', async () => {
  expect(contextView({ percent: 180, window: 1 }, null)?.percent).toBe(100)
  expect(contextView({ percent: -5, window: 1 }, null)?.percent).toBe(0)
})

test('parseEconomy: effort drop is on by default and `effort: keep` turns it off', async () => {
  expect(parseEconomy('')).toEqual({ dropEffort: true })
  expect(parseEconomy('effort: keep')).toEqual({ dropEffort: false })
  expect(parseEconomy('economy: off\neffort: KEEP\n')).toEqual({ dropEffort: false })
  expect(parseEconomy('effort: drop')).toEqual({ dropEffort: true })
})
