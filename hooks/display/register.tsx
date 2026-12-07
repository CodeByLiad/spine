import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { callTool, loadSecrets, promptFailure, registerSecretTool, submitPrompt, toolFailure } from '../secret-box/register'
import {
  type ContextReading,
  type LastTurn,
  cacheLeft,
  contextView,
  formatCountdown,
  parseEconomy,
} from './economy'
import { classifyPrompt, stepEffort } from './effort'
import { EFFORT_RULES } from './effort-rules'
import {
  type BarMode,
  addRow,
  bar,
  clip,
  computeProgress,
  formatElapsed,
  glyphsFor,
  newestPlan,
  parseBarMode,
  parseDisplay,
  planLayout,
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
const barMode = atom({ plugin: 'spine', key: 'barMode' } as const, 'auto')
const tick = atom({ plugin: 'spine', key: 'tick' } as const, 0)
const economy = atom({ plugin: 'spine', key: 'economy' } as const, { dropEffort: true })
const context = atom({ plugin: 'spine', key: 'context' } as const, null)
const lastTurn = atom({ plugin: 'spine', key: 'lastTurn' } as const, null)
const lastResponseAt = atom({ plugin: 'spine', key: 'lastResponseAt' } as const, null)

type Dollar = EngineInterface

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

// The only timer: coarse, and alive only while a subagent row or a warm-cache countdown is showing.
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

// Keep the timer matched to what is on screen: agent rows, or a cache countdown that has not reached cold.
async function wake($: Dollar) {
  const count = (await read($, rows)).length
  const left = cacheLeft(await read($, lastResponseAt), await $.clock.now())
  syncTimer($, count > 0 || (left !== null && left > 0))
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
      await update($, rows, list => addRow(list, { id, type: e.subagentType, startedAt, desc: clip(e.description ?? '', 60) }))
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
        const at = await $.clock.now()
        await update($, lastResponseAt, () => at)
        await wake($)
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
    const now = await $.clock.now()
    const ctx = show.economy ? contextView(await read($, context), await read($, lastTurn)) : null
    const left = show.economy ? cacheLeft(await read($, lastResponseAt), now) : null
    const hasEcon = ctx !== null || left !== null
    if (prog === null && agents.length === 0 && !hasEcon) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const g = glyphsFor((await read($, barMode)) as BarMode)
    const layout = planLayout({ maxRows: e.props.maxRows, columns: e.props.bodyColumns, hasProg: prog !== null, agents: agents.length, econ: hasEcon, head: agents.length > 0 })
    const shown = agents.slice(0, layout.rows)
    const more = layout.more ? agents.length - shown.length : 0
    const est = ctx?.est ? ' est.' : ''

    if (layout.mode === 'compact') {
      const parts: string[] = []
      if (prog) parts.push(`${prog.done}/${prog.total} ${prog.percent}%`, prog.active ? `T${prog.active.n}` : `${g.done} done`)
      if (agents.length > 0) parts.push(`${g.run} ${agents.length} agent${agents.length === 1 ? '' : 's'}`)
      if (ctx) parts.push(`ctx ${ctx.percent}%${est}${ctx.hint ? ' /compact' : ''}`)
      return (
        <Text wrap="truncate-end" color="suggestion">
          {`${g.active} ${parts.join(' | ')}`}
        </Text>
      )
    }

    const width = Math.min(24, Math.max(8, e.props.bodyColumns - 40))
    const barText = prog ? bar(prog.done, prog.total, width, g) : ''
    const cut = barText.indexOf(g.empty)
    const filled = cut < 0 ? barText : barText.slice(0, cut)
    const rest = cut < 0 ? '' : barText.slice(cut)

    return (
      <Box
        flexDirection="column"
        {...(layout.mode === 'box' ? { borderStyle: 'round', borderColor: 'suggestion', paddingX: 1 } : {})}
      >
        {prog ? (
          <Box key="bar">
            <Text bold color="suggestion">{'PROGRESS '}</Text>
            <Text color="success">{filled}</Text>
            <Text dimColor>{rest}</Text>
            <Text>{` ${prog.done}/${prog.total} `}</Text>
            <Text bold>{`${prog.percent}%`}</Text>
          </Box>
        ) : null}
        {prog ? (
          prog.active ? (
            <Text key="active" color="warning" wrap="truncate-end">{`${g.active} Task ${prog.active.n}: ${prog.active.name}`}</Text>
          ) : (
            <Text key="active" color="success">{`${g.done} all tasks done`}</Text>
          )
        ) : null}
        {hasEcon ? (
          <Box key="economy">
            <Text bold color="suggestion">{'ECONOMY '}</Text>
            {ctx ? <Text color={ctx.hint ? 'warning' : undefined}>{`context ${ctx.percent}%${est}`}</Text> : null}
            {ctx?.hint ? <Text color="warning" bold>{'  consider /compact'}</Text> : null}
            {left !== null ? <Text dimColor>{`${ctx ? '  ' : ''}cache ${formatCountdown(left)} est.`}</Text> : null}
          </Box>
        ) : null}
        {agents.length > 0 ? (
          <Box key="agents">
            <Text bold color="suggestion">{'AGENTS '}</Text>
            <Text dimColor>{`${agents.length} running`}</Text>
          </Box>
        ) : null}
        {shown.map(r => (
          <Box key={r.id}>
            <Text color="warning">{`${g.run} `}</Text>
            <Text>{r.type}</Text>
            {r.desc ? <Text dimColor wrap="truncate-end">{` ${clip(r.desc, Math.max(10, e.props.bodyColumns - 52))}`}</Text> : null}
            {r.tools ? <Text dimColor>{` ${r.tools} tools${r.last ? ` (${r.last})` : ''}`}</Text> : null}
            <Text dimColor>{` ${formatElapsed(now - r.startedAt)}`}</Text>
          </Box>
        ))}
        {more > 0 ? <Text key="more" dimColor>{`+${more} more`}</Text> : null}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
