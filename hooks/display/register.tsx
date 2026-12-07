import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { callTool, loadSecrets, promptFailure, registerSecretTool, submitPrompt, toolFailure } from '../secret-box/register'
import { taskOf } from './band'
import { contextView, parseEconomy } from './economy'
import { classifyPrompt, stepEffort } from './effort'
import { drawBand } from './render'
import { EFFORT_RULES } from './effort-rules'
import {
  type BarMode,
  addRow,
  clip,
  computeProgress,
  glyphsFor,
  newestPlan,
  parseBarMode,
  parseDisplay,
  parseTick,
  removeRow,
  touchRow,
} from './model'

const PLANS_DIR = 'docs/spine/plans'
const LEDGER = '.spine/progress.md'
const DISPLAY = '.spine/display.md'
const TICK_MS = 5000
const DEFAULT_WINDOW = 200000
const WATCHED_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'Bash'])
const WATCHED_PATH = /(^|[\\/])(docs[\\/]spine[\\/]plans[\\/]|\.spine[\\/](progress|display)\.md$)/

const progress = atom({ plugin: 'spine', key: 'progress' } as const, null)
const planName = atom({ plugin: 'spine', key: 'planName' } as const, null)
const rows = atom({ plugin: 'spine', key: 'rows' } as const, [])
const sections = atom({ plugin: 'spine', key: 'sections' } as const, { progress: true, economy: true, monitor: true })
const tickGlyph = atom({ plugin: 'spine', key: 'tickGlyph' } as const, null)
const barMode = atom({ plugin: 'spine', key: 'barMode' } as const, 'auto')
const tick = atom({ plugin: 'spine', key: 'tick' } as const, 0)
const economy = atom({ plugin: 'spine', key: 'economy' } as const, { dropEffort: true })
const context = atom({ plugin: 'spine', key: 'context' } as const, null)
const lastTurn = atom({ plugin: 'spine', key: 'lastTurn' } as const, null)

type Dollar = EngineInterface

const tickField = (tick: string | null) => (tick === null ? {} : { tick })

const taskField = (text: string) => {
  const task = taskOf(text)
  return task === null ? {} : { task }
}

// Module-level state: the host keeps the atoms; these are only the mod's own bookkeeping.
const own = {
  signature: '',
  isBusy: false,
  isAgain: false,
  isSimpleTurn: false,
  timer: null as { cancel: () => void } | null,
}

// Re-read the plan, ledger and display files only when their size or mtime moved.
async function refreshOnce($: Dollar) {
  const entries = await $.fs.list(PLANS_DIR).catch(() => [])
  const name = newestPlan(entries.filter(f => f.kind === 'file').map(f => f.name))
  const plan = entries.find(f => f.name === name)
  // One directory listing carries the size and mtime of both files; a stat of a missing file would log an error each time.
  const spineDir = await $.fs.list('.spine').catch(() => [])
  const ledger = spineDir.find(f => f.name === 'progress.md')
  const display = spineDir.find(f => f.name === 'display.md')
  const next = [name, plan?.size, plan?.mtimeMs, ledger?.size, ledger?.mtimeMs, display?.size, display?.mtimeMs].join('|')
  if (next === own.signature) return
  own.signature = next

  const planText = name ? String(await $.fs.read(`${PLANS_DIR}/${name}`)) : ''
  const ledgerText = ledger ? String(await $.fs.read(LEDGER)) : ''
  const displayText = display ? String(await $.fs.read(DISPLAY)) : ''
  await update($, progress, () => computeProgress(planText, ledgerText))
  await update($, planName, () => name)
  await update($, sections, () => parseDisplay(displayText))
  await update($, barMode, () => parseBarMode(displayText))
  await update($, tickGlyph, () => parseTick(displayText))
  await update($, economy, () => parseEconomy(displayText))
}

// One refresh at a time; an event that arrives mid-refresh asks for one more pass.
async function refresh($: Dollar) {
  if (own.isBusy) {
    own.isAgain = true
    return
  }
  own.isBusy = true
  try {
    do {
      own.isAgain = false
      await refreshOnce($)
    } while (own.isAgain)
  } catch {
    // a display must never break the session
  } finally {
    own.isBusy = false
  }
}

