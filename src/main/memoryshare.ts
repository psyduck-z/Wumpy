import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from './atomic'
import { marksBetween, mergeMemory, readMemory, shareMemory, type LineMarks } from '@shared/memorysync'

/** A line's hash: of its words, so a mark never holds the fact itself. */
export function lineHash(words: string): string {
  return createHash('sha256').update(`wumpy memory ${words}`).digest('hex')
}

/**
 * This device's half of sharing memory with the paired devices
 * (@shared/memorysync has the rules): when each line last came or went,
 * kept beside context.md, and another device's memory merged in.
 *
 * Changes are found by comparing the file with what it held last time it
 * was looked at, rather than by hooking every writer, so a line edited by
 * hand in Notepad counts the same as one Wumpy kept.
 */
export class MemoryShare {
  private marks: LineMarks = {}
  /** The file as it was last seen. */
  private last = ''
  private readonly file: string

  constructor(
    dir: string,
    private readonly notes: { read(): string; write(text: string): { ok: boolean }; path(): string }
  ) {
    this.file = join(dir, 'memory-shared.json')
    try {
      const o = JSON.parse(readFileSync(this.file, 'utf8')) as { marks?: LineMarks; last?: string }
      if (o?.marks && typeof o.marks === 'object' && typeof o.last === 'string') {
        this.marks = o.marks
        this.last = o.last
        return
      }
    } catch {
      /* The first time. */
    }
    /* What was kept before there was sharing, dated when the file last
       changed - so a line forgotten more recently on another device wins. */
    const path = notes.path()
    const at = existsSync(path) ? Math.round(statSync(path).mtimeMs) : Date.now()
    this.marks = marksBetween('', notes.read(), lineHash, at)
    this.last = notes.read()
    this.save()
  }

  private save(): void {
    try {
      writeAtomic(this.file, `${JSON.stringify({ marks: this.marks, last: this.last })}\n`)
    } catch {
      /* Next look tries again. */
    }
  }

  /** Marks what changed in the file since it was last seen: true when something did. */
  observe(): boolean {
    const now = this.notes.read()
    if (now === this.last) return false
    /* Later than every mark already seen for those lines, whatever the
       clock says: this edit was made after them. A forget stamped the same
       millisecond as the other device's "kept" lost the tie, and the fact
       came back (a file's mtime, which dates the first marks, can even read
       a little ahead of Date.now() on Windows). */
    const changed = marksBetween(this.last, now, lineHash, Date.now())
    for (const [h, m] of Object.entries(changed)) m.at = Math.max(m.at, (this.marks[h]?.at ?? 0) + 1)
    Object.assign(this.marks, changed)
    this.last = now
    this.save()
    return true
  }

  /** As the sync carries it; null when there is nothing to say, kept or taken out. */
  view(): { text: string; hash: string; at: number } | null {
    this.observe()
    if (!this.last.trim() && !Object.keys(this.marks).length) return null
    return shareMemory(this.last, this.marks, lineHash)
  }

  /** Another device's, merged in: false for something that is not memory; the lines it added and took out here. */
  take(text: string): { ok: boolean; added: string[]; removed: string[] } {
    const theirs = readMemory(text)
    if (!theirs) return { ok: false, added: [], removed: [] }
    this.observe()
    const m = mergeMemory(this.last, this.marks, theirs, lineHash)
    this.marks = m.marks
    if (m.added.length || m.removed.length) {
      if (!this.notes.write(m.text).ok) return { ok: false, added: [], removed: [] }
      this.last = this.notes.read()
    }
    this.save()
    return { ok: true, added: m.added, removed: m.removed }
  }
}
