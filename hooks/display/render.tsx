// Draws the band: "Connected stepper" pills over a "callout" for the current task, in the Neon colours
// (band-designs-v4-modern.html). A short window gets the 3-line form, under 60 columns one line.
// It only reads the data it is handed.
import type { EngineInterface } from 'claude-code'

import { type Pill, TICK, chooseLayout, countByType, foldPills, groupAgents, memGauge, planTitle, shortType, typeColor, verbOf } from './band'
import type { ContextView } from './economy'
import { type Glyphs, type Progress, type Row, clip, formatElapsed } from './model'
import { PAL } from './palette'

export type BandData = {
  prog: Progress | null
  planName: string | null
  agents: readonly Row[]
  ctx: ContextView | null
  g: Glyphs
  now: number
  tick?: string
}

type Dollar = EngineInterface
type RenderEvent = Parameters<Dollar['ui']['resolve']>[0] & { props: { maxRows: number; bodyColumns: number } }

const PILL = { done: PAL.pillDone, now: PAL.pillNow, next: PAL.pillNext } as const
const GRADIENT = ['◆ S', 'P', 'I', 'N', 'E'] as const

export function drawBand($: Dollar, e: RenderEvent, d: BandData) {
  const { Text, Box } = $.ui.resolve(e)
  const { prog, agents, ctx, g, now } = d
  const isAscii = g.full === '#'
  const tick = isAscii ? g.done : (d.tick ?? TICK)
  const dot = isAscii ? g.run : '◐'
  const edge = isAscii ? '|' : '▍'
  // Separate rectangles, never merged blocks; a bare console keeps # and -.
  const cellOn = isAscii ? g.full : '▮'
  const cellOff = isAscii ? g.empty : '▯'
  const blank = (key: string) => <Text key={key}>{' '}</Text>
  // Every glyph the band draws that a bare console may lack: ascii swaps them; a chosen tick replaces the default.
  const swap = (text: string) => text.split(TICK).join(tick).split('▶').join(g.active)
  const cols = e.props.bodyColumns
  const activeN = prog?.active?.n ?? null
  const grouped = groupAgents(agents, activeN)
  const { mode: layout, top, mid } = chooseLayout({
    maxRows: e.props.maxRows,
    columns: cols,
    agentRows: grouped.shown.length,
    hasAlso: grouped.also.length > 0,
    hasProg: prog !== null,
  })

  const logo = (key: string) =>
    GRADIENT.map((part, i) => (
      <Text key={key + i} bold color={PAL.gradient[i]}>
        {part}
      </Text>
    ))

  const mem = (isShort: boolean) => {
    if (ctx === null) return null
    const gauge = memGauge(ctx.percent)
    const fill = gauge.isHot ? PAL.hot : PAL.violet
    return [
      <Text key="m0" color={PAL.muted}>{isShort ? 'MEM ' : 'memory '}</Text>,
      <Text key="m1" color={fill}>{cellOn.repeat(gauge.filled)}</Text>,
      <Text key="m2" color={PAL.gaugeOff}>{cellOff.repeat(gauge.cells - gauge.filled)}</Text>,
      <Text key="m3" color={gauge.isHot ? PAL.hot : PAL.white} bold={gauge.isHot}>{` ${ctx.percent}%`}</Text>,
      gauge.isHot ? <Text key="m4" color={PAL.hot} bold>{' — /compact soon'}</Text> : null,
    ]
  }
  const memWidth = ctx === null ? 0 : 7 + 10 + 1 + String(ctx.percent).length + 1 + (memGauge(ctx.percent).isHot ? 16 : 0)
  const count = prog ? `${prog.done}/${prog.total}` : ''
  const pct = prog ? `${prog.percent}%` : ''

  if (layout === 'line') {
    const parts: string[] = []
    if (prog) parts.push(`${count} ${pct}`, prog.active ? `${g.active} Task ${prog.active.n}` : `${tick} done`)
    if (ctx) parts.push(`mem ${ctx.percent}%${ctx.percent >= 70 ? ' /compact' : ''}`)
    if (agents.length > 0) parts.push(`${dot} ${agents.length} agent${agents.length === 1 ? '' : 's'}`)
    return (
      <Box flexDirection="column">
        {top ? blank('top') : null}
        <Text wrap="truncate-end" color={PAL.cyan}>
          {`◆ SPINE ${parts.join(' | ')}`}
        </Text>
      </Box>
    )
  }

  const nameText = clip(planTitle(d.planName), 24)

  if (layout === 'rich') {
    const items = prog?.items ?? []
    const isTrack = items.length * 4 + 7 + 1 + 14 <= cols
    const ratio = (prog?.done ?? 0) / Math.max(1, prog?.total ?? 1)
    const track = isTrack
      ? items.map(i => (
          <Text key={'s' + i.n}>
            <Text color={i.done ? PAL.joinDone : i.n === activeN ? PAL.hot : PAL.joinNext}>{'━━━'}</Text>
            {i.n === activeN ? <Text color={PAL.hot} bold>{swap(` ▶${i.n}`)}</Text> : null}
            {' '}
          </Text>
        ))
      : [
          <Text key="b1" color={PAL.joinDone}>{cellOn.repeat(Math.floor(ratio * 20))}</Text>,
          <Text key="b2" color={PAL.gaugeOff}>{cellOff.repeat(20 - Math.floor(ratio * 20))}</Text>,
          <Text key="b3" color={PAL.hot} bold>{prog?.active ? swap(` ▶${prog.active.n} `) : ' '}</Text>,
        ]
    const groups = countByType(agents)
    return (
      <Box flexDirection="column">
        {top ? blank('top') : null}
        <Text wrap="truncate-end">
          {logo('l')}
          <Text>{'  '}</Text>
          {track}
          <Text bold color={PAL.white}>{` ${count}`}</Text>
          <Text bold color={PAL.cyan}>{` ${pct}`}</Text>
        </Text>
        <Text wrap="truncate-end">
          <Text color={PAL.muted}>{'NOW  '}</Text>
          {prog?.active ? (
            <Text>
              <Text bold color={PAL.hot}>{`Task ${prog.active.n}`}</Text>
              <Text color={PAL.white}>{` ${prog.active.name}`}</Text>
            </Text>
          ) : (
            <Text color={PAL.pillDone.fg}>{swap(`${TICK} all tasks done`)}</Text>
          )}
        </Text>
        <Text wrap="truncate-end">
          {mem(true)}
          {agents.length > 0 ? (
            <Text>
              <Text color={PAL.muted}>{ctx ? '   AGENTS ' : 'AGENTS '}</Text>
              {groups.map(x => (
                <Text key={x.type}>
                  <Text color={typeColor(`spine-${x.type}`)}>{`${dot}${x.count} ${x.type}`}</Text>
                  {' '}
                </Text>
              ))}
            </Text>
          ) : null}
        </Text>
      </Box>
    )
  }

  // ---- connected stepper + callout ----
  const fixed = 7 + 2 + [...nameText].length + 3 + 2 + count.length + 1 + pct.length + (ctx ? 6 + memWidth : 0) + 1
  const pills: Pill[] = prog ? foldPills(prog.items, activeN, Math.max(0, cols - fixed)) : []
  const typeWidth = Math.max(0, ...grouped.shown.map(r => shortType(r.type).length))
  const bar = (key: string) => <Text key={key} color={PAL.bar}>{`${edge} `}</Text>

  return (
    <Box flexDirection="column">
      {top ? blank('top') : null}
      <Text wrap="truncate-end">
        {logo('l')}
        {nameText ? <Text color={PAL.plan}>{`  ${nameText}`}</Text> : null}
        {pills.length > 0 ? <Text>{'   '}</Text> : null}
        {pills.map((p, i) => (
          <Text key={p.label}>
            <Text backgroundColor={PILL[p.state].bg} color={PILL[p.state].fg} bold={p.state === 'now'}>
              {swap(` ${p.label} `)}
            </Text>
            {i < pills.length - 1 ? (
              p.state === 'done' ? <Text color={PAL.joinDone}>{'━━'}</Text> : <Text color={PAL.joinNext}>{'──'}</Text>
            ) : null}
          </Text>
        ))}
        {prog ? (
          <Text>
            <Text bold color={PAL.white}>{`   ${count}`}</Text>
            <Text bold color={PAL.cyan}>{` ${pct}`}</Text>
          </Text>
        ) : null}
        {ctx ? <Text>{'      '}</Text> : null}
        {mem(false)}
      </Text>
      {mid ? blank('mid') : null}
      {prog !== null || grouped.shown.length > 0 ? (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            {bar('b0')}
            {prog === null ? (
              <Text bold color={PAL.hot}>{`AGENTS  ${agents.length} running`}</Text>
            ) : prog.active ? (
              <Text>
                <Text bold color={PAL.hot}>{`NOW  Task ${prog.active.n}`}</Text>
                <Text color={PAL.sep}>{' · '}</Text>
                <Text color={PAL.white}>{prog.active.name}</Text>
              </Text>
            ) : (
              <Text bold color={PAL.pillDone.fg}>{swap(`${TICK} all tasks done`)}</Text>
            )}
          </Text>
          {grouped.shown.map(r => (
            <Text key={r.id} wrap="truncate-end">
              {bar('b' + r.id)}
              <Text color={typeColor(r.type)}>{`${dot} `}</Text>
              <Text color={PAL.white}>{shortType(r.type).padEnd(typeWidth)}</Text>
              <Text color={PAL.muted}>{`  ${verbOf(r.type)}${r.tools ? ` · ${r.last ?? 'tool'} ×${r.tools}` : ''}  `}</Text>
              <Text color={PAL.cyan}>{formatElapsed(now - r.startedAt)}</Text>
            </Text>
          ))}
          {grouped.also.length > 0 ? (
            <Text wrap="truncate-end">
              {bar('balso')}
              <Text color={PAL.muted}>{'also running: '}</Text>
              {grouped.also.map((x, i) => (
                <Text key={x.type} color={PAL.muted}>{`${i > 0 ? ' · ' : ''}${x.count} ${x.type}`}</Text>
              ))}
              <Text color={PAL.muted}>{' · /tasks to see all'}</Text>
            </Text>
          ) : null}
        </Box>
      ) : null}
    </Box>
  )
}
