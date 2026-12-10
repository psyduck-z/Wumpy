/**
 * A website's code, saved where they say.
 *
 * Asked for as "extract code or HTML, like websites I give it - even if
 * it's a local website", first as a skill; then: "when extracting, don't
 * make a new skill. Just put it where I tell you to put the file, like in
 * my downloads folder." So `/extract example.com to downloads` saves the
 * page and its CSS and scripts in Downloads; told nowhere, Downloads too.
 *
 * What has no code to fetch - chrome://dino - comes from the browser on
 * this computer when it can (main/browsercopy.ts), and is rebuilt by the
 * model when it cannot.
 *
 * This half is pure: what to fetch, where it goes, what to call it. main/
 * extract.ts does the fetching and the saving.
 */

import { browserWord } from './browsers'

const LF = String.fromCharCode(10)

/** What was asked for, resolved: a page on the web, or a file on this computer. */
export type ExtractTarget = { kind: 'url'; url: string } | { kind: 'file'; path: string } | { kind: 'internal'; url: string }

/**
 * A browser's own pages - chrome://dino, edge://settings, about:config - are
 * not on the web: built into the browser, with no address that hands out
 * their code. The browser itself has them (main/browsercopy.ts).
 */
const INTERNAL = /^(?:chrome|edge|brave|opera|vivaldi|chrome-extension|devtools|view-source|about):\/{0,2}\S/i

/**
 * Reads what they typed as a place to extract from.
 *
 * `localhost:3000`, `127.0.0.1:8080/app` and `example.com` all come typed
 * without a scheme; a local server gets http and anything else https.
 * Paths are left as paths, for main to resolve against the home folder.
 */
