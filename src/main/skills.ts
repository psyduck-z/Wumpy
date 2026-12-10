/**
 * The skills folder: one skill per folder with a SKILL.md in it, as Claude
 * lays them out (or a single <name>.md, as Wumpy first did), the user's to
 * read, edit and delete like any other file. See @shared/skills for what a
 * skill is and when one is used, and @shared/builtinskills for the ones
 * Wumpy ships with.
 */
import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from './atomic'
import { BUILTIN_SKILLS, RETIRED_SKILLS } from '@shared/builtinskills'
import {
  MAX_SKILL_CHARS,
  activeSkills,
  parseSkill,
  skillFacts,
  skillTemperature,
  skillFile,
  skillName,
  type Skill,
  type SkillSummary
} from '@shared/skills'
import { extractName, keepSource, readTarget, REPLICA_MARK, REPLICA_PAGE, replicaName, replicaSkill, replicaWhy, sourceSection, starterSkill, type SavedFile } from '@shared/extract'
import type { Extracted, Posing } from './extract'

/** More than anyone writes by hand; a cap so a runaway loop cannot fill the facts. */
const MAX_SKILLS = 60

export interface ExtractResult {
  ok: boolean
  /** The browser it was fetched as, by name, when it was one. */
  as?: string
  why: string
  name: string
  folder: string
  title: string
  files: SavedFile[]
  excerpt: string
  /** Its code could not be had, so the model is to rebuild it: why not. */
  replica?: string
}

/** Which shipped skills have been put in the folder, and what each said then. */
const SHIPPED = '.builtin.json'

export const hash = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)

export class SkillStore {
  readonly dir = join(app.getPath('userData'), 'skills')
  private seeded = false

  /** The file a skill lives in: its folder's SKILL.md, or the older single file. */
  private fileOf(name: string): string | null {
    const folder = join(this.dir, name, 'SKILL.md')
    if (existsSync(folder)) return folder
    const flat = join(this.dir, `${name}.md`)
    return existsSync(flat) ? flat : null
  }

