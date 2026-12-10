/**
 * Which browser a link opens in.
 *
 * Asked for: "let me choose the specific browser, because some links only
 * work in those browsers." The system default stays the default; on top of
 * it there is a browser of their choosing for every link, and one per site,
 * which is the part that answers the reason - the Teams link that only
 * works in Edge goes to Edge every time, and nothing else does.
 *
 * Browsers are known by one id on every device - edge, chrome, firefox -
 * rather than by a path, because settings travel between their computers
 * and "C:\Program Files\...\msedge.exe" means nothing on Linux. A choice
 * the device does not have falls back to the default browser.
 *
 * Pure: main/browsers.ts finds them and starts them.
 */

/** The system's own default browser, chosen on purpose: beats their Wumpy-wide choice for a site. */
export const SYSTEM_BROWSER = 'system'

export interface BrowserInfo {
  /** The same on every device: edge, chrome, firefox, brave... */
  id: string
  /** As shown: "Microsoft Edge". */
  name: string
  /** The program and its arguments; `%u` is where the link goes. */
  exec: string[]
}

const KNOWN: Array<{ id: string; name: string; test: RegExp }> = [
  { id: 'edge', name: 'Microsoft Edge', test: /\bedge\b|msedge/i },
  { id: 'chrome', name: 'Google Chrome', test: /google[\s-]?chrome|\bchrome\.exe/i },
  { id: 'chromium', name: 'Chromium', test: /chromium/i },
  { id: 'firefox', name: 'Firefox', test: /firefox|mozilla/i },
  { id: 'brave', name: 'Brave', test: /brave/i },
  { id: 'opera', name: 'Opera', test: /\bopera\b|launcher\.exe.*opera/i },
  { id: 'vivaldi', name: 'Vivaldi', test: /vivaldi/i },
  { id: 'zen', name: 'Zen', test: /\bzen\b/i },
  { id: 'librewolf', name: 'LibreWolf', test: /librewolf/i },
  { id: 'arc', name: 'Arc', test: /\barc\b/i },
  { id: 'tor', name: 'Tor Browser', test: /\btor\b/i },
  { id: 'qutebrowser', name: 'qutebrowser', test: /qutebrowser/i }
]

/** The one id for a browser, from its name or its program. */
export function browserId(name: string, program = ''): string {
  const known = KNOWN.find((k) => k.test.test(name)) ?? KNOWN.find((k) => k.test.test(program))
  if (known) return known.id
  return (name || program)
    .toLowerCase()
    .replace(/\.(exe|desktop)$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
}

/** A name as said - "edge", "MS Edge", "google chrome" - to one of these. */
export function findBrowser(said: string, browsers: readonly BrowserInfo[]): BrowserInfo | null {
  const s = (said ?? '').trim().toLowerCase()
  if (!s) return null
  const byId = browsers.find((b) => b.id === s)
  if (byId) return byId
  const id = browserId(s)
  return browsers.find((b) => b.id === id) ?? browsers.find((b) => b.name.toLowerCase().includes(s)) ?? null
}

/** Splits an Exec= line the way the desktop entry spec quotes it. */
export function splitExec(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  let any = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c === '\\' && i + 1 < line.length) cur += line[++i]
      else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') {
      quoted = true
      any = true
    } else if (/\s/.test(c)) {
      if (cur || any) out.push(cur)
      cur = ''
      any = false
    } else cur += c
  }
  if (cur || any) out.push(cur)
  return out
}

/**
 * A Linux browser, from its .desktop file.
 *
 * A browser is what says so (Categories has WebBrowser) or what takes web
 * links (MimeType has x-scheme-handler/https). Hidden and NoDisplay entries
 * are somebody's helper, not a browser they would pick.
 */
