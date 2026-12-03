// State contract of the Spine display mod (hooks/display/). It observes Spine and changes none of its files.
// Self-contained on purpose: the plugin validator rejects imports in a contract. The shapes mirror hooks/display/model.ts.

declare module 'claude-code' {
  interface PluginState {
    spine: {
      progress: { total: number; done: number; percent: number; active: { n: number; name: string } | null } | null
      planName: string | null
      rows: { id: string; type: string; startedAt: number }[]
      sections: { progress: boolean; economy: boolean; monitor: boolean }
      tick: number
    }
  }
}