export function readTarget(raw: string): ExtractTarget | null {
  const text = (raw ?? '').trim().replace(/^["'<]|["'>]$/g, '')
  if (!text) return null
  if (INTERNAL.test(text) && !/\s/.test(text)) return { kind: 'internal', url: text }
  if (/^file:\/\//i.test(text)) {
    try {
      return { kind: 'file', path: decodeURIComponent(new URL(text).pathname).replace(/^\/([a-z]:)/i, '$1') }
    } catch {
      return null
    }
  }
  if (/^https?:\/\//i.test(text)) {
    try {
      return { kind: 'url', url: new URL(text).href }
    } catch {
      return null
    }
  }
  if (/^(~|\.{1,2})?[\\/]/.test(text) || /^[a-z]:[\\/]/i.test(text) || /^~$/.test(text)) return { kind: 'file', path: text }
  if (/^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(text)) {
    try {
      return { kind: 'url', url: new URL(`http://${text}`).href }
    } catch {
      return null
    }
  }
  /* A name with a dot and no spaces is a site: example.com, docs.foo.dev/x. */
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(text) && !/\.(html?|css|js)$/i.test(text)) {
    try {
      return { kind: 'url', url: new URL(`https://${text}`).href }
    } catch {
      return null
    }
  }
  /* index.html, site/page.htm: a file in the folder they work in. */
  if (/\.(html?)$/i.test(text) || !/\s/.test(text)) return { kind: 'file', path: text }
  return null
}

/**
 * Splits `/extract [browser] <where> [in <browser>] [to <place>] [as <name>]`,
 * the trailing parts in any order.
 *
 * The browser is the one to be served the page as: "/extract edge <url>",
 * for the sites that only work in one. A first word is a browser only when
 * something follows it, so `/extract firefox.com` is still a site.
 *
 * The place is where the files go: "to downloads", "into ~/sites",
 * "in my desktop folder". Only a place that reads as one - a known folder
 * or a path - so "/replicate a timer to focus with" keeps its words.
 */
export function readExtractArgs(arg: string): { where: string; name: string; browser: string; to: string } {
  let rest = (arg ?? '').trim()
  let name = ''
  let browser = ''
  let to = ''
  const first = /^(\S+)\s+(\S[\s\S]*)$/.exec(rest)
  if (first && browserWord(first[1])) {
    browser = browserWord(first[1])!
    rest = first[2].trim()
  }
  for (let changed = true; changed; ) {
    changed = false
    const place = new RegExp(`^(.*\\S)\\s+(?:to|into|in|inside|under)\\s+(${PLACE})$`, 'i').exec(rest)
    if (place && !to) {
      to = placeOf(place[2])
      rest = place[1].trim()
      changed = true
      continue
    }
    const last = /^(.*\S)\s+(?:in|with|using|via|on)\s+(\S+)$/i.exec(rest)
    if (last && browserWord(last[2]) && !browser) {
      browser = browserWord(last[2])!
      rest = last[1].trim()
      changed = true
      continue
    }
    const named = /^(.*?\S)\s+(?:as|named|called)\s+(.+)$/i.exec(rest)
    if (named && !name) {
      rest = named[1].trim()
      name = named[2].trim()
      changed = true
    }
  }
  return { where: rest, name, browser, to }
}

/* A place said as a place: a known folder, quoted, or a path. */
const KNOWN_PLACE = '(?:(?:my|the)\\s+)?(?:downloads?|desktop|documents|docs|pictures|home)(?:\\s+(?:folder|directory|dir))?'
const PLACE = `${KNOWN_PLACE}|here|this\\s+folder|"[^"]+"|'[^']+'|(?:~|\\.{1,2}|[a-z]:)?[\\\\/]\\S*|~`

/** "my downloads folder" is downloads; a path stays a path, unquoted. */
export function placeOf(said: string): string {
  const t = (said ?? '').trim().replace(/^["']|["']$/g, '')
  const known = new RegExp(`^${KNOWN_PLACE}$`, 'i').test(t) ? /(download|desktop|document|doc|picture|home)/i.exec(t)?.[1]?.toLowerCase() : ''
  if (known) return { download: 'downloads', desktop: 'desktop', document: 'documents', doc: 'documents', picture: 'pictures', home: 'home' }[known] ?? known
  if (/^(here|this\s+folder)$/i.test(t)) return '.'
  return t
}

export interface Asset {
  /** css or js. */
  kind: 'css' | 'js'
  /** As written in the page: resolved against the page by main. */
  href: string
}

/** The stylesheets and scripts a page loads, in the order it loads them. */
export function pageAssets(html: string): Asset[] {
  const out: Asset[] = []
  const seen = new Set<string>()
  const attr = (tag: string, name: string): string | null => {
    const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
    return m ? (m[2] ?? m[3] ?? m[4] ?? '').trim() : null
  }
  for (const m of html.matchAll(/<(link|script)\b[^>]*>/gi)) {
    const tag = m[0]
    const isLink = m[1].toLowerCase() === 'link'
    const href = isLink ? attr(tag, 'href') : attr(tag, 'src')
    if (!href || /^(data|javascript|blob):/i.test(href)) continue
    if (isLink) {
      const rel = (attr(tag, 'rel') ?? '').toLowerCase()
      const as = (attr(tag, 'as') ?? '').toLowerCase()
      const kind = rel.includes('stylesheet') || (rel.includes('preload') && as === 'style') ? 'css' : rel.includes('modulepreload') || (rel.includes('preload') && as === 'script') ? 'js' : null
      if (!kind) continue
      if (!seen.has(href)) out.push({ kind, href })
    } else if (!seen.has(href)) out.push({ kind: 'js', href })
    seen.add(href)
  }
  return out
}

/** `@import url(x.css)` and `@import "x.css"` in a stylesheet. */
export function cssImports(css: string): string[] {
  return [...css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?/gi)].map((m) => m[1])
}

/** The page's title, or its host or file name when it has none. */
export function pageTitle(html: string, fallback: string): string {
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
  const t = decodeEntities(raw).replace(/\s+/g, ' ').trim()
  return t || fallback
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
}

/**
 * What the saved file or folder is called: as asked; else chrome://dino is
 * chrome-dino; else the first words of the title; else the site's name, or
 * the first words of a description.
 */
export function outputName(asked: string, title: string, where: string): string {
  if (slug(asked)) return slug(asked)
  const internal = /^([a-z-]+):\/{0,2}([^/?#\s]+)/i.exec(where)
  if (internal && INTERNAL.test(where)) return slug(`${internal[1]} ${internal[2]}`) || 'page'
  /* "Acme — Fast hosting for teams" is acme. */
  const head = (title ?? '').split(/\s[-–—|:·]\s|\|/)[0] ?? ''
  const short = slug(head.split(/\s+/).slice(0, 4).join(' '))
  if (short && !/^(https?|file|localhost|127)/.test(short)) return short
  const host = /^(?:[a-z]+:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[:/]|$)/i.exec(where)?.[1]
  if (host) return slug(host.replace(/^www\./, '').split('.').slice(0, -1).join(' ')) || 'page'
  if (/^(?:https?:\/\/)?(localhost|127\.)/i.test(where)) return 'local-site'
  const file = /([^\\/]+?)(?:\.html?)?$/i.exec(where.replace(/[\\/]+$/, ''))?.[1] ?? ''
  if (/[\\/]/.test(where) && slug(file)) return slug(file === 'index' ? where.replace(/[\\/]+(index\.html?)?$/i, '').split(/[\\/]/).pop() ?? '' : file) || 'page'
  return slug(where.replace(/^(?:the|a|an)\s+/i, '').split(/\s+/).slice(0, 5).join(' ')) || 'page'
}

function slug(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

export interface SavedFile {
  /** Relative to the skill's source folder, with forward slashes. */
  path: string
  bytes: number
  /** Where it came from, as fetched. */
  from: string
}

const kb = (n: number): string => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`)

/** What /extract or /replicate did: see main/extractions.ts. */
export interface ExtractDone {
  ok: boolean
  why: string
  title: string
  files: SavedFile[]
  /** What was saved: the file, or the folder. */
  path: string
  /** It is a folder of files, however many. */
  folder?: boolean
  /** The page to open. */
  page: string
  /** A browser page: the browser it came from; GitHub for code from there. */
  from?: string
  /** Too big to keep all of: what was kept is the start of it. */
  cut?: boolean
  /** The browser it was fetched as, by name. */
  as?: string
  /** Not copied, to be rebuilt: why, where it will go, and the token to save it with. */
  rebuild?: { why: string; file: string; token: string }
}

/** The section every extracted skill keeps: where its code is. */
export function sourceSection(folder: string, files: readonly SavedFile[]): string {
  return [
    '## The code',
    `Saved in \`${folder}\` - read these before building anything in this style, the CSS first:`,
    ...files.slice(0, 30).map((f) => `- ${f.path} (${kb(f.bytes)})`),
    ...(files.length > 30 ? [`- and ${files.length - 30} more in that folder`] : [])
  ].join(LF)
}

/**
 * Keeps the code section in a skill that has a source folder.
 *
 * The model rewrites the starter skill, and a rewrite that dropped the
 * list of files would leave a skill pointing at nothing - the code saved,
 * and nothing that says so. Added back when it is missing.
 */
export function keepSource(body: string, folder: string, section: string): string {
  if (!section || body.includes(folder)) return body
  return `${body.trimEnd()}${LF}${LF}${section}`
}

/**
 * The page a rebuild's answer wrote: the biggest ```html block (or a
 * wumpy-write one) that is a whole page, not a fragment. '' when none is.
 */
export function pageIn(text: string): string {
  let best = ''
  for (const m of (text ?? '').matchAll(/```(html?|wumpy-write)[^\n]*\n([\s\S]*?)\n?```/gi)) {
    let body = m[2]
    if (/^wumpy-write$/i.test(m[1])) body = body.replace(/^[\s\S]*?\n---\n/, '')
    if (!/<!doctype html|<html[\s>]|<body[\s>]/i.test(body)) continue
    if (body.length > best.length) best = body.trim()
  }
  return best.length > 2_000_000 ? '' : best
}

/** Why it is being rebuilt rather than copied, said to them and to the model. */
export function rebuildWhy(target: ExtractTarget | null, failed: string): string {
  if (failed) return `its code could not be had (${failed.replace(/\.$/, '')}).`
  if (target?.kind === 'internal') return `${target.url} is built into the browser.`
  return 'there was no address to copy it from.'
}

/**
 * The installed browsers that have a browser page, best first: chrome://
 * from Chrome or Chromium (or another built on it: Edge and Brave answer
 * chrome:// too), edge:// only from Edge, and so on. about: and the rest
 * as chrome://.
 */
export function browserOrder(url: string): string[] {
  const scheme = /^([a-z-]+):/i.exec(url)?.[1]?.toLowerCase() ?? ''
  const chromium = ['chrome', 'chromium', 'brave', 'edge', 'vivaldi', 'opera']
  if (scheme === 'edge') return ['edge']
  if (scheme === 'brave' || scheme === 'opera' || scheme === 'vivaldi') return [scheme]
  return chromium
}

/**
 * Whether a browser page runs from a file: chrome://dino carries its game
 * and its pictures inside it; chrome://settings loads its parts from the
 * browser (chrome://resources/...), which a file cannot reach. Scripts'
 * own text is left out of the look: a template in one is not a load.
 */
export function selfContained(html: string): { ok: boolean; why: string } {
  const outside = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1</script>').replace(/<template\b[\s\S]*?<\/template>/gi, '')
  const loads = [
    ...pageAssets(outside).map((a) => a.href),
    ...[...outside.matchAll(/<(?:img|source|iframe|embed|video|audio)\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]),
    ...[...outside.matchAll(/url\(\s*["']?([^"')]+)/gi)].map((m) => m[1])
  ].filter((u) => !/^(data:|blob:|#|https?:\/\/)/i.test(u))
  return loads.length ? { ok: false, why: `it loads ${loads.length === 1 ? loads[0] : `${loads.length} parts like ${loads[0]}`}` } : { ok: true, why: '' }
}

/** The file a single page is saved as, and the folder a page with parts goes in: each new, never over another. */
export function freeName(base: string, ext: string, taken: (name: string) => boolean): string {
  for (let i = 1; i < 1000; i++) {
    const name = `${base}${i === 1 ? '' : `-${i}`}${ext}`
    if (!taken(name)) return name
  }
  return `${base}-${Date.now().toString(36)}${ext}`
}

/**
 * A GitHub link, read: "pull code and HTML things and extract them from
 * GitHub". The whole repo (github.com/owner/repo), one folder of it
 * (.../tree/<branch>/<path>), or one file (.../blob/<branch>/<path>, or
 * raw.githubusercontent.com). Its own site (owner.github.io) is a website,
 * not this. HEAD is the repo's main branch, whatever it is called.
 */
export interface GitHubTarget {
  owner: string
  repo: string
  ref: string
  /** In the repo, without slashes at the ends; '' is all of it. */
  path: string
  kind: 'repo' | 'folder' | 'file'
}

export function githubTarget(url: string): GitHubTarget | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const parts = u.pathname
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p))
  const name = /^[A-Za-z0-9_.-]+$/
  if (host === 'raw.githubusercontent.com') {
    const [owner, repo, ref, ...rest] = parts
    if (!owner || !repo || !ref || !rest.length || !name.test(owner) || !name.test(repo)) return null
    return { owner, repo, ref, path: rest.join('/'), kind: 'file' }
  }
  if (host !== 'github.com') return null
  const [owner, rawRepo, what, ref, ...rest] = parts
  if (!owner || !rawRepo || !name.test(owner)) return null
  const repo = rawRepo.replace(/\.git$/i, '')
  if (!name.test(repo)) return null
  /* Not code: their profile pages, settings, issues and the like. */
  if (/^(settings|orgs|marketplace|features|topics|collections|sponsors|login|about|pricing)$/i.test(owner)) return null
  if (!what) return { owner, repo, ref: 'HEAD', path: '', kind: 'repo' }
  if (what === 'tree' && ref) return { owner, repo, ref, path: rest.join('/'), kind: rest.length ? 'folder' : 'repo' }
  if ((what === 'blob' || what === 'raw') && ref && rest.length) return { owner, repo, ref, path: rest.join('/'), kind: 'file' }
  return null
}
