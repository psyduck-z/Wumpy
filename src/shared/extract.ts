/**
 * A website's code, made into a skill.
 *
 * Asked for in these words: "allow Wumpy to extract code or HTML, like
 * websites I give it - even if it's a local website - and make that a
 * skill." A skill's own text is capped at MAX_SKILL_CHARS, and a website is
 * far bigger, so the code is saved beside the skill, in a `source` folder,
 * and the skill says what the site looks like and where its code is. The
 * model reads the files when it uses the skill, as it reads any file.
 *
 * This half is pure: what to fetch, what to call it, and what the skill
 * says. main/extract.ts does the fetching and the saving.
 */

import { browserWord } from './browsers'

const LF = String.fromCharCode(10)

/** What was asked for, resolved: a page on the web, or a file on this computer. */
export type ExtractTarget = { kind: 'url'; url: string } | { kind: 'file'; path: string } | { kind: 'internal'; url: string }

/**
 * A browser's own pages - chrome://dino, edge://settings, about:config - are
 * not on the web: built into the browser, with no address that hands out
 * their code. They can only be rebuilt (see replicaSkill).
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
 * Splits `/extract [browser] <where> [in <browser>] [as <name>]`.
 *
 * The browser is the one to be served the page as: "/extract edge <url>",
 * for the sites that only work in one. A first word is a browser only when
 * something follows it, so `/extract firefox.com` is still a site.
 */
