// Draws the band: "Connected stepper" pills over a "callout" for the current task, in the Clay colours
// (band-final.html). A short window gets the 3-line form, under 60 columns one line.
// It only reads the data it is handed.
import type { EngineInterface } from 'claude-code'

import { type Pill, TICK, chooseLayout, countByType, foldPills, groupAgents, memGauge, shortType, typeColor, verbOf } from './band'
import type { ContextView } from './economy'
import { type Glyphs, type Progress, type Row, clip, formatElapsed } from './model'
import { PAL } from './palette'

export type BandData = {
  prog: Progress | null
  title: string
  agents: readonly Row[]
  ctx: ContextView | null
  g: Glyphs
  now: number
  leftText: string | null
  nowText: string | null
  tick?: string
  clock?: string
}

type Dollar = EngineInterface
type RenderEvent = Parameters<Dollar['ui']['resolve']>[0] & { props: { maxRows: number; bodyColumns: number } }

const PILL = { done: PAL.pillDone, now: PAL.pillNow, next: PAL.pillNext } as const
const CLOCK = '◷'
const MIN_NAME = 8

export function drawBand($: Dollar, e: RenderEvent, d: BandData) {
  const { Text, Box } = $.ui.resolve(e)
  const { prog, agents, ctx, g, now } = d
  const isAscii = g.full === '#'
  const tick = isAscii ? g.done : (d.tick ?? TICK)
  const clock = isAscii ? '~' : (d.clock ?? CLOCK)
  const dot = isAscii ? g.run : '◐'
  const edge = isAscii ? '|' : '▍'
  // Separate rectangles, never merged blocks; a bare console keeps # and -.
  const cellOn = isAscii ? g.full : '▮'
  const cellOff = isAscii ? g.empty : '▯'
  const blank = (key: string) => <Text key={key}>{' '}</Text>
  const arrow = (text: string) => text.split('▶').join(g.active)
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

  const mem = (isShort: boolean) => {
    if (ctx === null) return null
    const gauge = memGauge(ctx.percent)
    const fill = gauge.isHot ? PAL.orange : PAL.peach
    return [
      <Text key="m0" color={PAL.muted}>{isShort ? 'MEM ' : 'memory '}</Text>,
      <Text key="m1" color={fill}>{cellOn.repeat(gauge.filled)}</Text>,
      <Text key="m2" color={PAL.gaugeOff}>{cellOff.repeat(gauge.cells - gauge.filled)}</Text>,
      <Text key="m3" color={gauge.isHot ? PAL.orange : PAL.text} bold={gauge.isHot}>{` ${ctx.percent}%`}</Text>,
      gauge.isHot ? <Text key="m4" color={PAL.orange} bold>{' — /compact soon'}</Text> : null,
    ]
  }
  const memWidth = ctx === null ? 0 : 7 + 10 + 1 + String(ctx.percent).length + 1 + (memGauge(ctx.percent).isHot ? 16 : 0)
  const count = prog ? `${prog.done}/${prog.total}` : ''
  const pct = prog ? `${prog.percent}%` : ''
  // "estimate after task 1" and "no estimate yet" are not estimates: muted, not cream.
  const isGuessing = d.leftText !== null && /^(estimate|no estimate)/.test(d.leftText)

  if (layout === 'line') {
    const parts: string[] = []
    if (prog) parts.push(`${count} ${pct}`, prog.active ? `${g.active} Task ${prog.active.n}` : `${tick} done`)
    if (ctx) parts.push(`mem ${ctx.percent}%${ctx.percent >= 70 ? ' /compact' : ''}`)
    if (agents.length > 0) parts.push(`${dot} ${agents.length} agent${agents.length === 1 ? '' : 's'}`)
    return (
      <Box flexDirection="column">
        {top ? blank('top') : null}
        <Text wrap="truncate-end" color={PAL.orange}>
          {`◆ ${d.title} ${parts.join(' | ')}`}
        </Text>
      </Box>
    )
  }

  if (layout === 'rich') {
    const items = prog?.items ?? []
    const isTrack = items.length * 4 + 2 + d.title.length + 14 <= cols
    const ratio = (prog?.done ?? 0) / Math.max(1, prog?.total ?? 1)
    const track = isTrack
      ? items.map(i => (
          <Text key={'s' + i.n}>
            <Text color={i.done ? PAL.joinDone : i.n === activeN ? PAL.orange : PAL.joinNext}>{'━━━'}</Text>
            {i.n === activeN ? <Text color={PAL.orange} bold>{arrow(` ▶ ${i.n}`)}</Text> : null}
            {' '}
          </Text>
        ))
      : [
          <Text key="b1" color={PAL.joinDone}>{cellOn.repeat(Math.floor(ratio * 20))}</Text>,
          <Text key="b2" color={PAL.gaugeOff}>{cellOff.repeat(20 - Math.floor(ratio * 20))}</Text>,
          <Text key="b3" color={PAL.orange} bold>{prog?.active ? arrow(` ▶ ${prog.active.n} `) : ' '}</Text>,
        ]
    const groups = countByType(agents)
    return (
      <Box flexDirection="column">
        {top ? blank('top') : null}
        <Text wrap="truncate-end">
          <Text bold color={PAL.orange}>{`◆ ${d.title}  `}</Text>
          {track}
          <Text bold color={PAL.text}>{` ${count}`}</Text>
          <Text bold color={PAL.sage}>{` ${pct}`}</Text>
        </Text>
        <Text wrap="truncate-end">
          <Text color={PAL.muted}>{'NOW  '}</Text>
          {prog?.active ? (
            <Text>
              <Text bold color={PAL.orange}>{`Task ${prog.active.n}`}</Text>
              <Text color={PAL.text}>{` ${prog.active.name}`}</Text>
              {d.nowText ? <Text color={PAL.muted}>{`  ${d.nowText}`}</Text> : null}
            </Text>
          ) : (
            <Text color={PAL.sage}>{`${tick} all tasks done`}</Text>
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
  const titleText = `◆ ${d.title}`
  const estimateWidth = d.leftText ? 6 + 2 + [...d.leftText].length : 0
  const fixed = [...titleText].length + 3 + (prog ? 3 + count.length + 1 + pct.length : 0) + estimateWidth + (ctx ? 6 + memWidth : 0) + 1
  const pills: Pill[] = prog ? foldPills(prog.items, activeN, Math.max(0, cols - fixed)) : []
  const typeWidth = Math.max(0, ...grouped.shown.map(r => shortType(r.type).length))
  const bar = (key: string) => <Text key={key} color={PAL.orange}>{`${edge} `}</Text>

  // One pill: a padding cell, the bold tick (done pills), then the rest of the label and a padding cell.
  const pillNode = (p: Pill) => {
    const hasTick = p.label.startsWith(TICK)
    return (
      <Text key={p.label} backgroundColor={PILL[p.state].bg} color={PILL[p.state].fg} bold={p.state === 'now'}>
        {' '}
        {hasTick ? <Text bold>{tick}</Text> : null}
        {hasTick ? `${p.label.slice(TICK.length)} ` : `${arrow(p.label)} `}
      </Text>
    )
  }

  const nowLine = () => {
    if (prog === null) return <Text bold color={PAL.orange}>{`AGENTS  ${agents.length} running`}</Text>
    if (!prog.active) return <Text bold color={PAL.sage}>{`${tick} all tasks done`}</Text>
    const head = `NOW  Task ${prog.active.n}`
    const status = d.nowText
    const room = cols - 2 - head.length - 3
    const withStatus = status !== null && room - status.length - 3 >= MIN_NAME
    const name = clip(prog.active.name, Math.max(MIN_NAME, withStatus ? room - status.length - 3 : room))
    const pad = withStatus ? Math.max(2, room - [...name].length - status.length) : 0
    return (
      <Text>
        <Text bold color={PAL.orange}>{head}</Text>
        <Text color={PAL.muted}>{' · '}</Text>
        <Text color={PAL.text}>{name}</Text>
        {withStatus ? <Text>{' '.repeat(pad)}</Text> : null}
        {withStatus ? <Text color={PAL.muted}>{status}</Text> : null}
      </Text>
    )
  }

  return (
    <Box flexDirection="column">
      {top ? blank('top') : null}
      <Text wrap="truncate-end">
        <Text bold color={PAL.orange}>{titleText}</Text>
        {pills.length > 0 ? <Text>{'   '}</Text> : null}
        {pills.map((p, i) => (
          <Text key={p.label}>
            {pillNode(p)}
            {i < pills.length - 1 ? (
              p.state === 'done' ? <Text color={PAL.joinDone}>{'━━'}</Text> : <Text color={PAL.joinNext}>{'──'}</Text>
            ) : null}
          </Text>
        ))}
        {prog ? (
          <Text>
            <Text bold color={PAL.text}>{`   ${count}`}</Text>
            <Text bold color={PAL.sage}>{` ${pct}`}</Text>
          </Text>
        ) : null}
        {d.leftText ? (
          <Text>
            <Text color={PAL.muted}>{'   ·  '}</Text>
            <Text color={PAL.orange}>{`${clock} `}</Text>
            <Text color={isGuessing ? PAL.muted : PAL.text}>{d.leftText}</Text>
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
            {nowLine()}
          </Text>
          {grouped.shown.map(r => (
            <Text key={r.id} wrap="truncate-end">
              {bar('b' + r.id)}
              <Text color={typeColor(r.type)}>{`${dot} `}</Text>
              <Text color={PAL.text}>{shortType(r.type).padEnd(typeWidth)}</Text>
              <Text color={PAL.muted}>{`  ${verbOf(r.type)}${r.tools ? ` · ${r.last ?? 'tool'} ×${r.tools}` : ''}  `}</Text>
              <Text color={PAL.sage}>{formatElapsed(now - r.startedAt)}</Text>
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