export function readDesktop(text: string, file: string): BrowserInfo | null {
  const main = text.split(/^\[/m).find((part) => part.startsWith('Desktop Entry]')) ?? ''
  const field = (key: string): string => new RegExp(`^${key}=(.*)$`, 'm').exec(main)?.[1]?.trim() ?? ''
  if (/^true$/i.test(field('Hidden')) || /^true$/i.test(field('NoDisplay'))) return null
  const isBrowser = /\bWebBrowser\b/.test(field('Categories')) || /x-scheme-handler\/https?\b/.test(field('MimeType'))
  const name = field('Name')
  const exec = splitExec(field('Exec'))
  if (!isBrowser || !name || !exec.length) return null
  /* Field codes: %u/%U are the link; %f/%F would be a file, which a link is
     not; the rest describe the entry and are dropped, as the spec says. */
  const args = exec.flatMap((a) => (/^%[uUfF]$/.test(a) ? ['%u'] : /^%[a-zA-Z]$/.test(a) ? [] : [a.replace(/%%/g, '%')]))
  if (!args.includes('%u')) args.push('%u')
  return { id: browserId(name, file), name, exec: args.filter((a, i) => a !== '%u' || args.indexOf('%u') === i) }
}

/**
 * Windows browsers, from `reg query <hive>\SOFTWARE\Clients\StartMenuInternet /s`.
 *
 * Every browser that installs properly registers there, with its name as
 * the key's default value and its program under shell\open\command. The
 * program alone is kept, not the arguments around "%1": some of those are
 * Firefox's -osint, which wants the link in a form this does not build.
 * Every one of them opens a link given as its only argument.
 */
export function readRegistry(output: string): BrowserInfo[] {
  const out: BrowserInfo[] = []
  const blocks = output.split(/\r?\n(?=HKEY_)/)
  const names = new Map<string, string>()
  const commands = new Map<string, string>()
  for (const block of blocks) {
    const head = /^(HKEY_[^\r\n]+)/.exec(block)?.[1] ?? ''
    const m = /StartMenuInternet\\([^\\\r\n]+)(\\shell\\open\\command)?\s*$/i.exec(head)
    if (!m) continue
    const value = /\(Default\)\s+REG_(?:EXPAND_)?SZ\s+(.+)/i.exec(block)?.[1]?.trim()
    if (!value) continue
    if (m[2]) commands.set(m[1], value)
    else names.set(m[1], value)
  }
  for (const [key, command] of commands) {
    const program = /^"([^"]+)"/.exec(command)?.[1] ?? command.split(/\s+/)[0]
    if (!program) continue
    const name = names.get(key) ?? key.replace(/\.exe$/i, '')
    const id = browserId(name, program)
    if (!out.some((b) => b.id === id)) out.push({ id, name, exec: [program, '%u'] })
  }
  return out
}

/** The command line for one link: the link goes where %u was, as one argument. */
export function argvFor(b: BrowserInfo, url: string): string[] {
  return b.exec.map((a) => (a === '%u' ? url : a))
}

/** A site as kept in the rules: its host, without www. */
export function siteOf(urlOrHost: string): string {
  const raw = (urlOrHost ?? '').trim().toLowerCase()
  let host = raw
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`).hostname
  } catch {
    /* kept as typed */
  }
  return host.replace(/^www\./, '').replace(/\.$/, '')
}

/**
 * Which browser a link opens in: the site's own choice - which covers its
 * subdomains, so a rule for microsoft.com holds for teams.microsoft.com -
 * then the one asked for, then their default choice, then the system's ('').
 * The most specific site rule wins.
 */
export function browserFor(url: string, rules: Readonly<Record<string, string>>, chosen: string, asked = ''): string {
  if (asked) return asked
  const host = siteOf(url)
  let best = ''
  let bestLength = -1
  for (const [site, id] of Object.entries(rules ?? {})) {
    const s = siteOf(site)
    if ((host === s || host.endsWith(`.${s}`)) && s.length > bestLength) {
      best = id
      bestLength = s.length
    }
  }
  return best || chosen || ''
}

/** A word that names a browser - "edge", "chrome", "ff" - as its id, or null. */
export function browserWord(word: string): string | null {
  const w = (word ?? '').trim().toLowerCase().replace(/^ms-?/, '')
  if (!w || w.length < 2) return null
  if (w === 'ff') return 'firefox'
  if (w === 'msedge') return 'edge'
  if (w === 'default' || w === 'system') return null
  const known = KNOWN.find((k) => k.id === w || k.test.test(w))
  return known && /^[a-z-]+$/.test(w) ? known.id : null
}

/** A browser's display name by id, for the ones Wumpy knows. */
export function browserName(id: string): string {
  return KNOWN.find((k) => k.id === id)?.name ?? id
}

/**
 * What a browser calls itself to a website, to extract a page the way that
 * browser is served it: "/extract edge <url>", for the sites that only work
 * in one browser. Built from the Chromium Wumpy runs on - every one of these
 * but Firefox is Chromium underneath - and, for Firefox, the release that
 * is current by the calendar (one every four weeks since 120 in November
 * 2023), so it never reads as years out of date.
 */
export function userAgentFor(id: string, o: { platform: string; chrome: string; now?: number }): { userAgent: string; brands: string | null } {
  const major = Number.parseInt(o.chrome, 10) || 140
  const os =
    o.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : o.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64'
  const chrome = `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
  const brands = (name: string): string => `"${name}";v="${major}", "Chromium";v="${major}", "Not_A Brand";v="24"`
  if (id === 'firefox' || id === 'librewolf' || id === 'zen' || id === 'tor') {
    const v = 120 + Math.max(0, Math.floor(((o.now ?? Date.now()) - Date.UTC(2023, 10, 21)) / (28 * 86_400_000)))
    return { userAgent: `Mozilla/5.0 (${os}; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`, brands: null }
  }
  if (id === 'edge') return { userAgent: `${chrome} Edg/${major}.0.0.0`, brands: brands('Microsoft Edge') }
  if (id === 'opera') return { userAgent: `${chrome} OPR/${Math.max(1, major - 14)}.0.0.0`, brands: brands('Opera') }
  if (id === 'brave') return { userAgent: chrome, brands: brands('Brave') }
  if (id === 'chromium') return { userAgent: chrome, brands: `"Chromium";v="${major}", "Not_A Brand";v="24"` }
  return { userAgent: chrome, brands: brands('Google Chrome') }
}