// The only timer: coarse, and alive only while at least one subagent row is showing.
function syncTimer($: Dollar, isActive: boolean) {
  if (isActive && own.timer === null) {
    own.timer = $.clock.every(TICK_MS, () => {
      void update($, tick, n => n + 1)
    })
  } else if (!isActive && own.timer !== null) {
    own.timer.cancel()
    own.timer = null
  }
}

async function wake($: Dollar) {
  syncTimer($, (await read($, rows)).length > 0)
}

// Drop rows the engine no longer lists as live (an aborted agent that never completed).
async function reconcile($: Dollar) {
  const current = await read($, rows)
  if (current.length === 0) return
  const live = new Set((await $.agent.list()).filter(a => a.status === 'running' || a.status === 'pending').map(a => a.id))
  const now = await $.clock.now()
  const kept = current.filter(r => live.has(r.id) || now - r.startedAt < 5000)
  if (kept.length !== current.length) {
    await update($, rows, () => kept)
    await wake($)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await loadSecrets($)
    await registerSecretTool($).catch(() => undefined)
    await refresh($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    await refresh($)
    // Classify the user's own prompt (not an internal one) to decide this turn's effort; only a reason code is logged.
    if (!e.isMeta) {
      const verdict = classifyPrompt(e.text, EFFORT_RULES)
      own.isSimpleTurn = verdict.isSimple && (await read($, economy)).dropEffort
      $.ui.log(`spine economy: prompt ${verdict.reason}; effort drop ${own.isSimpleTurn ? 'armed' : 'off'}`, { to: 'debug' })
    }
    return submitPrompt($, e, next)
  }).catch(() => promptFailure)

  // The secret box wraps the whole call: it can refuse before anything runs and redacts what comes back.
  // Its failure mode is closed, so a failing handler here denies rather than letting the call through.
  on('tool.call', ($, e, next) =>
    callTool($, e, async ev => {
      const agent = (ev as { agentId?: string }).agentId
      if (agent !== undefined) await update($, rows, list => (list.some(r => r.id === agent) ? touchRow(list, agent, ev.tool) : list))
      const ran = await next(ev)
      const path = (ev as { file_path?: string }).file_path
      if (WATCHED_TOOLS.has(ev.tool) && (path === undefined || WATCHED_PATH.test(path))) await refresh($)
      return ran
    }),
  ).catch(($, e, next) => toolFailure(next.called))

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    const id = 'agentId' in spawned ? spawned.agentId : undefined
    if (id) {
      const startedAt = await $.clock.now()
      await update($, rows, list => addRow(list, { id, type: e.subagentType, startedAt, desc: clip(e.description ?? '', 60), ...taskField(e.description ?? '') }))
      await wake($)
    }
    return spawned
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      await update($, rows, list => removeRow(list, e.agentId as string))
      await wake($)
    } else {
      await reconcile($)
      await refresh($)
      if (e.usage) {
        const u = e.usage
        const window = (await read($, context))?.window ?? DEFAULT_WINDOW
        await update($, lastTurn, () => ({ input: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens, window }))
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // The engine's own fill figure, kept fresh on every measurement it raises.
  on('session.measure', async ($, e, next) => {
    await update($, context, () => e.context)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Economy: continuation steps (after a tool result) run one effort level lower, never below low.
  // The opening step of a turn keeps the session's own setting. Fails open: on any error the step is unchanged.
  on('turn.step', async function* ($, e, next) {
    const effort = stepEffort(e, own.isSimpleTurn)
    if (effort === e.effort) return yield* next(e)
    $.ui.log(`spine economy: step effort ${String(e.effort)} -> ${String(effort)}`, { to: 'debug' })
    return yield* next({ ...e, effort: effort as typeof e.effort })
  }).catch(async function* ($, e, next) {
    return yield* next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const show = await read($, sections)
    const prog = show.progress ? await read($, progress) : null
    const agents = show.monitor ? await read($, rows) : []
    await read($, tick)
    const ctx = show.economy ? contextView(await read($, context), await read($, lastTurn)) : null
    if (prog === null && agents.length === 0 && ctx === null) return next(e)
    return drawBand($, e, {
      prog,
      planName: await read($, planName),
      agents,
      ctx,
      g: glyphsFor((await read($, barMode)) as BarMode),
      now: await $.clock.now(),
      ...tickField(await read($, tickGlyph)),
    })
  }).catch(($, e, next) => next(e))
}
