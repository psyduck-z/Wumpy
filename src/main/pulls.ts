import { randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freeName, githubLink, githubTarget, outputName, type PullDone } from '@shared/pull'
import { checkWritePath } from '@shared/writefile'
import { githubCode, type Get } from './github'

/**
 * /github and /replicate, saved where they say (see shared/pull.ts).
 *
 * A repo or a folder of one is saved as a folder by its own name
 * (Downloads/Spoon-Knife); a single file by its own name. Never over
 * something already there, unless they named the file.
 *
 * /replicate: the model writes the page, and the finished answer's page is
 * saved to the place this chose, by its token - the renderer never says
 * where a file goes, only which rebuild it is.
 *
 * No Electron, for scripts/check-pull.mjs: the folders and the fetching
 * are handed in.
 */
export class Pulls {
  private readonly pending = new Map<string, string>()

  constructor(
    private readonly o: {
      /** Where the pages it saved are listed, for their links: a JSON file. */
      record: string
      /** downloads, desktop, documents, pictures, home: their real folders. */
      places: Record<string, string>
      get: Get
    }
  ) {}

  async github(req: { where: string; name: string; to: string; cwd: string; anywhere: boolean }): Promise<PullDone> {
    const fail = (why: string): PullDone => ({ ok: false, why, title: '', files: [], path: '', page: '' })
    const link = githubLink(req.where)
    const gh = link ? githubTarget(link) : null
    if (!gh) return fail(`That is not a GitHub repo, folder or file. Give a github.com link, or owner/repo.`)
    const place = this.where(req.to, req.cwd, req.anywhere)
    if ('why' in place) return fail(place.why)
    const { dir, asked } = place

    const scratch = mkdtempSync(join(tmpdir(), 'wumpy-github-'))
    try {
      const code = await githubCode(gh, join(scratch, 'code'), this.o.get)
      if (!code.ok) return fail(code.why)
      let path: string
      let page: string
      let folder = false
      if (gh.kind === 'file') {
        const own = code.files[0].path
        path = asked || join(dir, freeName(req.name ? outputName(req.name, '') : basename(own, extname(own)), extname(own), (n) => existsSync(join(dir, n))))
        mkdirSync(dirname(path), { recursive: true })
        copyFileSync(join(scratch, 'code', own), path)
        page = /\.html?$/i.test(path) ? path : ''
      } else {
        /* A repo keeps its own name (Spoon-Knife), as cloning it would. */
        const name = req.name ? outputName(req.name, '') : code.title.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+/, '') || gh.repo
        path = asked ? join(dir, basename(asked, extname(asked))) : join(dir, freeName(name, '', (n) => existsSync(join(dir, n))))
        mkdirSync(path, { recursive: true })
        cpSync(join(scratch, 'code'), path, { recursive: true })
        folder = true
        page = code.files.some((f) => f.path === 'index.html') ? join(path, 'index.html') : ''
      }
      if (page) this.remember(page)
      return { ok: true, why: '', title: code.title, files: code.files, path, page, ...(folder ? { folder: true } : {}), ...(code.cut ? { cut: true } : {}) }
    } catch (err) {
      return fail(`Could not save it: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  /** /replicate: where the model's page will go, and the token that saves it there. */
  rebuild(req: { where: string; name: string; to: string; cwd: string; anywhere: boolean }): PullDone {
    const place = this.where(req.to, req.cwd, req.anywhere)
    if ('why' in place) return { ok: false, why: place.why, title: '', files: [], path: '', page: '' }
    const { dir, asked } = place
    const file = asked || join(dir, freeName(outputName(req.name, req.where), '.html', (n) => existsSync(join(dir, n))))
    const token = randomUUID()
    this.pending.set(token, file)
    return { ok: true, why: '', title: req.where, files: [], path: file, page: file, rebuild: { file, token } }
  }

  /** A rebuild's page, from the finished answer, saved where rebuild chose. */
  savePage(token: string, html: string): { ok: boolean; why: string; path: string } {
    const file = this.pending.get(token)
    if (!file) return { ok: false, why: 'That rebuild is not waiting for a page.', path: '' }
    if (!html.trim()) return { ok: false, why: 'The answer had no page in it.', path: file }
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, html.endsWith('\n') ? html : `${html}\n`, 'utf8')
      this.remember(file)
      return { ok: true, why: '', path: file }
    } catch (err) {
      return { ok: false, why: err instanceof Error ? err.message : String(err), path: file }
    }
  }

  /** A file:// link to a page it saved: the page, else ''. Any other file is not opened. */
  opens(url: string): string {
    if (!/^file:\/\//i.test(url)) return ''
    let path: string
    try {
      path = fileURLToPath(url)
    } catch {
      return ''
    }
    const same = (a: string): string => resolve(a).replace(/\\/g, '/').replace(/^[a-z]:/i, (d) => d.toLowerCase())
    return this.saved().some((p) => same(p) === same(path)) && existsSync(path) ? path : ''
  }

  /** "downloads" is their Downloads, and so is nothing; "." their folder; a path, from their folder. */
  place(to: string, cwd: string): string {
    const t = (to ?? '').trim()
    if (!t) return this.o.places.downloads ?? join(homedir(), 'Downloads')
    if (this.o.places[t]) return this.o.places[t]
    return resolve(cwd || homedir(), t.replace(/^~(?=[\\/]|$)/, homedir()))
  }

  /** The folder it goes in, and the file when they named one - vetted as any write is. */
  private where(to: string, cwd: string, anywhere: boolean): { dir: string; asked: string } | { why: string } {
    const place = this.place(to, cwd)
    /* A file they named: it has an extension (".ssh" is a folder, not one) and is not a folder already. */
    const asked = extname(place) && !(existsSync(place) && statSync(place).isDirectory()) ? place : ''
    const dir = asked ? dirname(asked) : place
    const r = checkWritePath(asked || join(dir, 'x'), { home: homedir(), cwd: cwd || homedir(), resolve, separator: sep, anywhere })
    return r.ok ? { dir, asked } : { why: `Not there: ${r.why ?? 'refused'}` }
  }

  private saved(): string[] {
    try {
      const list = JSON.parse(readFileSync(this.o.record, 'utf8')) as unknown
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }

  private remember(page: string): void {
    const list = [page, ...this.saved().filter((p) => p !== page)].slice(0, 200)
    try {
      mkdirSync(dirname(this.o.record), { recursive: true })
      writeFileSync(this.o.record, JSON.stringify(list, null, 1), 'utf8')
    } catch {
      /* The link will not open; the file is still saved. */
    }
  }
}
