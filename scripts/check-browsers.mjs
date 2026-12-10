/**
 * Which browser a link opens in (shared/browsers.ts).
 *
 * "Let me choose the specific browser, because some links only work in
 * those browsers."
 *
 * Run with: node scripts/check-browsers.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const out = '.browsers-check.mjs'
await build({ entryPoints: ['src/shared/browsers.ts', 'src/shared/links.ts'], bundle: true, platform: 'node', format: 'esm', outdir: '.browsers-check', logLevel: 'error' })
const B = await import(pathToFileURL('.browsers-check/browsers.js').href)
const L = await import(pathToFileURL('.browsers-check/links.js').href)
rmSync('.browsers-check', { recursive: true, force: true })
rmSync(out, { force: true })

let failed = 0
let count = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  count++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(58)} ${JSON.stringify(got)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}

/* Linux: .desktop entries, as distributions and flatpak write them. */
const chromium = `[Desktop Entry]
Version=1.0
Name=Chromium
Exec=/usr/bin/chromium %U
Categories=Network;WebBrowser;
MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;

[Desktop Action new-private-window]
Name=New Incognito Window
Exec=/usr/bin/chromium --incognito`
check('chromium', B.readDesktop(chromium, 'chromium.desktop'), { id: 'chromium', name: 'Chromium', exec: ['/usr/bin/chromium', '%u'] })
const flatpak = `[Desktop Entry]
Name=Firefox
Exec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=firefox --file-forwarding org.mozilla.firefox @@u %u @@
Categories=GNOME;GTK;Network;WebBrowser;`
check('a flatpak keeps its own arguments', B.readDesktop(flatpak, 'org.mozilla.firefox.desktop'), {
  id: 'firefox',
  name: 'Firefox',
  exec: ['/usr/bin/flatpak', 'run', '--branch=stable', '--arch=x86_64', '--command=firefox', '--file-forwarding', 'org.mozilla.firefox', '@@u', '%u', '@@']
})
check('quoted paths and field codes', B.readDesktop('[Desktop Entry]\nName=Brave\nExec="/opt/brave browser/brave" --profile x %U %i\nCategories=WebBrowser;', 'brave.desktop'), { id: 'brave', name: 'Brave', exec: ['/opt/brave browser/brave', '--profile', 'x', '%u'] })
check('no %u: the link goes on the end', B.readDesktop('[Desktop Entry]\nName=Odd\nExec=odd-browser\nMimeType=x-scheme-handler/https;', 'odd.desktop')?.exec, ['odd-browser', '%u'])
check('a hidden entry is not a browser', B.readDesktop('[Desktop Entry]\nName=Helper\nExec=x %u\nNoDisplay=true\nCategories=WebBrowser;', 'h.desktop'), null)
check('an editor is not a browser', B.readDesktop('[Desktop Entry]\nName=Gedit\nExec=gedit %U\nCategories=Utility;TextEditor;', 'gedit.desktop'), null)

/* Windows: reg query output, as reg.exe prints it. */
const reg = [
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome',
  '    (Default)    REG_SZ    Google Chrome',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome\\shell\\open\\command',
  '    (Default)    REG_SZ    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Microsoft Edge',
  '    (Default)    REG_SZ    Microsoft Edge',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Microsoft Edge\\shell\\open\\command',
  '    (Default)    REG_SZ    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\FIREFOX.EXE',
  '    (Default)    REG_SZ    Mozilla Firefox',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\FIREFOX.EXE\\shell\\open\\command',
  '    (Default)    REG_SZ    "C:\\Program Files\\Mozilla Firefox\\firefox.exe" -osint -url "%1"',
  ''
].join('\r\n')
check('Windows browsers from the registry', B.readRegistry(reg).map((b) => `${b.id}=${b.exec[0]}`), [
  'chrome=C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'edge=C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'firefox=C:\\Program Files\\Mozilla Firefox\\firefox.exe'
])
check('and the link is their one argument', B.readRegistry(reg)[2].exec.slice(1), ['%u'])

