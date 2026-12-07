// The band's colours: the "Clay" palette of band-final.html, as raw hex, no gradient. The mod API cannot tell a
// light theme from a dark one (no theme query exists), so one set is used everywhere.
export const PAL = {
  orange: '#D97757',
  pillDone: { bg: '#2d3a2a', fg: '#b8d8a8' },
  pillNow: { bg: '#D97757', fg: '#1c0b06' },
  pillNext: { bg: '#2a2622', fg: '#a39890' },
  joinDone: '#7c9a6e',
  joinNext: '#4a423a',
  text: '#f5efe6',
  sage: '#b8d8a8',
  peach: '#f4c7a1',
  muted: '#a39890',
  gaugeOff: '#3a332d',
} as const
