import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { callTool, loadSecrets, promptFailure, registerSecretTool, submitPrompt, toolFailure } from '../secret-box/register'
import { resolveTitle, taskOf } from './band'
import { DEFAULT_ALERTS, checkAlerts, fresh, parseAlerts } from './alerts'
import { contextView, parseEconomy } from './economy'
import { classifyPrompt, stepEffort } from './effort'
import { type Timing, estimateTimes, leftText, nowText, parseGitTimes, parseLedgerRefs } from './estimate'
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
  parseClock,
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
const alerts = atom({ plugin: 'spine', key: 'alerts' } as const, DEFAULT_ALERTS)
const title = atom({ plugin: 'spine', key: 'title' } as const, '')
const timing = atom({ plugin: 'spine', key: 'timing' } as const, { finishes: {}, bases: {}, seen: null })
const clockGlyph = atom({ plugin: 'spine', key: 'clockGlyph' } as const, null)
const barMode = atom({ plugin: 'spine', key: 'barMode' } as const, 'auto')
const tick = atom({ plugin: 'spine', key: 'tick' } as const, 0)
const economy = atom({ plugin: 'spine', key: 'economy' } as const, { dropEffort: true })
const context = atom({ plugin: 'spine', key: 'context' } as const, null)
const lastTurn = atom({ plugin: 'spine', key: 'lastTurn' } as const, null)

type Dollar = EngineInterface

const glyphField = (key: 'tick' | 'clock', glyph: string | null) => (glyph === null ? {} : { [key]: glyph })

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
  refsKey: '',
  alertState: fresh(),
  lastReplyAt: null as number | null,
  git: { finishes: {} as Record<number, number>, bases: {} as Record<number, number> },
  observed: {} as Record<number, number>,
  prevDone: null as Set<number> | null,
  seen: null as { n: number; at: number } | null,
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
  const prog = computeProgress(planText, ledgerText)
  await update($, progress, () => prog)
  await updateTiming($, prog, ledgerText)
  await update($, planName, () => name)
  await update($, sections, () => parseDisplay(displayText))
  await update($, barMode, () => parseBarMode(displayText))
  await update($, tickGlyph, () => parseTick(displayText))
  await update($, clockGlyph, () => parseClock(displayText))
  await update($, alerts, () => parseAlerts(displayText))
  await update($, economy, () => parseEconomy(displayText))
}

const MAX_REFS = 200

