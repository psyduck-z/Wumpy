import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { argvFor, readDesktop, readRegistry, type BrowserInfo } from '@shared/browsers'

/**
 * The browsers on this computer, and starting one with a link.
 *
 * Found the way the system itself knows them: on Windows the registry's
 * StartMenuInternet list, which is what "Default apps" shows; on Linux the
 * .desktop entries in every applications folder, flatpak and snap included,
 * the user's own overriding the system's. See shared/browsers.ts.
 */

let cached: { at: number; list: BrowserInfo[] } | null = null
const FRESH_MS = 60_000

function linuxDirs(): string[] {
  const home = homedir()
  const dataHome = process.env.XDG_DATA_HOME || join(home, '.local/share')
  const dataDirs = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean)
  /* Lowest priority first, so a later one with the same file name wins. */
  return [
    '/var/lib/snapd/desktop',
    '/var/lib/flatpak/exports/share',
    join(home, '.local/share/flatpak/exports/share'),
    ...[...dataDirs].reverse(),
    dataHome
  ].map((d) => join(d, 'applications'))
}

function linuxBrowsers(): BrowserInfo[] {
  const byFile = new Map<string, BrowserInfo>()
  for (const dir of linuxDirs()) {
    if (!existsSync(dir)) continue
    let entries: string[] = []
    try {
      entries = readdirSync(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.endsWith('.desktop')) continue
      try {
        const b = readDesktop(readFileSync(join(dir, entry), 'utf8'), entry)
        if (b) byFile.set(entry, b)
        /* A user's own entry that hides a system one hides it. */ else if (byFile.has(entry)) byFile.delete(entry)
      } catch {
        /* unreadable: not a browser we can start */
      }
    }
  }
  const out: BrowserInfo[] = []
  for (const b of byFile.values()) if (!out.some((o) => o.id === b.id)) out.push(b)
  return out
}

function regQuery(key: string): Promise<string> {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/s'], { windowsHide: true, timeout: 8000 }, (_err, stdout) => resolve(String(stdout ?? '')))
  })
}

async function windowsBrowsers(): Promise<BrowserInfo[]> {
  const out: BrowserInfo[] = []
  for (const hive of ['HKCU', 'HKLM', 'HKLM\\SOFTWARE\\WOW6432Node']) {
    const key = hive.includes('SOFTWARE') ? `${hive}\\Clients\\StartMenuInternet` : `${hive}\\SOFTWARE\\Clients\\StartMenuInternet`
    for (const b of readRegistry(await regQuery(key))) {
      if (!out.some((o) => o.id === b.id) && existsSync(b.exec[0])) out.push(b)
    }
  }
  return out
}

/** Every browser here, by name. Cached for a minute: the list is read on every link. */
export async function listBrowsers(fresh = false): Promise<BrowserInfo[]> {
  if (!fresh && cached && Date.now() - cached.at < FRESH_MS) return cached.list
  let list: BrowserInfo[] = []
  try {
    list = process.platform === 'win32' ? await windowsBrowsers() : process.platform === 'linux' ? linuxBrowsers() : []
  } catch {
    list = []
  }
  list.sort((a, b) => a.name.localeCompare(b.name))
  cached = { at: Date.now(), list }
  return list
}

/**
 * Opens one link in one browser. The link is one argument of its own, never
 * part of a command line a shell reads, so nothing in it can be run.
 */
export function startBrowser(b: BrowserInfo, url: string): Promise<void> {
  const [program, ...args] = argvFor(b, url)
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: false, shell: false })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    } catch (err) {
      reject(err)
    }
  })
}
