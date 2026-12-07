import { expect, test } from 'claude-code/testing'

import {
  COMPACT_AT,
  CACHE_TTL_MS,
  cacheLeft,
  contextView,
  dropEffort,
  stepEffort,
  formatCountdown,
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

test('cacheLeft counts down from the last response and expires', async () => {
  expect(cacheLeft(1000, 1000)).toBe(CACHE_TTL_MS)
  expect(cacheLeft(1000, 1000 + 60000)).toBe(CACHE_TTL_MS - 60000)
  expect(cacheLeft(1000, 1000 + CACHE_TTL_MS)).toBe(0)
  expect(cacheLeft(1000, 1000 + CACHE_TTL_MS + 5)).toBe(0)
})

test('cacheLeft is null with no response yet', async () => {
  expect(cacheLeft(null, 5)).toBeNull()
})

test('formatCountdown is m:ss, and cold at zero', async () => {
  expect(formatCountdown(300000)).toBe('5:00')
  expect(formatCountdown(61000)).toBe('1:01')
  expect(formatCountdown(9000)).toBe('0:09')
  expect(formatCountdown(0)).toBe('cold')
})

test('parseEconomy: effort drop is on by default and `effort: keep` turns it off', async () => {
  expect(parseEconomy('')).toEqual({ dropEffort: true })
  expect(parseEconomy('effort: keep')).toEqual({ dropEffort: false })
  expect(parseEconomy('economy: off\neffort: KEEP\n')).toEqual({ dropEffort: false })
  expect(parseEconomy('effort: drop')).toEqual({ dropEffort: true })
})

test('stepEffort drops only continuation steps, and only when the drop is on', async () => {
  expect(stepEffort({ index: 1, effort: 'high' }, true)).toBe('medium')
  expect(stepEffort({ index: 0, effort: 'high' }, true)).toBe('high')
  expect(stepEffort({ index: 3, effort: 'low' }, true)).toBe('low')
  expect(stepEffort({ index: 3, effort: 'high' }, false)).toBe('high')
  expect(stepEffort({ index: 2, effort: 8000 }, true)).toBe(8000)
  expect(stepEffort({ index: 2 }, true)).toBeUndefined()
})