// Task durations come from the commit times the ledger names. Git is read here, once per change of those commits,
// in one process, never on a timer. If it cannot be read, the times the mod saw tasks finish this session stand in.
async function updateTiming($: Dollar, prog: ReturnType<typeof computeProgress>, ledgerText: string) {
  if (prog === null) return
  const now = await $.clock.now()
  const known = new Set(prog.items.map(i => i.n))
  const refs = parseLedgerRefs(ledgerText).filter(r => known.has(r.n))
  const key = refs.map(r => `${r.n}:${r.base ?? ''}:${r.last ?? ''}`).join('|')
  if (key !== own.refsKey) {
    own.refsKey = key
    const shas = [...new Set(refs.flatMap(r => [r.base, r.last].filter((s): s is string => s !== undefined)))].slice(0, MAX_REFS)
    own.git = { finishes: {}, bases: {} }
    if (shas.length > 0) {
      const ran = await $.process.run(['git', 'log', '--no-walk=unsorted', '--ignore-missing', '--format=%H %ct', ...shas]).catch(() => null)
      if (ran !== null && ran.exitCode === 0 && !ran.isStdoutTruncated) {
        const times = parseGitTimes(ran.stdout, shas)
        for (const r of refs) {
          const last = r.last === undefined ? undefined : times[r.last]
          const base = r.base === undefined ? undefined : times[r.base]
          if (last !== undefined) own.git.finishes[r.n] = last
          if (base !== undefined) own.git.bases[r.n] = base
        }
        $.ui.log(`spine timing: read ${Object.keys(times).length} of ${shas.length} commits, ${Object.keys(own.git.finishes).length} tasks timed`, { to: 'debug' })
      } else {
        $.ui.log('spine timing: git not readable, using times seen this session', { to: 'debug' })
      }
    }
  }
  const done = new Set(prog.items.filter(i => i.done).map(i => i.n))
  if (own.prevDone !== null) for (const n of done) if (!own.prevDone.has(n)) own.observed[n] = now
  own.prevDone = done
  const activeN = prog.active?.n ?? null
  if (activeN !== null && own.seen?.n !== activeN) own.seen = { n: activeN, at: now }
  await update($, timing, () => ({ finishes: { ...own.observed, ...own.git.finishes }, bases: own.git.bases, seen: own.seen }))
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

// Toasts for the alert thresholds. Called only from events that already run (a measurement, a finished turn, and the
// one 5 s redraw that exists while an agent row shows), so it adds no timer. Alerts follow their section's switch.
async function alertCheck($: Dollar) {
  try {
    const t = await read($, alerts)
    const show = await read($, sections)
    const agents = show.monitor ? await read($, rows) : []
    const ctx = show.economy ? contextView(await read($, context), await read($, lastTurn)) : null
    const r = checkAlerts({
      now: await $.clock.now(),
      memoryPercent: ctx?.percent ?? null,
      agents: agents.map(a => ({ id: a.id, type: a.type, startedAt: a.startedAt })),
      lastReplyAt: own.lastReplyAt,
      thresholds: show.monitor ? t : { ...t, agentMin: null, replyMin: null },
      state: own.alertState,
    })
    own.alertState = r.state
    for (const text of r.toasts) $.ui.toast(text)
  } catch {
    // an alert must never break the session
  }
}

// The only timer: coarse, and alive only while at least one subagent row is showing.
function syncTimer($: Dollar, isActive: boolean) {
  if (isActive && own.timer === null) {
    own.timer = $.clock.every(TICK_MS, () => {
      void update($, tick, n => n + 1)
      void alertCheck($)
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
    const started = await next(e)
    // The title: the git root of the session's folder, else that folder's own name, never the machine's. One process, once.
    const cwd = e.cwd || (await $.session.cwd().catch(() => ''))
    const root = await $.process.run(['git', 'rev-parse', '--show-toplevel'], cwd ? { cwd } : undefined).catch(() => null)
    const picked = resolveTitle({ gitRoot: root !== null && root.exitCode === 0 ? root.stdout.trim() : null, cwd })
    $.ui.log(`spine title: source ${picked.source}`, { to: 'debug' })
    await update($, title, () => picked.title)
    return started
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    await refresh($)
    // Classify the user's own prompt (not an internal one) to decide this turn's effort; only a reason code is logged.
    // A display bug must never drop the user's prompt: only the secret box may refuse it.
    if (!e.isMeta) {
      try {
        const verdict = classifyPrompt(e.text, EFFORT_RULES)
        own.isSimpleTurn = verdict.isSimple && (await read($, economy)).dropEffort
        $.ui.log(`spine economy: prompt ${verdict.reason}; effort drop ${own.isSimpleTurn ? 'armed' : 'off'}`, { to: 'debug' })
      } catch {
        own.isSimpleTurn = false
      }
    }
    return submitPrompt($, e, next)
  }).catch(() => promptFailure)

  // The secret box wraps the whole call: it can refuse before anything runs and redacts what comes back.
  // Its failure mode is closed, so a failing handler here denies rather than letting the call through.
  on('tool.call', ($, e, next) =>
    callTool($, e, async ev => {
      const agent = (ev as { agentId?: string }).agentId
      // Display bookkeeping stays inside its own try: a bug there must not deny a tool call or withhold its result.
      if (agent !== undefined) await update($, rows, list => (list.some(r => r.id === agent) ? touchRow(list, agent, ev.tool) : list)).catch(() => undefined)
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
      own.lastReplyAt = await $.clock.now()
      await reconcile($)
      await refresh($)
      if (e.usage) {
        const u = e.usage
        const window = (await read($, context))?.window ?? DEFAULT_WINDOW
        await update($, lastTurn, () => ({ input: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens, window }))
      }
    }
    await alertCheck($)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The engine's own fill figure, kept fresh on every measurement it raises.
  on('session.measure', async ($, e, next) => {
    await update($, context, () => e.context)
    await alertCheck($)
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
    const now = await $.clock.now()
    const est = prog ? estimateTimes({ items: prog.items, activeN: prog.active?.n ?? null, timing: (await read($, timing)) as Timing, now }) : null
    return drawBand($, e, {
      prog,
      title: (await read($, title)) || 'SPINE',
      agents,
      ctx,
      g: glyphsFor((await read($, barMode)) as BarMode),
      now,
      leftText: prog && est ? leftText(est, prog.done, prog.total) : null,
      nowText: est ? nowText(est) : null,
      ...glyphField('tick', await read($, tickGlyph)),
      ...glyphField('clock', await read($, clockGlyph)),
    })
  }).catch(($, e, next) => next(e))
}