/* The same id on every device, from what people call them. */
const here = [{ id: 'edge', name: 'Microsoft Edge', exec: [] }, { id: 'chrome', name: 'Google Chrome', exec: [] }, { id: 'firefox', name: 'Mozilla Firefox', exec: [] }]
check('"edge"', B.findBrowser('edge', here)?.id, 'edge')
check('"MS Edge"', B.findBrowser('MS Edge', here)?.id, 'edge')
check('"google chrome"', B.findBrowser('google chrome', here)?.id, 'chrome')
check('"Firefox"', B.findBrowser('Firefox', here)?.id, 'firefox')
check('one that is not here', B.findBrowser('safari', here), null)
check('the link goes in as one argument', B.argvFor({ id: 'x', name: 'x', exec: ['/b', '--new-tab', '%u'] }, 'https://a.com/?q=1&r=2'), ['/b', '--new-tab', 'https://a.com/?q=1&r=2'])

/* Which one a link gets. */
const rules = { 'microsoft.com': 'edge', 'teams.microsoft.com': 'chrome', 'example.com': 'system' }
check('no rules, no choice: the system default', B.browserFor('https://a.com', {}, ''), '')
check('their choice for everything', B.browserFor('https://a.com', {}, 'firefox'), 'firefox')
check('a site of its own beats it', B.browserFor('https://www.microsoft.com/x', rules, 'firefox'), 'edge')
check('and covers its subdomains', B.browserFor('https://learn.microsoft.com/x', rules, 'firefox'), 'edge')
check('the most specific site wins', B.browserFor('https://teams.microsoft.com/l/meet', rules, 'firefox'), 'chrome')
check('a look-alike is not the site', B.browserFor('https://notmicrosoft.com', rules, 'firefox'), 'firefox')
check('the system default, chosen for a site', B.browserFor('https://example.com', rules, 'firefox'), 'system')
check('one asked for beats everything', B.browserFor('https://www.microsoft.com', rules, 'firefox', 'brave'), 'brave')
check('sites are kept without www', B.siteOf('https://WWW.Example.com/path'), 'example.com')
check('and typed bare', B.siteOf('teams.microsoft.com'), 'teams.microsoft.com')

/* Being served a page as one: "/extract edge <url>". */
const at = { platform: 'win32', chrome: '142.0.7444.59', now: Date.UTC(2026, 11, 10) }
check('Edge says Edg/', B.userAgentFor('edge', at).userAgent, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0')
check('and its brand', B.userAgentFor('edge', at).brands, '"Microsoft Edge";v="142", "Chromium";v="142", "Not_A Brand";v="24"')
check('Chrome is plain Chrome', /Chrome\/142\.0\.0\.0 Safari\/537\.36$/.test(B.userAgentFor('chrome', at).userAgent), true)
check('Firefox is Gecko, current by the calendar', B.userAgentFor('firefox', at).userAgent, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0')
check('and sends no brands', B.userAgentFor('firefox', at).brands, null)
check('Linux says Linux', /X11; Linux x86_64/.test(B.userAgentFor('chrome', { ...at, platform: 'linux' }).userAgent), true)
check('browser words', ['edge', 'msedge', 'Chrome', 'ff', 'firefox.com', 'example', 'default'].map((w) => B.browserWord(w)), ['edge', 'edge', 'chrome', 'firefox', null, null, null])

/* The model naming one. */
check('`in: edge` on an open block', L.readLinkRequest('# Join the call\nin: edge\nhttps://teams.microsoft.com/l/x').browser, 'edge')
check('and the link is still the link', L.readLinkRequest('# Join\nin: edge\nhttps://teams.microsoft.com/l/x').target, 'https://teams.microsoft.com/l/x')
check('`browser: firefox` on a search', L.readLinkRequest('search: cats\nbrowser: firefox').browser, 'firefox')
check('none named: none', L.readLinkRequest('https://a.com').browser, null)

/* Wired. */
const read = (p) => readFileSync(p, 'utf8')
const main = read('src/main/browsers.ts')
check('started with no shell in between', /shell: false/.test(main) && !/exec\(/.test(main.replace(/execFile\(/g, '')), true)
check('a browser that will not start falls back to the default', /the default browser instead/.test(read('src/main/browser.ts')), true)
check('the choice travels between devices', /'linkBrowser',\s*\n\s*'siteBrowsers'/.test(read('src/shared/settingsync.ts')), true)
check('the link card has the picker', /className="link-browser"/.test(read('src/renderer/src/components/LinkCard.tsx')), true)
check('/browser is a command', /name: 'browser'/.test(read('src/renderer/src/commands.ts')), true)
check('the model can name one', /`in: edge`/.test(read('src/shared/assistant.ts')), true)

console.log(`\n${count - failed}/${count} browser checks correct`)
process.exit(failed === 0 ? 0 : 1)
