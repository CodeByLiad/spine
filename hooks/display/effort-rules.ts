// Data only: the word lists and threshold of the simple-prompt classifier. Edit here; effort.ts holds the logic.
// (A .json file cannot be loaded by a mod: only .ts/.tsx/.js module files are.)
export const EFFORT_RULES = {
  maxChars: 120,
  mechanicalStarts: ['rename', 'move', 'delete', 'what is', 'show'],
  shortReplies: ['ok', 'okay', 'yes', 'no', 'y', 'n', 'yep', 'nope', 'thanks', 'thank you', 'continue', 'go on', 'go ahead', 'sure', 'done', 'next'],
  skipWords: [
    'design', 'redesign', 'architect', 'architecture', 'debug', 'bug', 'error', 'exception', 'crash', 'broken',
    'fails', 'failing', 'failure', 'why', 'review', 'audit', 'refactor', 'investigate', 'security', 'optimize',
    'root cause', 'stack trace', 'plan',
  ],
}
