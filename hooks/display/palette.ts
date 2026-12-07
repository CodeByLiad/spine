// The band's colours, as raw hex from the approved preview (band-designs-v3-segments.html). The mod API cannot tell a
// light theme from a dark one (no theme query exists), so one set is used everywhere.
export const PAL = {
  pillDone: { bg: '#0e6b0a', fg: '#e9ffe6' },
  pillNow: { bg: '#c19c00', fg: '#0c0c0c' },
  pillNext: { bg: '#262626', fg: '#9a9a9a' },
  blue: '#3b78ff',
  green: '#16c60c',
  amber: '#e5a50a',
  cardBorder: '#c19c00',
  violet: '#8a7cff',
  faint: '#2c2c2c',
  white: '#f2f2f2',
  cyan: '#61d6d6',
  pink: '#e08ad8',
  red: '#e0705a',
} as const
