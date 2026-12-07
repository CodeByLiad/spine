// State contract of the Spine display mod (hooks/display/). It observes Spine and changes none of its files.
// Self-contained on purpose: the plugin validator rejects imports in a contract. The shapes mirror hooks/display/model.ts.

declare module 'claude-code' {
  interface PluginState {
    spine: {
      progress: { total: number; done: number; percent: number; active: { n: number; name: string } | null; items: { n: number; done: boolean }[] } | null
      planName: string | null
      rows: { id: string; type: string; startedAt: number; task?: number; desc?: string; tools?: number; last?: string }[]
      sections: { progress: boolean; economy: boolean; monitor: boolean }
      tick: number
      barMode: string
      tickGlyph: string | null
      clockGlyph: string | null
      title: string
      alerts: { memory: number | null; agentMin: number | null; replyMin: number | null }
      timing: { finishes: Record<number, number>; bases: Record<number, number>; seen: { n: number; at: number } | null }
      economy: { dropEffort: boolean }
      context: { percent?: number; tokens?: number; window: number } | null
      lastTurn: { input: number; window: number } | null
    }
  }
}