  private shipped(): Record<string, string> {
    try {
      return JSON.parse(readFileSync(join(this.dir, SHIPPED), 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }

  /**
   * Puts the shipped skills in the folder: once each, never over one of the
   * user's own, and never back after it was deleted. One still exactly as
   * shipped is brought up to date when the shipped text changes.
   */
  seed(): void {
    if (this.seeded) return
    this.seeded = true
    try {
      mkdirSync(this.dir, { recursive: true })
      const record = this.shipped()
      let changed = false
      for (const [name, text] of Object.entries(BUILTIN_SKILLS)) {
        const now = hash(text)
        const file = this.fileOf(name)
        if (!(name in record)) {
          /* Theirs already, by that name: theirs it stays. */
          if (!file) {
            mkdirSync(join(this.dir, name), { recursive: true })
            writeAtomic(join(this.dir, name, 'SKILL.md'), text)
            record[name] = now
          } else record[name] = 'theirs'
          changed = true
          continue
        }
        if (!file || record[name] === now || record[name] === 'theirs') continue
        /* Untouched since it was shipped: the new text replaces it. */
        if (hash(readFileSync(file, 'utf8')) === record[name]) {
          writeAtomic(file, text)
          record[name] = now
          changed = true
        }
      }
      /*
       * No longer shipped: "make them VERY specific and useful otherwise
       * they have no purpose". A copy still exactly as it was shipped goes,
       * folder and all; one they changed is theirs and stays. Either way it
       * leaves the record, so it is never put back. Sync sees the removal
       * and passes it on, like any skill deleted by hand.
       */
      for (const name of RETIRED_SKILLS) {
        if (!(name in record)) continue
        const file = this.fileOf(name)
        if (file && record[name] !== 'theirs' && hash(readFileSync(file, 'utf8')) === record[name]) {
          rmSync(file.endsWith(join(name, 'SKILL.md')) ? join(this.dir, name) : file, { recursive: true, force: true })
        }
        delete record[name]
        changed = true
      }
      if (changed) writeAtomic(join(this.dir, SHIPPED), JSON.stringify(record, null, 2))
    } catch {
      /* A folder that cannot be written is a folder without the shipped skills. */
    }
  }

  list(): Skill[] {
    this.seed()
    let entries: string[] = []
    try {
      entries = readdirSync(this.dir)
    } catch {
      return []
    }
    const out: Skill[] = []
    const seen = new Set<string>()
    for (const entry of entries.sort()) {
      if (entry.startsWith('.') || out.length >= MAX_SKILLS) continue
      const path = join(this.dir, entry)
      let file: string | null = null
      let fallback = entry
      try {
        if (statSync(path).isDirectory()) file = existsSync(join(path, 'SKILL.md')) ? join(path, 'SKILL.md') : null
        else if (entry.toLowerCase().endsWith('.md')) {
          file = path
          fallback = entry.replace(/\.md$/i, '')
        }
        if (!file) continue
        const s = parseSkill(fallback, readFileSync(file, 'utf8'))
        if (s.name && s.body && !seen.has(s.name)) {
          seen.add(s.name)
          out.push(s)
        }
      } catch {
        /* Unreadable is the same as absent: a skill is a convenience. */
      }
    }
    return out
  }

  /** One skill, by name, read fresh from its file. */
  get(name: string): Skill | null {
    const n = skillName(name)
    return this.list().find((s) => s.name === n) ?? null
  }

  /** What the panel needs for the command palette and /skills. */
  summaries(): SkillSummary[] {
    const record = this.shipped()
    return this.list().map((s) => {
      const file = this.fileOf(s.name)
      let builtin = false
      try {
        builtin = Boolean(file && record[s.name] && record[s.name] !== 'theirs' && hash(readFileSync(file, 'utf8')) === record[s.name])
      } catch {
        builtin = false
      }
      return {
        name: s.name,
        description: s.description,
        ...(s.argumentHint ? { argumentHint: s.argumentHint } : {}),
        ...(s.aliases?.length ? { aliases: s.aliases } : {}),
        command: s.command !== false,
        builtin
      }
    })
  }

  /** Makes or replaces one; an empty body removes it. */
  save(raw: { name: string; description?: string; triggers?: string[]; body: string; argumentHint?: string; aliases?: string[]; page?: string }): {
    ok: boolean
    why: string
    name: string
    did: 'saved' | 'replaced' | 'removed'
    /** Where a rebuild's page was saved, when this save brought one. */
    page?: string
  } {
    const name = skillName(raw?.name ?? '')
    if (!name) return { ok: false, why: 'A skill needs a name.', name: '', did: 'saved' }
    this.seed()
    const existing = this.fileOf(name)
    try {
      const body = (raw.body ?? '').trim()
      if (!body) {
        if (existing) rmSync(existing, { force: true })
        /* An extracted site's code goes with its skill. */
        rmSync(join(this.dir, name, 'source'), { recursive: true, force: true })
        /* Its folder too, when that was all that was in it. */
        const folder = join(this.dir, name)
        try {
          if (existsSync(folder) && readdirSync(folder).length === 0) rmSync(folder, { recursive: true, force: true })
        } catch {
          /* An empty folder left behind is harmless. */
        }
        return { ok: true, why: '', name, did: 'removed' }
      }
      if (body.length > MAX_SKILL_CHARS * 2) {
        return { ok: false, why: `That skill is too long to save (${body.length} characters).`, name, did: 'saved' }
      }
      if (!existing && this.list().length >= MAX_SKILLS) {
        return { ok: false, why: `There are already ${MAX_SKILLS} skills.`, name, did: 'saved' }
      }
      const triggers = (raw.triggers ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
      const page = this.keepPage(name, raw.page ?? '')
      const source = this.sourceOf(name)
      const text = skillFile({
        name,
        description: (raw.description ?? '').trim() || name.replace(/-/g, ' '),
        triggers: triggers.length ? triggers : [name.replace(/-/g, ' ')],
        body: source ? keepSource(body, source.folder, source.section) : body,
        ...(raw.argumentHint?.trim() ? { argumentHint: raw.argumentHint.trim() } : {}),
        ...(raw.aliases?.some((a) => a.trim()) ? { aliases: raw.aliases.map((a) => a.trim()).filter(Boolean).slice(0, 6) } : {})
      })
      /* New ones go in a folder of their own, as Claude lays them out. */
      const file = existing ?? join(this.dir, name, 'SKILL.md')
      mkdirSync(join(file, '..'), { recursive: true })
      writeAtomic(file, text)
      return { ok: true, why: '', name, did: existing ? 'replaced' : 'saved', ...(page ? { page } : {}) }
    } catch (err) {
      return { ok: false, why: `Could not save it: ${(err as Error)?.name ?? 'unknown error'}`, name, did: 'saved' }
    }
  }

  /**
   * A rebuild's page, from the answer that saved its skill: only for a
   * skill made as a rebuild (its mark is there), so a page in an answer
   * never lands in an ordinary skill. Later saves with a page replace it -
   * "make it closer to the real one" works on the same file.
   */
  private keepPage(name: string, page: string): string {
    const folder = join(this.dir, name, 'source')
    if (!page.trim() || !existsSync(join(folder, REPLICA_MARK))) return ''
    try {
      const file = join(folder, REPLICA_PAGE)
      writeAtomic(file, page.endsWith('\n') ? page : `${page}\n`)
      const files: SavedFile[] = [{ path: REPLICA_PAGE, bytes: Buffer.byteLength(page), from: 'rebuilt by Wumpy' }]
      writeAtomic(join(folder, '.files.json'), JSON.stringify({ files }, null, 2))
      return file
    } catch {
      return ''
    }
  }

  /**
   * A file:// link to a rebuilt page, as the chat's note gives it: the path
   * when it is exactly one (its folder marked as a rebuild), else ''.
   */
  rebuiltPage(url: string): string {
    if (!/^file:\/\//i.test(url)) return ''
    let path: string
    try {
      path = decodeURIComponent(new URL(url).pathname).replace(/^\/([a-z]:)/i, '$1')
    } catch {
      return ''
    }
    const m = /[\\/]([a-z0-9-]+)[\\/]source[\\/]index\.html$/i.exec(path)
    if (!m) return ''
    const file = join(this.dir, m[1], 'source', REPLICA_PAGE)
    const same = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
    return same(file, path) && existsSync(join(this.dir, m[1], 'source', REPLICA_MARK)) && existsSync(file) ? file : ''
  }

  /**
   * Starts a rebuild of something whose code cannot be had: its folder,
   * marked as a rebuild, and a starter skill saying so. The model writes
   * the page; keepPage saves it with the skill.
   */
  replica(where: string, asked: string, why: string): ExtractResult {
    const fail = (w: string): ExtractResult => ({ ok: false, why: w, name: '', folder: '', title: '', files: [], excerpt: '' })
    let name = replicaName(asked, where)
    if (!asked.trim()) {
      const base = name
      for (let i = 2; this.fileOf(name); i++) name = `${base.slice(0, 37)}-${i}`
    }
    if (!this.fileOf(name) && this.list().length >= MAX_SKILLS) return fail(`There are already ${MAX_SKILLS} skills.`)
    const folder = join(this.dir, name, 'source')
    try {
      /* Over an earlier extraction of the same name: the old code is not this. */
      if (existsSync(folder) && !existsSync(join(folder, REPLICA_MARK))) rmSync(folder, { recursive: true, force: true })
      mkdirSync(folder, { recursive: true })
      writeAtomic(join(folder, REPLICA_MARK), JSON.stringify({ where, why, at: Date.now() }, null, 2))
    } catch (err) {
      return fail(`Could not make its folder: ${(err as Error)?.name ?? 'unknown error'}`)
    }
    /* A rebuild already saved keeps its page and the skill the model wrote. */
    if (!existsSync(join(folder, REPLICA_PAGE)) || !this.fileOf(name)) {
      const saved = this.save(replicaSkill({ name, where, folder, why, when: new Date().toDateString() }))
      if (!saved.ok) return fail(saved.why)
    }
    return { ok: true, why: '', name, folder, title: where, files: [], excerpt: '', replica: why }
  }

  /** An extracted site's saved code, when this skill has some: where, and the section that lists it. */
  sourceOf(name: string): { folder: string; section: string } | null {
    const folder = join(this.dir, name, 'source')
    try {
      const { files } = JSON.parse(readFileSync(join(folder, '.files.json'), 'utf8')) as { files: SavedFile[] }
      return { folder, section: sourceSection(folder, files) }
    } catch {
      return null
    }
  }

  /**
   * A website's code, made into a skill: the code saved in the skill's own
   * folder, and a starter skill that says what it looks like and where the
   * code is - there at once, and still there if the model never improves it.
   * Named as asked; otherwise from the page, and never over another skill.
   */
  async extract(
    where: string,
    asked: string,
    cwd: string,
    /* main/extract.ts's extractSite, passed in: it needs Electron, and this does not. */
    fetchSite: (where: string, folder: string, cwd: string, as: Posing | null) => Promise<Extracted>,
    /* The browser to be served the page as, when one was asked for or the site has one. */
    as: Posing | null = null,
    /* Rebuild it without trying to fetch it: /replicate. */
    rebuild = false
  ): Promise<ExtractResult> {
    this.seed()
    /*
     * What has no code to fetch is rebuilt instead: a browser's own page
     * (chrome://dino), a site that will not hand its page over, a thing
     * described in words. A local file that is not there is a typo, and
     * says so - there is nothing to rebuild it from.
     */
    const target = readTarget(where)
    if (rebuild || !target || target.kind === 'internal') return this.replica(where, asked, replicaWhy(target, ''))
    const fail = (why: string): ExtractResult => ({ ok: false, why, name: '', folder: '', title: '', files: [], excerpt: '' })
    if (!asked.trim() && this.list().length >= MAX_SKILLS) return fail(`There are already ${MAX_SKILLS} skills.`)
    /* Fetched into a scratch folder first: the name can come from the page's title. */
    const scratch = join(this.dir, `.extracting-${Date.now().toString(36)}`)
    try {
      const got = await fetchSite(where, scratch, cwd, as)
      if (!got.ok) return target.kind === 'url' ? this.replica(where, asked, replicaWhy(target, got.why ?? '')) : fail(got.why ?? 'Could not extract it.')
      let name = extractName(asked, got.title, got.where)
      if (!asked.trim()) {
        const base = name
        for (let i = 2; this.fileOf(name); i++) name = `${base.slice(0, 37)}-${i}`
      }
      const folder = join(this.dir, name, 'source')
      rmSync(folder, { recursive: true, force: true })
      mkdirSync(join(this.dir, name), { recursive: true })
      renameSync(scratch, folder)
      const starter = starterSkill({ name, title: got.title, where: got.where, folder, files: got.files, design: got.design, when: new Date().toDateString(), ...(as ? { as: as.name } : {}) })
      const saved = this.save(starter)
      if (!saved.ok) return fail(saved.why)
      return { ok: true, why: '', name, folder, title: got.title, files: got.files, excerpt: got.excerpt, ...(as ? { as: as.name } : {}) }
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  /**
   * What sync sees: every skill's text, hash and last change - except the
   * shipped ones still as shipped, which every Wumpy has already, unless
   * `also` names them (the other side has its own version).
   */
  syncView(also: ReadonlySet<string> = new Set()): Record<string, { text: string; hash: string; at: number }> {
    const record = this.shipped()
    const out: Record<string, { text: string; hash: string; at: number }> = {}
    for (const s of this.list()) {
      const file = this.fileOf(s.name)
      if (!file) continue
      try {
        const text = readFileSync(file, 'utf8')
        const h = hash(text)
        const asShipped = Boolean(record[s.name] && record[s.name] !== 'theirs' && record[s.name] === h)
        /* As shipped, it only takes part when the other side has a version of it -
           and then as older than any edit, so it never overwrites one. */
        if (asShipped && !also.has(s.name)) continue
        out[s.name] = { text, hash: h, at: asShipped ? 0 : Math.round(statSync(file).mtimeMs) }
      } catch {
        /* Unreadable: not synced this time. */
      }
    }
    return out
  }

  /** A skill's whole file, as it came from another device. */
  put(name: string, text: string): boolean {
    const n = skillName(name)
    if (!n || n !== name || !text.trim() || text.length > MAX_SKILL_CHARS * 3) return false
    try {
      const file = this.fileOf(n) ?? join(this.dir, n, 'SKILL.md')
      mkdirSync(join(file, '..'), { recursive: true })
      writeAtomic(file, text)
      return true
    } catch {
      return false
    }
  }

  /** Removes one, as deleted on another device. */
  drop(name: string): boolean {
    return this.save({ name, body: '' }).ok
  }

  /** The lines for this turn's facts, from everything they have said in the chat. */
  forPrompt(said: readonly string[], lastReply = ''): string[] {
    return skillFacts(this.list(), said, this.dir, lastReply)
  }

  /** The skills one of whose words is in `text`: "grade my essay" is grade. */
  triggeredBy(text: string): string[] {
    return activeSkills(this.list(), [text]).map((s) => s.name)
  }

  /** A skill's own temperature, when one in use sets it. See skillTemperature. */
  temperatureFor(said: readonly string[]): number | undefined {
    return skillTemperature(this.list(), said)
  }
}
