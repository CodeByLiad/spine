// Draws the band: "Stepper + live card" (variant 3), the 3-line "Compact rich" (variant 4) when the window is short,
// and the one-line form under 60 columns. It only reads the data it is handed.
import type { EngineInterface } from 'claude-code'

import { type Pill, TICK, chooseLayout, countByType, foldPills, groupAgents, memGauge, planTitle, shortType, stripTask, typeColor } from './band'
import type { ContextView } from './economy'
import { PAL } from './palette'
import { type Glyphs, type Progress, type Row, clip, formatElapsed } from './model'

export type BandData = {
  prog: Progress | null
  planName: string | null
  agents: readonly Row[]
  ctx: ContextView | null
  g: Glyphs
  now: number
}

type Dollar = EngineInterface
type RenderEvent = Parameters<Dollar['ui']['resolve']>[0] & { props: { maxRows: number; bodyColumns: number } }

const PILL = { done: PAL.pillDone, now: PAL.pillNow, next: PAL.pillNext } as const
const DOT_GAP = 2

// Every glyph the band draws that bar: ascii swaps for a console that cannot draw the Unicode ones.
const swap = (text: string, g: Glyphs) => text.replace(new RegExp(TICK, 'g'), g.done).replace(/▶/g, g.active)

export function drawBand($: Dollar, e: RenderEvent, d: BandData) {
  const { Text, Box } = $.ui.resolve(e)
  const { prog, agents, ctx, g, now } = d
  const cols = e.props.bodyColumns
  const activeN = prog?.active?.n ?? null
  const grouped = groupAgents(agents, activeN)
  const layout = chooseLayout({
    maxRows: e.props.maxRows,
    columns: cols,
    agentRows: grouped.shown.length,
    hasAlso: grouped.also.length > 0,
    hasProg: prog !== null,
  })

  const mem = (isShort: boolean) => {
    if (ctx === null) return null
    const gauge = memGauge(ctx.percent)
    const fill = gauge.isHot ? PAL.amber : PAL.violet
    return [
      <Text key="m0" dimColor>{isShort ? 'MEM ' : 'memory '}</Text>,
      <Text key="m1" color={fill}>{g.full.repeat(gauge.filled)}</Text>,
      <Text key="m2" color={PAL.faint}>{g.full.repeat(gauge.cells - gauge.filled)}</Text>,
      <Text key="m3" color={gauge.isHot ? PAL.amber : PAL.white} bold={gauge.isHot}>{` ${ctx.percent}%`}</Text>,
      gauge.isHot ? <Text key="m4" color={PAL.amber} bold>{' — /compact soon'}</Text> : null,
    ]
  }
  const memWidth = ctx === null ? 0 : 7 + 10 + 1 + String(ctx.percent).length + 1 + (memGauge(ctx.percent).isHot ? 16 : 0)
  const count = prog ? `${prog.done}/${prog.total}` : ''
  const pct = prog ? `${prog.percent}%` : ''

  if (layout === 'line') {
    const parts: string[] = []
    if (prog) parts.push(`${count} ${pct}`, prog.active ? `${g.active} Task ${prog.active.n}` : `${g.done} done`)
    if (ctx) parts.push(`mem ${ctx.percent}%${ctx.percent >= 70 ? ' /compact' : ''}`)
    if (agents.length > 0) parts.push(`${g.run} ${agents.length} agent${agents.length === 1 ? '' : 's'}`)
    return (
      <Text wrap="truncate-end" color={PAL.blue}>
        {`◆ SPINE ${parts.join(' | ')}`}
      </Text>
    )
  }

  const title = planTitle(d.planName)
  const nameText = clip(title, 24)

  if (layout === 'rich') {
    const items = prog?.items ?? []
    const segs = items.length * 4 + 7 + 1 + 14
    const isTrack = segs <= cols
    const track = isTrack
      ? items.map(i => (
          <Text key={'s' + i.n}>
            <Text color={i.done ? PAL.green : i.n === activeN ? PAL.amber : PAL.faint}>{'━━━'}</Text>
            {i.n === activeN ? <Text color={PAL.amber} bold>{swap(` ▶${i.n}`, g)}</Text> : null}
            {' '}
          </Text>
        ))
      : [
          <Text key="b1" color={PAL.green}>{g.full.repeat(Math.floor(((prog?.done ?? 0) / Math.max(1, prog?.total ?? 1)) * 20))}</Text>,
          <Text key="b2" dimColor>{g.empty.repeat(20 - Math.floor(((prog?.done ?? 0) / Math.max(1, prog?.total ?? 1)) * 20))}</Text>,
          <Text key="b3" color={PAL.amber} bold>{prog?.active ? swap(` ▶${prog.active.n} `, g) : ' '}</Text>,
        ]
    const groups = countByType(agents)
    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text bold color={PAL.blue}>{'◆ SPINE  '}</Text>
          {track}
          <Text bold color={PAL.white}>{` ${count}`}</Text>
          <Text bold color={PAL.green}>{` ${pct}`}</Text>
        </Text>
        <Text wrap="truncate-end">
          <Text dimColor>{'NOW  '}</Text>
          {prog?.active ? (
            <Text>
              <Text bold color={PAL.amber}>{`Task ${prog.active.n}`}</Text>
              <Text>{` ${prog.active.name}`}</Text>
            </Text>
          ) : (
            <Text color={PAL.green}>{swap(`${TICK} all tasks done`, g)}</Text>
          )}
        </Text>
        <Text wrap="truncate-end">
          {mem(true)}
          {agents.length > 0 ? (
            <Text>
              <Text dimColor>{ctx ? '   AGENTS ' : 'AGENTS '}</Text>
              {groups.map(x => (
                <Text key={x.type}>
                  <Text color={typeColor(`spine-${x.type}`)}>{`${g.run}${x.count} ${x.type}`}</Text>
                  {' '}
                </Text>
              ))}
            </Text>
          ) : null}
        </Text>
      </Box>
    )
  }

  // ---- card ----
  const fixed = 7 + 2 + [...nameText].length + 2 + 2 + count.length + 1 + pct.length + (ctx ? 4 + memWidth : 0) + 1
  const pills: Pill[] = prog ? foldPills(prog.items, activeN, Math.max(0, cols - fixed)) : []
  const typeWidth = Math.max(0, ...grouped.shown.map(r => shortType(r.type).length))
  const descWidth = Math.max(10, cols - 4 - 2 - typeWidth - 2 - 18 - 8)
  const borderColor = prog === null ? PAL.blue : prog.active ? PAL.cardBorder : PAL.green

  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text bold color={PAL.blue}>{'◆ SPINE'}</Text>
        {nameText ? <Text>{`  ${nameText}`}</Text> : null}
        {pills.length > 0 ? <Text>{' '.repeat(DOT_GAP)}</Text> : null}
        {pills.map(p => (
          <Text key={p.label} backgroundColor={PILL[p.state].bg} color={PILL[p.state].fg} bold={p.state === 'now'}>
            {swap(` ${p.label} `, g)}
          </Text>
        ))}
        {prog ? (
          <Text>
            <Text bold color={PAL.white}>{`  ${count}`}</Text>
            <Text bold color={PAL.green}>{` ${pct}`}</Text>
          </Text>
        ) : null}
        {ctx ? <Text>{'    '}</Text> : null}
        {mem(false)}
      </Text>
      {prog !== null || grouped.shown.length > 0 ? (
        <Box flexDirection="column" borderStyle="round" borderColor={borderColor} paddingX={1}>
          {prog === null ? (
            <Text bold color={PAL.blue}>{`AGENTS  ${agents.length} running`}</Text>
          ) : prog.active ? (
            <Text bold color={PAL.amber} wrap="truncate-end">{swap(`▶ NOW  Task ${prog.active.n} · ${prog.active.name}`, g)}</Text>
          ) : (
            <Text bold color={PAL.green}>{swap(`${TICK} all tasks done`, g)}</Text>
          )}
          {grouped.shown.map(r => {
            const doing = clip(stripTask(r.desc ?? ''), descWidth) || 'working'
            return (
              <Text key={r.id} wrap="truncate-end">
                <Text color={typeColor(r.type)}>{`${g.run} `}</Text>
                <Text>{shortType(r.type).padEnd(typeWidth)}</Text>
                <Text dimColor>{`  ${doing}${r.tools ? ` · ${r.last ?? 'tool'} ×${r.tools}` : ''}  `}</Text>
                <Text bold color={PAL.white}>{formatElapsed(now - r.startedAt)}</Text>
              </Text>
            )
          })}
          {grouped.also.length > 0 ? (
            <Text wrap="truncate-end">
              <Text dimColor>{'also running: '}</Text>
              {grouped.also.map((x, i) => (
                <Text key={x.type}>
                  {i > 0 ? <Text dimColor>{' · '}</Text> : null}
                  <Text color={typeColor(`spine-${x.type}`)}>{`${x.count} ${x.type}`}</Text>
                </Text>
              ))}
              <Text dimColor>{' · /tasks to see all'}</Text>
            </Text>
          ) : null}
        </Box>
      ) : null}
    </Box>
  )
}
