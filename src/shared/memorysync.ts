/**
 * Memory between paired devices: "make memory sync". The notes file
 * (main/context.ts, context.md) - what they asked Wumpy to remember - on
 * every device, so a fact kept on the laptop is known on the desktop.
 *
 * Line by line, not the newer file winning: a fact remembered on one device
 * and a different one on another are both kept. A line taken out - by
 * `<forget>`, by Settings, or by hand in Notepad - is remembered by the hash
 * of its words, with when, so it goes from every device rather than coming
 * back from one that still has it; the newest word on each line wins, so a
 * fact remembered again later comes back everywhere. The same rule as API
 * keys (@shared/keysync).
 *
 * A line is known by its words: case, punctuation and the "- " in front do
 * not matter, as in ContextStore.add, so "- Likes tea" and "likes tea." are
 * one fact, kept once.
 *
 * Over Wi-Fi only, sealed (main/lansync.ts), never GitHub: these are facts
 * about them.
 *
 * Pure, for scripts/check-memorysync.mjs; the hash function is handed in.
 */

export const SHARED_MEMORY = '@memory'

export interface LineMark {
  at: number
  gone: boolean
}
export type LineMarks = Record<string, LineMark>

/** What travels: the lines in this device's order, and the last word on each. */
export interface SharedMemory {
  v: 1
  lines: string[]
  marks: LineMarks
}

/** Most lines taken in one sync, longest line, and the most marks kept. */
const MAX_LINES = 300
const MAX_LINE = 1000
const MAX_MARKS = 2000

/** A line's words, for knowing two spellings of one fact as one. Empty for a blank line. */
export function lineWords(line: string): string {
  return line
    .toLowerCase()
    .replace(/^[-*\s]+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The lines of a notes file that hold a fact. */
export function factLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => lineWords(l) !== '')
}

/** What changed between two notes files, as marks to record now. */
export function marksBetween(before: string, after: string, hash: (words: string) => string, now: number): LineMarks {
  const was = new Set(factLines(before).map(lineWords))
  const is = new Set(factLines(after).map(lineWords))
  const out: LineMarks = {}
  for (const w of was) if (!is.has(w)) out[hash(w)] = { at: now, gone: true }
  for (const w of is) if (!was.has(w)) out[hash(w)] = { at: now, gone: false }
  return out
}

/** The newest marks, at most MAX_MARKS: a removal older than every device's last sync has done its work. */
function trim(marks: LineMarks): LineMarks {
  const entries = Object.entries(marks)
  if (entries.length <= MAX_MARKS) return marks
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_MARKS))
}

/** As the sync carries it, and a hash that is the same whatever order the lines are in. */
export function shareMemory(text: string, marks: LineMarks, hash: (s: string) => string): { text: string; hash: string; at: number } {
  const lines = factLines(text)
  const kept = trim(marks)
  const body: SharedMemory = { v: 1, lines, marks: kept }
  const canonical = JSON.stringify([
    [...new Set(lines.map(lineWords))].sort(),
    Object.entries(kept)
      .map(([h, m]) => `${h}:${m.at}:${m.gone ? 1 : 0}`)
      .sort()
  ])
  const at = Math.max(0, ...Object.values(kept).map((m) => m.at))
  return { text: JSON.stringify(body), hash: hash(canonical).slice(0, 16), at }
}

/** What another device sent, keeping only well-formed lines and marks; null for something that is not memory. */
export function readMemory(text: string): SharedMemory | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const r = raw as { v?: unknown; lines?: unknown; marks?: unknown } | null
  if (!r || typeof r !== 'object' || r.v !== 1 || !Array.isArray(r.lines)) return null
  const lines = r.lines
    .filter((l): l is string => typeof l === 'string' && l.length <= MAX_LINE && !/[\n\r]/.test(l) && lineWords(l) !== '')
    .slice(0, MAX_LINES)
  const marks: LineMarks = {}
  if (r.marks && typeof r.marks === 'object') {
    for (const [h, mark] of Object.entries(r.marks as Record<string, unknown>)) {
      const m = mark as { at?: unknown; gone?: unknown } | null
      if (/^[0-9a-f]{64}$/.test(h) && m && Number.isFinite(m.at) && typeof m.gone === 'boolean') marks[h] = { at: Number(m.at), gone: m.gone }
    }
  }
  return { v: 1, lines, marks }
}

/**
 * The two merged: this device's file with the lines taken out elsewhere
 * removed and the lines only the other has added at the end. Lines are
 * written as they were (their "- ", their capitals); blank lines and
 * headings without a fact stay where they were.
 */
export function mergeMemory(
  mine: string,
  myMarks: LineMarks,
  theirs: SharedMemory,
  hash: (words: string) => string
): { text: string; marks: LineMarks; added: string[]; removed: string[] } {
  const marks: LineMarks = { ...myMarks }
  for (const [h, m] of Object.entries(theirs.marks)) if (!marks[h] || m.at > marks[h].at) marks[h] = m
  const gone = (words: string): boolean => marks[hash(words)]?.gone === true
  const out: string[] = []
  const have = new Set<string>()
  const removed: string[] = []
  for (const line of mine.split('\n').map((l) => l.replace(/\r$/, ''))) {
    const w = lineWords(line)
    if (w && gone(w)) {
      removed.push(line.replace(/^[-*\s]+/, '').trim())
      continue
    }
    if (w) have.add(w)
    out.push(line)
  }
  const added: string[] = []
  for (const line of theirs.lines) {
    const w = lineWords(line)
    if (!w || have.has(w) || gone(w)) continue
    have.add(w)
    /* A fact on a line of its own, as add() writes one. */
    while (out.length && out[out.length - 1].trim() === '') out.pop()
    out.push(line)
    added.push(line.replace(/^[-*\s]+/, '').trim())
  }
  const text = added.length || removed.length ? out.join('\n').trim() : mine.trim()
  return { text, marks: trim(marks), added, removed }
}

/** What a sync did to memory here, in words: 'remembered "likes tea"; forgot "lives in Leeds"'. */
export function memoryWords(added: readonly string[], removed: readonly string[]): string {
  const quote = (l: readonly string[]): string => {
    const shown = l.slice(0, 3).map((x) => `"${x.length > 60 ? `${x.slice(0, 57)}...` : x}"`)
    return l.length > 3 ? `${shown.join(', ')} and ${l.length - 3} more` : shown.join(', ')
  }
  return [added.length ? `remembered ${quote(added)}` : '', removed.length ? `forgot ${quote(removed)}` : ''].filter(Boolean).join('; ')
}
