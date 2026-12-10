import { BrowserWindow, net, session } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cssImports, githubTarget, pageAssets, pageTitle, readTarget, type SavedFile } from '@shared/extract'
import { browserCopy } from './browsercopy'
import { githubCode } from './github'
import { listBrowsers } from './browsers'

/**
 * Fetches a page and the code it loads, and saves it all in a folder.
 *
 * See shared/extract.ts for why. Online, a local server, or a file on this
 * computer: a page on the web is also loaded once in a hidden window, so a
 * site that builds itself with JavaScript is saved as it looks after its
 * scripts ran (rendered.html), not only as the empty shell it is served as.
 * A browser's own page (chrome://dino) comes from the browser installed
 * here: main/browsercopy.ts.
 *
 * The saved page points at the saved CSS and scripts, not the site's, so
 * the copy works offline.
 */

const MAX_PAGE = 3 * 1024 * 1024
const MAX_ASSET = 2 * 1024 * 1024
const MAX_TOTAL = 12 * 1024 * 1024
const MAX_ASSETS = 40
const FETCH_MS = 20_000

export interface Extracted {
  ok: boolean
  why?: string
  title: string
  /** The page as asked for: a URL, or the file's own path. */
  where: string
  files: SavedFile[]
  /** For a browser's own page: the browser it came from. */
  from?: string
  /** Too big to keep all of: what was kept is the start of it. */
  cut?: boolean
}

interface Got {
  text: string
  from: string
}

/**
 * The browser a page is fetched as: "/extract edge <url>". What it calls
 * itself (User-Agent) and, for the Chromium ones, which brand it says it is
 * (Sec-CH-UA) - the two things a site reads to decide it only works in
 * Edge. Firefox sends no brands at all, so none go. See @shared/browsers.
 */
export interface Posing {
  name: string
  userAgent: string
  brands: string | null
}

function posingHeaders(as: Posing | null | undefined, platform = process.platform): Record<string, string> {
  if (!as) return {}
  return {
    'User-Agent': as.userAgent,
    ...(as.brands
      ? {
          'Sec-CH-UA': as.brands,
          'Sec-CH-UA-Mobile': '?0',
          'Sec-CH-UA-Platform': platform === 'win32' ? '"Windows"' : platform === 'darwin' ? '"macOS"' : '"Linux"'
        }
      : {})
  }
}

async function fetchText(url: string, cap: number, as?: Posing | null): Promise<Got | null> {
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(FETCH_MS), redirect: 'follow', headers: posingHeaders(as) })
    if (!res.ok) return null
    const length = Number(res.headers.get('content-length') ?? 0)
    if (length > cap) return null
    const text = await res.text()
    return text.length > cap ? null : { text, from: res.url || url }
  } catch {
    return null
  }
}

function readLocal(path: string, cap: number): Got | null {
  try {
    const st = statSync(path)
    if (!st.isFile() || st.size > cap) return null
    return { text: readFileSync(path, 'utf8'), from: path }
  } catch {
    return null
  }
}

/** Bytes, for GitHub's archives: the status, and the body up to `cap` (null past it, or when it fails). */
async function getBytes(url: string, cap: number): Promise<{ status: number; body: Buffer } | null> {
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(5 * 60_000), redirect: 'follow' })
    if (!res.ok) return { status: res.status, body: Buffer.alloc(0) }
    if (Number(res.headers.get('content-length') ?? 0) > cap) return null
    const body = Buffer.from(await res.arrayBuffer())
    return body.length > cap ? null : { status: res.status, body }
  } catch {
    return null
  }
}

/** A file: URL from the disk, anything else from the network. */
async function getAt(url: string, cap: number, as?: Posing | null): Promise<Got | null> {
  if (url.startsWith('file:')) {
    try {
      return readLocal(fileURLToPath(url), cap)
    } catch {
      return null
    }
  }
  if (/^https?:/i.test(url)) return fetchText(url, cap, as)
  return null
}

/** The page after its own scripts ran, from a hidden, muted window that cannot open others. */
async function rendered(url: string, as?: Posing | null): Promise<string | null> {
  const ses = session.fromPartition('extract')
  /* Every request the page makes says the same, not only the first. One
     listener for the session, replaced each time, so the last one asked
     for is the one that speaks. */
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders }
    if (as) {
      for (const k of Object.keys(headers)) if (/^sec-ch-ua/i.test(k)) delete headers[k]
      Object.assign(headers, posingHeaders(as))
    }
    callback({ requestHeaders: headers })
  })
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: ses,
      backgroundThrottling: false
    }
  })
  const contents = win.webContents
  contents.setAudioMuted(true)
  contents.setFrameRate(5)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (as) contents.setUserAgent(as.userAgent)
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  try {
    const loaded = await Promise.race([
      win.loadURL(url).then(() => true, () => false),
      sleep(FETCH_MS).then(() => false)
    ])
    if (!loaded && contents.isLoading()) contents.stop()
    /* What a site draws after it loads - a framework mounting - takes a moment. */
    await sleep(1500)
    const html = await Promise.race([
      contents.executeJavaScript('document.documentElement.outerHTML', true) as Promise<unknown>,
      sleep(4000).then(() => null)
    ])
    return typeof html === 'string' && html.length <= MAX_PAGE ? `<!DOCTYPE html>\n${html}` : null
  } catch {
    return null
  } finally {
    win.destroy()
  }
}

