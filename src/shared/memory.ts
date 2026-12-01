/**
 * How much of their memory (main/context.ts, context.md) goes out with each
 * turn: roughly 500 tokens at four characters each. Here, not in context.ts,
 * so Settings can show how near it is without importing Electron.
 */
export const MAX_CONTEXT_CHARS = 2000

/**
 * What the model is told about memory, on Windows and on Linux alike (the
 * Linux instructions used to say "you cannot save anything yourself", so on
 * the machine they use most Wumpy never offered to). Gated by
 * @shared/needs: sent on a turn that asks to keep something, states a
 * preference or corrects it - see STARTS in @shared/assistant.
 */
export const MEMORY_RULES: readonly string[] = [
  'ONE THING DOES PERSIST, AND IT IS THEIRS: MEMORY.',
  'A file sent every turn, in the facts above. To add a line, put',
  '<remember>one short fact about them</remember> in your reply; Wumpy saves',
  'and shows it, never reads it aloud. For: asked to remember, a lasting',
  'preference, or a correction ("don\'t mention the weather") - kept as a',
  'rule: "Never mention the weather to them." Never passwords or keys. A line',
  'now wrong: <forget>words from it</forget>. `/remember <thing>` is theirs too.'
]
