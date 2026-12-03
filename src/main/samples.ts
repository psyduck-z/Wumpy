/**
 * The samples saved for skills, in samples.json. See @shared/samples for what
 * they are and how a run chooses among them.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { writeAtomic } from './atomic'
import { MAX_SAMPLES_PER_SKILL, SAMPLE_KEEP_CHARS, pickSamples, samplesBlock, type Sample } from '@shared/samples'

export class SampleStore {
  private readonly file: string
  private list: Sample[]

  constructor(userData: string) {
    this.file = join(userData, 'samples.json')
    this.list = this.load()
  }

  all(skill?: string): Sample[] {
    return this.list.filter((s) => !skill || s.skill === skill)
  }

  /** Saved, or why not. Past MAX_SAMPLES_PER_SKILL the oldest for that skill goes. */
  add(skill: string, note: string, text: string, name?: string): Sample | { error: string } {
    const words = (text ?? '').replace(/\r\n/g, '\n').trim()
    if (!skill) return { error: 'Which skill is it for? `/sample grade A*` with the work attached.' }
    if (words.length < 20) return { error: 'There is nothing in it to keep: attach the file, or paste the text under the first line.' }
    const s: Sample = {
      id: randomUUID(),
      skill,
      note: (note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
      text: words.slice(0, SAMPLE_KEEP_CHARS),
      ...(name ? { name: name.slice(0, 120) } : {}),
      createdAt: Date.now()
    }
    this.list.push(s)
    const mine = this.list.filter((x) => x.skill === skill)
    if (mine.length > MAX_SAMPLES_PER_SKILL) {
      const drop = new Set(mine.slice(0, mine.length - MAX_SAMPLES_PER_SKILL).map((x) => x.id))
      this.list = this.list.filter((x) => !drop.has(x.id))
    }
    this.save()
    return s
  }

  /** The n-th for a skill, 1-based as listed, or all of them with 'all'. How many went. */
  remove(skill: string, which: string): number {
    const mine = this.all(skill)
    const gone =
      which === 'all' ? new Set(mine.map((s) => s.id)) : new Set(mine.filter((_, i) => String(i + 1) === which.trim()).map((s) => s.id))
    if (!gone.size) return 0
    this.list = this.list.filter((s) => !gone.has(s.id))
    this.save()
    return gone.size
  }

  /** The block for a run of `skill` on `args`; empty when there are none. */
  forRun(skill: string, args: string, they = false): string {
    return samplesBlock(pickSamples(this.list, skill, args), skill, they)
  }

  private load(): Sample[] {
    try {
      if (!existsSync(this.file)) return []
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      if (!Array.isArray(raw)) return []
      return raw.filter(
        (s): s is Sample =>
          !!s && typeof s === 'object' && typeof (s as Sample).skill === 'string' && typeof (s as Sample).text === 'string' && typeof (s as Sample).id === 'string'
      )
    } catch {
      return []
    }
  }

  private save(): void {
    try {
      writeAtomic(this.file, JSON.stringify(this.list, null, 1))
    } catch (err) {
      console.warn('[wumpy] could not save samples:', err)
    }
  }
}