/** A name for a saved asset: its own file name, made safe and kept apart from the others. */
function assetName(url: string, kind: 'css' | 'js', taken: Set<string>): string {
  let base = 'file'
  try {
    base = basename(new URL(url).pathname) || 'file'
  } catch {
    /* keeps "file" */
  }
  base = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[-.]+/, '').slice(0, 60) || 'file'
  if (extname(base).toLowerCase() !== `.${kind}` && !(kind === 'js' && /\.(mjs|cjs)$/i.test(base))) base = `${base}.${kind}`
  let name = `${kind}/${base}`
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${kind}/${base.replace(/(\.[a-z]+)$/i, `-${i}$1`)}`
  taken.add(name.toLowerCase())
  return name
}

/** Resolves a path as they would mean it: ~ is home, relative is the folder Wumpy works in. */
function localPage(raw: string, cwd: string): string | null {
  const home = homedir()
  const full = resolve(cwd || home, raw.replace(/^~(?=$|[\\/])/, home))
  try {
    const st = statSync(full)
    if (st.isDirectory()) {
      for (const name of ['index.html', 'index.htm']) if (existsSync(join(full, name))) return join(full, name)
      return null
    }
    return st.isFile() ? full : null
  } catch {
    return null
  }
}

/**
 * Fetches `where` and saves it into `folder`, replacing whatever was there.
 */
export async function extractSite(where: string, folder: string, cwd: string, as: Posing | null = null): Promise<Extracted> {
  const fail = (why: string): Extracted => ({ ok: false, why, title: '', where, files: [] })
  const target = readTarget(where)
  if (!target) return fail('That is not a web address or a file.')

  let page: Got | null
  let base: string
  let from: string | undefined
  if (target.kind === 'internal') {
    const copy = await browserCopy(target.url, await listBrowsers())
    if ('why' in copy) return fail(copy.why)
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'index.html'), copy.html, 'utf8')
    const files = [{ path: 'index.html', bytes: Buffer.byteLength(copy.html, 'utf8'), from: target.url }]
    return { ok: true, title: copy.title && !/^[a-z-]+:\/\//i.test(copy.title) ? copy.title : target.url, where: target.url, files, from: copy.browser }
  }
  /* A repo, a folder of one, or a file: its code, not the GitHub page about it. */
  const ghUrl = target.kind === 'url' ? target.url : ''
  const gh = ghUrl ? githubTarget(ghUrl) : null
  if (gh) {
    rmSync(folder, { recursive: true, force: true })
    const code = await githubCode(gh, folder, getBytes)
    if (!code.ok) return fail(code.why)
    return { ok: true, title: code.title, where: ghUrl, files: code.files, from: 'GitHub', ...(code.cut ? { cut: true } : {}) }
  }
  if (target.kind === 'url') {
    page = await fetchText(target.url, MAX_PAGE, as)
    if (!page) return fail(`Could not load ${target.url}: it did not answer, or answered with an error.`)
    base = page.from
  } else {
    const file = localPage(target.path, cwd)
    if (!file) return fail(`There is no page at ${target.path}: no such file, or a folder with no index.html in it.`)
    page = readLocal(file, MAX_PAGE)
    if (!page) return fail(`Could not read ${file}: it is too big, or not a file.`)
    base = pathToFileURL(file).href
  }
  const shown = page.from

  /* Starting clean, so a second extraction of a changed site is not a mix. */
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const files: SavedFile[] = []
  const taken = new Set<string>()
  let total = 0
  const save = (path: string, text: string, from: string): void => {
    const full = join(folder, ...path.split('/'))
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, text, 'utf8')
    const bytes = Buffer.byteLength(text, 'utf8')
    total += bytes
    const had = files.findIndex((f) => f.path === path)
    if (had >= 0) files.splice(had, 1)
    files.push({ path, bytes, from })
  }

  /* The page's own CSS and scripts, each saved once, and where it went. */
  const local = new Map<string, string>()
  const queue = pageAssets(page.text).map((a) => ({ ...a, from: base, top: true }))
  const fetched = new Set<string>()
  while (queue.length && files.length < MAX_ASSETS && total < MAX_TOTAL) {
    const a = queue.shift()!
    let url: string
    try {
      url = new URL(a.href, a.from).href
    } catch {
      continue
    }
    if (fetched.has(url)) continue
    fetched.add(url)
    const got = await getAt(url, Math.min(MAX_ASSET, MAX_TOTAL - total), as)
    if (!got) continue
    const name = assetName(url, a.kind, taken)
    save(name, got.text, url)
    if (a.top) local.set(a.href, name)
    if (a.kind === 'css') for (const href of cssImports(got.text)) queue.push({ kind: 'css', href, from: url, top: false })
  }
  /* Pointed at the saved copies: the page works from the folder, offline. */
  save('index.html', pointedAt(page.text, local), page.from)

  let html = page.text
  if (target.kind === 'url') {
    const after = await rendered(page.from, as)
    /* Only when the scripts changed something worth keeping. */
    if (after && Math.abs(after.length - page.text.length) > 200) {
      save('rendered.html', pointedAt(after, local), page.from)
      html = after
    }
  }

  const title = pageTitle(html, target.kind === 'url' ? new URL(page.from).host : basename(page.from))
  /* The page first: it is what to open. */
  files.sort((x, y) => (x.path === 'index.html' ? -1 : y.path === 'index.html' ? 1 : 0))
  return { ok: true, title, where: shown, files, ...(from ? { from } : {}) }
}

/** The page with each of its CSS and script links pointed at the saved copy. */
function pointedAt(html: string, local: ReadonlyMap<string, string>): string {
  let out = html
  for (const [href, path] of local) {
    const esc = href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`((?:href|src)\\s*=\\s*)(["']?)${esc}\\2`, 'gi'), (_m, attr: string, q: string) => `${attr}${q || '"'}${path}${q || '"'}`)
  }
  return out
}
