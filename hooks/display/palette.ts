// The band's colours: the "Neon" palette of band-designs-v4-modern.html, as raw hex. The mod API cannot tell a
// light theme from a dark one (no theme query exists), so one set is used everywhere.
export const PAL = {
  gradient: ['#5ee7ff', '#7cc8ff', '#9aa8ff', '#b48cff', '#cf70ff'],
  plan: '#b9b4d6',
  pillDone: { bg: '#0f4a4f', fg: '#7ff0e6' },
  pillNow: { bg: '#ff3d9a', fg: '#14000a' },
  pillNext: { bg: '#24203a', fg: '#7d79a0' },
  joinDone: '#2fb8d4',
  joinNext: '#3a3560',
  bar: '#2fb8d4',
  white: '#f2f2f2',
  cyan: '#5ee7ff',
  muted: '#8d88aa',
  violet: '#b48cff',
  purple: '#cf70ff',
  hot: '#ff3d9a',
  dusk: '#24203a',
  gaugeOff: '#3a3560',
  sep: '#7d79a0',
} as const
