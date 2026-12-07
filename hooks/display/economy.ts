// Pure model for the token-economy section: effort drop and context fill.
// No engine calls, so it is unit-tested directly.

export const COMPACT_AT = 70

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

// One level down, never below low. A numeric budget or an unknown word is not ours to rank, so it passes through.
export function dropEffort<T extends string | number | undefined>(effort: T): T | (typeof LEVELS)[number] {
  const i = typeof effort === 'string' ? LEVELS.indexOf(effort as (typeof LEVELS)[number]) : -1
  return i < 0 ? effort : LEVELS[Math.max(0, i - 1)]
}

export type ContextReading = { percent?: number; tokens?: number; window: number }
export type LastTurn = { input: number; window: number }
export type ContextView = { percent: number; est: boolean; hint: boolean }

const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)))

// The engine's own percent when it has one; else the last turn's input tokens over the window, marked estimated.
export function contextView(real: ContextReading | undefined, last: LastTurn | null): ContextView | null {
  const percent = real?.percent
  if (typeof percent === 'number' && Number.isFinite(percent)) {
    const p = clamp(percent)
    return { percent: p, est: false, hint: p >= COMPACT_AT }
  }
  if (last && last.window > 0 && last.input >= 0) {
    const p = clamp((last.input / last.window) * 100)
    return { percent: p, est: true, hint: p >= COMPACT_AT }
  }
  return null
}

const MAX_LINES = 2000
const EFFORT_LINE = /^\s*effort\s*[:=]\s*(\S+)\s*$/i

// .spine/display.md `effort: keep` stops the one-level drop; anything else leaves it on.
export function parseEconomy(text: string): { dropEffort: boolean } {
  let drop = true
  for (const line of text.slice(0, 1 << 20).split('\n', MAX_LINES)) {
    const m = EFFORT_LINE.exec(line.slice(0, 200))
    const v = m?.[1].toLowerCase()
    if (v === 'keep') drop = false
    else if (v === 'drop') drop = true
  }
  return { dropEffort: drop }
}
