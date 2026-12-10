import { randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freeName, githubTarget, outputName, readTarget, rebuildWhy, type ExtractDone } from '@shared/extract'
import { checkWritePath } from '@shared/writefile'
import type { Extracted, Posing } from './extract'

/**
 * /extract and /replicate, saved where they say: "when extracting, don't
 * make a new skill. Just put it where I tell you to put the file, like in
 * my downloads folder."
 *
 * A page that is one file is saved as one file (Downloads/chrome-dino.html);
 * a page with its CSS and scripts goes in a folder of its own
 * (Downloads/example/index.html, css/, js/), so Downloads is not strewn with
 * them. Never over something already there, unless they named the file.
 *
 * What cannot be copied is rebuilt: the model writes the page, and the
 * finished answer's page is saved to the place this chose, by its token -
 * the renderer never says where a file goes, only which rebuild it is.
 *
 * No Electron here, for scripts/check-extract.mjs: the folders and the
 * fetching are handed in.
 */

export class Extractions {
  private readonly pending = new Map<string, string>()

  constructor(
    private readonly o: {
      /** Where the pages it saved are listed, for their links: a JSON file. */
      record: string
      /** downloads, desktop, documents, pictures, home: their real folders. */
      places: Record<string, string>
      fetchSite: (where: string, folder: string, cwd: string, as: Posing | null) => Promise<Extracted>
    }
  ) {}

  async run(req: { where: string; name: string; to: string; cwd: string; as: Posing | null; rebuild: boolean; anywhere: boolean }): Promise<ExtractDone> {
    const fail = (why: string): ExtractDone => ({ ok: false, why, title: '', files: [], path: '', page: '' })
    const target = readTarget(req.where)
    const place = this.place(req.to, req.cwd)
    const asked = /\.html?$/i.test(place) ? place : ''
    const dir = asked ? dirname(asked) : place
    const check = this.check(join(dir, 'x.html'), req.cwd, req.anywhere)
    if (check) return fail(`Not there: ${check}`)

    const rebuild = (why: string, title: string): ExtractDone => {
      const name = outputName(req.name, '', req.where)
      const file = asked || join(dir, freeName(name, '.html', (n) => existsSync(join(dir, n))))
      const token = randomUUID()
      this.pending.set(token, file)
      return { ok: true, why: '', title, files: [], path: file, page: file, rebuild: { why, file, token } }
    }
    /*
     * What has nothing to copy is rebuilt: a thing described in words, or
     * asked for as a rebuild. A browser page is copied from the browser
     * when one here has it, and a site that will not hand its page over is
     * rebuilt; a local file that is not there is a typo, and says so.
     */
    if (req.rebuild || !target) return rebuild(rebuildWhy(target, ''), req.where)

    const scratch = mkdtempSync(join(tmpdir(), 'wumpy-extract-'))
    try {
      const got = await this.o.fetchSite(req.where, scratch, req.cwd, target.kind === 'url' ? req.as : null)
      /* A GitHub link that failed is a wrong or private repo, not a page to rebuild. */
      if (!got.ok) return target.kind === 'file' || (target.kind === 'url' && githubTarget(target.url)) ? fail(got.why ?? 'Could not extract it.') : rebuild(rebuildWhy(target, got.why ?? ''), req.where)
      const gh = githubTarget(got.where)
      /* A repo keeps its own name (Spoon-Knife), as cloning it would. */
      const own = gh && !req.name ? got.title.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+/, '') : ''
      const name = own || outputName(req.name, got.title, got.where)
      let path: string
      let page: string
      let folder = false
      /* A GitHub repo or folder is a folder, however few files it has; a file from there is a file. */
      if (gh ? gh.kind === 'file' : got.files.length === 1) {
        /* A page is called after what it is; a file from GitHub keeps its own name. */
        const file = got.files[0].path
        const [base, ext] = file === 'index.html' && !gh ? [name, '.html'] : [req.name ? name : basename(file, extname(file)), extname(file)]
        path = asked || join(dir, freeName(base, ext, (n) => existsSync(join(dir, n))))
        mkdirSync(dirname(path), { recursive: true })
        copyFileSync(join(scratch, got.files[0].path), path)
        page = path
      } else {
        path = asked ? join(dir, basename(asked, extname(asked))) : join(dir, freeName(name, '', (n) => existsSync(join(dir, n))))
        mkdirSync(path, { recursive: true })
        cpSync(scratch, path, { recursive: true })
        folder = true
        /* A repo with no index.html has no page to open: its folder is what was saved. */
        page = got.files.some((f) => f.path === 'index.html') ? join(path, 'index.html') : path
      }
      this.remember(page)
      return {
        ok: true,
        why: '',
        title: got.title,
        files: got.files,
        path,
        page,
        ...(got.from ? { from: got.from } : {}),
        ...(got.cut ? { cut: true } : {}),
        ...(folder ? { folder: true } : {}),
        ...(req.as && target.kind === 'url' ? { as: req.as.name } : {})
      }
    } catch (err) {
      return fail(`Could not save it: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  /** A rebuild's page, from the finished answer, saved where run chose. */
  savePage(token: string, html: string): { ok: boolean; why: string; path: string } {
    const file = this.pending.get(token)
    if (!file) return { ok: false, why: 'That rebuild is not waiting for a page.', path: '' }
    if (!html.trim()) return { ok: false, why: 'The answer had no page in it.', path: file }
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, html.endsWith('\n') ? html : `${html}\n`, 'utf8')
      this.remember(file)
      /* "Make it closer to the real one" is a second answer, saved over the first. */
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

  /** "downloads" is their Downloads; '' is too; "." their folder; a path, from their folder. */
  place(to: string, cwd: string): string {
    const t = (to ?? '').trim()
    if (!t) return this.o.places.downloads ?? join(homedir(), 'Downloads')
    if (this.o.places[t]) return this.o.places[t]
    const expanded = t.replace(/^~(?=[\\/]|$)/, homedir())
    return resolve(cwd || homedir(), expanded)
  }

  private check(path: string, cwd: string, anywhere: boolean): string {
    const r = checkWritePath(path, { home: homedir(), cwd: cwd || homedir(), resolve, separator: sep, anywhere })
    return r.ok ? '' : (r.why ?? 'refused')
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