export function readExtractArgs(arg: string): { where: string; name: string; browser: string } {
  let rest = (arg ?? '').trim()
  let name = ''
  let browser = ''
  const named = /^(.*?)\s+(?:as|named|called)\s+(.+)$/i.exec(rest)
  if (named) {
    rest = named[1].trim()
    name = named[2].trim()
  }
  const first = /^(\S+)\s+(\S[\s\S]*)$/.exec(rest)
  if (first && browserWord(first[1])) {
    browser = browserWord(first[1])!
    rest = first[2].trim()
  }
  const last = /^(.*?)\s+(?:in|with|using|via|on)\s+(\S+)$/i.exec(rest)
  if (last && browserWord(last[2])) {
    browser = browserWord(last[2])!
    rest = last[1].trim()
  }
  return { where: rest, name, browser }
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

/** A short skill name from what they said, else the title, else the host. */
export function extractName(asked: string, title: string, where: string): string {
  const slug = (s: string): string =>
    (s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '')
  if (slug(asked)) return slug(asked)
  /* The first few words of the title: "Acme — Fast hosting for teams" is acme. */
  const head = title.split(/\s[-–—|:·]\s|\|/)[0] ?? ''
  const short = slug(head.split(/\s+/).slice(0, 4).join(' '))
  if (short) return `${short}-site`.slice(0, 40)
  const host = /^[a-z]+:\/\/([^/:]+)/i.exec(where)?.[1]?.replace(/^www\./, '').split('.')[0] ?? ''
  return slug(host ? `${host}-site` : 'extracted-site') || 'extracted-site'
}

export interface Design {
  colours: string[]
  fonts: string[]
  variables: string[]
  builtWith: string[]
}

/** The look, read from the CSS and the page: what a skill can say in a line each. */
export function readDesign(css: string, html: string): Design {
  const count = new Map<string, number>()
  for (const m of css.matchAll(/#(?:[0-9a-f]{3}){1,2}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi)) {
    const c = m[0].toLowerCase().replace(/\s+/g, '')
    count.set(c, (count.get(c) ?? 0) + 1)
  }
  const colours = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([c]) => c)
  const fonts = new Set<string>()
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    const first = m[1].split(',')[0].trim().replace(/^["']|["']$/g, '')
    if (first && !/^(inherit|initial|var\()/i.test(first)) fonts.add(first)
    if (fonts.size >= 6) break
  }
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&>]+)/gi)) {
    fonts.add(decodeURIComponent(m[1]).split(':')[0].replace(/\+/g, ' '))
  }
  const variables: string[] = []
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/gi)) {
    const line = `${m[1]}: ${m[2].trim()}`
    if (!variables.some((v) => v.startsWith(`${m[1]}:`))) variables.push(line.slice(0, 80))
    if (variables.length >= 16) break
  }
  const both = `${html}\n${css.slice(0, 200_000)}`
  const builtWith: string[] = []
  const tell = (name: string, re: RegExp): void => {
    if (re.test(both)) builtWith.push(name)
  }
  tell('React', /data-reactroot|__NEXT_DATA__|react-dom|\breact\b[^"']*\.js/i)
  tell('Next.js', /__NEXT_DATA__|\/_next\//)
  tell('Vue', /\bdata-v-[0-9a-f]{6,}|vue(\.runtime)?(\.min)?\.js|__VUE__/i)
  tell('Nuxt', /\/_nuxt\//)
  tell('Svelte', /\bsvelte-[a-z0-9]{5,}\b/)
  tell('Angular', /\bng-version=|\b_ngcontent-/)
  tell('Tailwind', /tailwind|\b(?:flex|grid) [^"']*\b(?:px|py|mx|my)-\d|--tw-/i)
  tell('Bootstrap', /bootstrap(\.min)?\.(css|js)|\bcol-(?:sm|md|lg)-\d/i)
  tell('jQuery', /jquery(\.min)?\.js/i)
  tell('Vite', /\/@vite\/client|\/assets\/index-[A-Za-z0-9_-]{6,}\.js/)
  return { colours, fonts: [...fonts], variables, builtWith }
}

export interface SavedFile {
  /** Relative to the skill's source folder, with forward slashes. */
  path: string
  bytes: number
  /** Where it came from, as fetched. */
  from: string
}

const kb = (n: number): string => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`)

/** The section every extracted skill keeps: where its code is. */
export function sourceSection(folder: string, files: readonly SavedFile[]): string {
  return [
    '## The code',
    `Saved in \`${folder}\` - read these before building anything in this style, the CSS first:`,
    ...files.slice(0, 30).map((f) => `- ${f.path} (${kb(f.bytes)})`),
    ...(files.length > 30 ? [`- and ${files.length - 30} more in that folder`] : [])
  ].join(LF)
}

/** What the skill says before the model has improved it - and if it never does. */
export function starterSkill(o: { name: string; title: string; where: string; folder: string; files: readonly SavedFile[]; design: Design; when: string; as?: string }): {
  name: string
  description: string
  triggers: string[]
  body: string
} {
  const { design } = o
  const host = /^[a-z]+:\/\/([^/]+)/i.exec(o.where)?.[1]?.replace(/^www\./, '')
  const look = [
    design.colours.length ? `- Colours, most used first: ${design.colours.join(', ')}` : '',
    design.fonts.length ? `- Fonts: ${design.fonts.join(', ')}` : '',
    design.variables.length ? `- Its CSS variables:${LF}${design.variables.map((v) => `    ${v}`).join(LF)}` : '',
    design.builtWith.length ? `- Built with: ${design.builtWith.join(', ')}` : ''
  ].filter(Boolean)
  const body = [
    `# ${o.title}`,
    `Extracted from ${o.where} on ${o.when}${o.as ? `, as ${o.as} is served it` : ''}.`,
    '',
    ...(look.length ? ['## The look', ...look, ''] : []),
    '## Using it',
    '1. Read the saved files first; copy what you need from them instead of writing it again from memory.',
    '2. Keep its colours, fonts, spacing and components as they are unless asked to change them.',
    '3. A page built from it is a single file unless asked otherwise: put the CSS and JS it needs inline.',
    '',
    sourceSection(o.folder, o.files)
  ].join(LF)
  const words = o.title
    .toLowerCase()
    .split(/\s[-–—|:·]\s|\|/)[0]
    .trim()
  return {
    name: o.name,
    description: `The look and code of ${o.title}${host ? ` (${host})` : ''}: to build pages in its style, or reuse its code.`,
    triggers: [...new Set([o.name.replace(/-/g, ' '), ...(words && words.length <= 40 ? [words] : []), ...(host ? [host] : [])])].slice(0, 4),
    body
  }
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

/** What the model is shown, to write the skill from: the head of each file. */
export function excerpt(o: { title: string; where: string; html: string; css: string; design: Design; files: readonly SavedFile[] }, budget = 6000): string {
  const bodyOnly = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(o.html)?.[1] ?? o.html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '<svg/>')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s{2,}/g, ' ')
  const half = Math.floor(budget / 2)
  const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s)
  return [
    `Title: ${o.title}`,
    `From: ${o.where}`,
    `Files: ${o.files.map((f) => `${f.path} (${kb(f.bytes)})`).join(', ')}`,
    o.design.builtWith.length ? `Built with: ${o.design.builtWith.join(', ')}` : '',
    '',
    'The page (scripts left out):',
    '```html',
    cut(bodyOnly.trim(), half),
    '```',
    '',
    'Its CSS:',
    '```css',
    cut(o.css.trim(), budget - Math.min(half, bodyOnly.length)),
    '```'
  ]
    .filter((l, i, all) => l !== '' || all[i - 1] !== '')
    .join(LF)
}

/**
 * When the code cannot be had - a browser's own page like chrome://dino, a
 * site that refuses to be fetched - Wumpy rebuilds it instead: the model
 * writes the page again, as close to the real one as it can, as one file
 * that works offline. These are the pieces of that.
 */
export const REPLICA_PAGE = 'index.html'
export const REPLICA_MARK = '.replica.json'

/** A rebuild's name: as asked, else chrome://dino is chrome-dino, a site its name, words their first few. */
export function replicaName(asked: string, where: string): string {
  const slug = (s: string): string =>
    (s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '')
  if (slug(asked)) return slug(asked)
  const internal = /^([a-z-]+):\/{0,2}([^/?#\s]+)/i.exec(where)
  if (internal && INTERNAL.test(where)) return slug(`${internal[1]} ${internal[2]}`) || 'rebuilt-page'
  const host = /^(?:[a-z]+:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[:/]|$)/i.exec(where)?.[1]
  if (host) return slug(host.replace(/^www\./, '').split('.').slice(0, -1).join(' ')) || 'rebuilt-page'
  const words = where.replace(/^(?:the|a|an)\s+/i, '').split(/\s+/).slice(0, 5).join(' ')
  return slug(words) || 'rebuilt-page'
}

/** The skill a rebuild starts as, until the model saves its own. */
export function replicaSkill(o: { name: string; where: string; folder: string; why: string; when: string }): {
  name: string
  description: string
  triggers: string[]
  body: string
} {
  return {
    name: o.name,
    description: `A working rebuild of ${o.where}, made because its own code could not be had. Use to open it, run it offline, or build on it.`,
    triggers: [o.name.replace(/-/g, ' ')],
    body: [
      `# ${o.where}, rebuilt`,
      `Rebuilt by Wumpy on ${o.when}: ${o.why}`,
      '',
      '## Using it',
      `1. The rebuild is \`${o.folder}/${REPLICA_PAGE}\`, one file that works offline: open it in a browser.`,
      '2. To make it closer to the real one, change that page and save this skill again with the whole page in an ```html block.',
      '3. It is a rebuild, not the original code: say so when it matters.'
    ].join(LF)
  }
}

/** Why there is no code to fetch, said to them and to the model. */
export function replicaWhy(target: ExtractTarget | null, failed: string): string {
  if (target?.kind === 'internal') return `${target.url} is built into the browser, so there is no code to download.`
  if (failed) return `its code could not be fetched (${failed.replace(/\.$/, '')}).`
  return 'there was no address to fetch it from.'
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
