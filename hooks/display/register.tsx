import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  type BarMode,
  addRow,
  bar,
  computeProgress,
  formatElapsed,
  isAsciiEnv,
  newestPlan,
  parseBarMode,
  parseDisplay,
  pickGlyphs,
  planLayout,
  removeRow,
} from './model'

const PLANS_DIR = 'docs/spine/plans'
const LEDGER = '.spine/progress.md'
const DISPLAY = '.spine/display.md'
const TICK_MS = 5000
const WATCHED_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'Bash'])
const WATCHED_PATH = /(^|[\\/])(docs[\\/]spine[\\/]plans[\\/]|\.spine[\\/](progress|display)\.md$)/

const progress = atom({ plugin: 'spine', key: 'progress' } as const, null)
const planName = atom({ plugin: 'spine', key: 'planName' } as const, null)
const rows = atom({ plugin: 'spine', key: 'rows' } as const, [])
const sections = atom({ plugin: 'spine', key: 'sections' } as const, { progress: true, economy: true, monitor: true })
const barMode = atom({ plugin: 'spine', key: 'barMode' } as const, 'auto')
const tick = atom({ plugin: 'spine', key: 'tick' } as const, 0)

type Dollar = EngineInterface

// Module-level state: the host keeps the atoms; these are only the mod's own bookkeeping.
const own = {
  signature: '',
  isBusy: false,
  isAgain: false,
  timer: null as { cancel: () => void } | null,
  env: null as { wt?: string; term?: string; lang?: string } | null,
}

// Read once, on first need: a session that never fired session.start (resume, late mod load) still gets the real env.
async function loadEnv($: Dollar) {
  if (own.env !== null) return own.env
  try {
    own.env = {
      wt: await $.env.get('WT_SESSION'),
      term: await $.env.get('TERM_PROGRAM'),
      lang: (await $.env.get('LC_ALL')) ?? (await $.env.get('LANG')),
    }
    return own.env
  } catch {
    // env unreadable: draw for now with no hints and try again next render
    return {}
  }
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
function syncTimer($: Dollar, count: number) {
  if (count > 0 && own.timer === null) {
    own.timer = $.clock.every(TICK_MS, () => {
      void update($, tick, n => n + 1)
    })
  } else if (count === 0 && own.timer !== null) {
    own.timer.cancel()
    own.timer = null
  }
}

// Drop rows the engine no longer lists as live (an aborted agent that never completed).
async function reconcile($: Dollar) {
  const current = await read($, rows)
  if (current.length === 0) return
  const live = new Set((await $.agent.list()).filter(a => a.status === 'running' || a.status === 'pending').map(a => a.id))
  const now = await $.clock.now()
  const kept = current.filter(r => live.has(r.id) || now - r.startedAt < 5000)
  if (kept.length !== current.length) syncTimer($, (await update($, rows, () => kept)).length)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await loadEnv($)
    await refresh($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    await refresh($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    const path = (e as { file_path?: string }).file_path
    if (WATCHED_TOOLS.has(e.tool) && (path === undefined || WATCHED_PATH.test(path))) await refresh($)
    return ran
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    const id = 'agentId' in spawned ? spawned.agentId : undefined
    if (id) {
      const startedAt = await $.clock.now()
      syncTimer($, (await update($, rows, list => addRow(list, { id, type: e.subagentType, startedAt }))).length)
    }
    return spawned
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      syncTimer($, (await update($, rows, list => removeRow(list, e.agentId as string))).length)
    } else {
      await reconcile($)
      await refresh($)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    if (!(await read($, sections)).progress) return next(e)
    const prog = await read($, progress)
    const agents = await read($, rows)
    await read($, tick)
    if (prog === null && agents.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const g = pickGlyphs(isAsciiEnv({ surface: e.surface, ...(await loadEnv($)) }, (await read($, barMode)) as BarMode))
    const now = await $.clock.now()
    const layout = planLayout({ maxRows: e.props.maxRows, columns: e.props.bodyColumns, hasProg: prog !== null, agents: agents.length })
    const shown = agents.slice(0, layout.rows)
    const more = layout.more ? agents.length - shown.length : 0

    if (layout.mode === 'compact') {
      const parts: string[] = []
      if (prog) parts.push(`${prog.done}/${prog.total} ${prog.percent}%`, prog.active ? `T${prog.active.n}` : `${g.done} done`)
      if (agents.length > 0) parts.push(`${g.run} ${agents.length} agent${agents.length === 1 ? '' : 's'}`)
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
        {shown.map(r => (
          <Box key={r.id}>
            <Text color="warning">{`${g.run} `}</Text>
            <Text>{r.type}</Text>
            <Text dimColor>{` ${formatElapsed(now - r.startedAt)}`}</Text>
          </Box>
        ))}
        {more > 0 ? <Text key="more" dimColor>{`+${more} more`}</Text> : null}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
