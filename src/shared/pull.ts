/**
 * /github and /replicate: code pulled from GitHub, or a page the model
 * rebuilt, saved where they say.
 *
 * "Delete the extract skill, it's useless. Use the pull from GitHub one
 * instead, call it /github." Before that: "don't make a new skill - just
 * put it where I tell you to put the file, like in my downloads folder."
 * So `/github owner/repo to ~/code` saves the repo there; told nowhere,
 * Downloads.
 *
 * This half is pure: which link, where it goes, what to call it. main/
 * github.ts fetches, main/pulls.ts saves.
 */

/** What /github or /replicate did: see main/pulls.ts. */
export interface PullDone {
  ok: boolean
  why: string
  title: string
  files: SavedFile[]
  /** What was saved: the file, or the folder. */
  path: string
  /** It is a folder of files, however many. */
  folder?: boolean
  /** The page to open, when there is one: the file, or the folder's index.html. */
  page: string
  /** Too big to keep all of: what was kept is the start of it. */
  cut?: boolean
  /** /replicate: where the page will go, and the token to save it with. */
  rebuild?: { file: string; token: string }
}

export interface SavedFile {
  /** Relative to what was saved, with forward slashes. */
  path: string
  bytes: number
  /** Where it came from. */
  from: string
}

/**
 * Splits `<what> [to <place>] [as <name>]`, the two trailing parts in
 * either order. The place is a known folder or a path ("to downloads",
 * "into ~/code", "in my desktop folder"), so "/replicate a timer to focus
 * with" keeps its words.
 */
export function readPullArgs(arg: string): { where: string; name: string; to: string } {
  let rest = (arg ?? '').trim()
  let name = ''
  let to = ''
  for (let changed = true; changed; ) {
    changed = false
    const place = new RegExp(`^(.*\\S)\\s+(?:to|into|in|inside|under)\\s+(${PLACE})$`, 'i').exec(rest)
    if (place && !to) {
      to = placeOf(place[2])
      rest = place[1].trim()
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
  return { where: rest, name, to }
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

/**
 * A GitHub link as typed: a full link, one without https://, or just
 * owner/repo. '' when it is not one.
 */
export function githubLink(said: string): string {
  const t = (said ?? '').trim().replace(/^["'<]|["'>]$/g, '')
  if (/^https?:\/\//i.test(t)) return githubTarget(t) ? t : ''
  if (/^(www\.)?(github\.com|raw\.githubusercontent\.com)\//i.test(t)) return githubTarget(`https://${t}`) ? `https://${t}` : ''
  if (/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+(\/.*)?$/.test(t)) return githubTarget(`https://github.com/${t}`) ? `https://github.com/${t}` : ''
  return ''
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

/**
 * What a rebuilt page is called: as asked; else chrome://dino is
 * chrome-dino, a site its name, words their first few.
 */
export function outputName(asked: string, where: string): string {
  if (slug(asked)) return slug(asked)
  const internal = /^([a-z-]+):\/{0,2}([^/?#\s]+)/i.exec(where)
  if (internal && !/^https?$/i.test(internal[1]) && !/\s/.test(where)) return slug(`${internal[1]} ${internal[2]}`) || 'page'
  const host = /^(?:[a-z]+:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[:/]|$)/i.exec(where)?.[1]
  if (host) return slug(host.replace(/^www\./, '').split('.').slice(0, -1).join(' ')) || 'page'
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

/** The file a single page is saved as, and the folder a page with parts goes in: each new, never over another. */
export function freeName(base: string, ext: string, taken: (name: string) => boolean): string {
  for (let i = 1; i < 1000; i++) {
    const name = `${base}${i === 1 ? '' : `-${i}`}${ext}`
    if (!taken(name)) return name
  }
  return `${base}-${Date.now().toString(36)}${ext}`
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
