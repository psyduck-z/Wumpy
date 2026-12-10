/**
 * A page's code, saved where they say (shared/extract.ts, main/extractions.ts).
 *
 * "Allow Wumpy to extract code or HTML, like websites I give it - even if
 * it's a local website - and make that a skill."
 *
 * Run with: node scripts/check-extract.mjs
 */
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const out = '.extract-check.mjs'
await build({ entryPoints: ['src/shared/extract.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const X = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

let failed = 0
let count = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  count++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(56)} ${JSON.stringify(got)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}

/* Where: typed the way people type them. */
check('a full address', X.readTarget('https://example.com/a?b=1'), { kind: 'url', url: 'https://example.com/a?b=1' })
check('a bare site gets https', X.readTarget('example.com'), { kind: 'url', url: 'https://example.com/' })
check('a site with a path', X.readTarget('docs.foo.dev/guide'), { kind: 'url', url: 'https://docs.foo.dev/guide' })
check('a local server gets http', X.readTarget('localhost:3000'), { kind: 'url', url: 'http://localhost:3000/' })
check('and by its address', X.readTarget('127.0.0.1:8080/app'), { kind: 'url', url: 'http://127.0.0.1:8080/app' })
check('a home path is a file', X.readTarget('~/site/index.html'), { kind: 'file', path: '~/site/index.html' })
check('a Windows path is a file', X.readTarget('C:\\Users\\me\\site'), { kind: 'file', path: 'C:\\Users\\me\\site' })
check('a file: URL is a file', X.readTarget('file:///home/me/site/index.html'), { kind: 'file', path: '/home/me/site/index.html' })
check('page.html on its own is a file here', X.readTarget('page.html'), { kind: 'file', path: 'page.html' })
check('quotes and angle brackets come off', X.readTarget('<https://example.com>'), { kind: 'url', url: 'https://example.com/' })
check('a sentence is not a place', X.readTarget('make me a website'), null)
check('nothing is nothing', X.readTarget('  '), null)
check('"as <name>" names it', X.readExtractArgs('example.com as my site'), { where: 'example.com', name: 'my site', browser: '', to: '' })
check('without it, no name', X.readExtractArgs('localhost:5173'), { where: 'localhost:5173', name: '', browser: '', to: '' })
/* "/extract <browser> url": served the page as that browser. */
check('a browser first', X.readExtractArgs('edge https://teams.microsoft.com'), { where: 'https://teams.microsoft.com', name: '', browser: 'edge', to: '' })
check('a browser last', X.readExtractArgs('https://x.com/a in firefox'), { where: 'https://x.com/a', name: '', browser: 'firefox', to: '' })
check('a browser and a name', X.readExtractArgs('chrome example.com as my site'), { where: 'example.com', name: 'my site', browser: 'chrome', to: '' })
check('"ms edge" is not two words of site', X.readExtractArgs('msedge example.com'), { where: 'example.com', name: '', browser: 'edge', to: '' })
check('firefox.com alone is a site, not a browser', X.readExtractArgs('firefox.com'), { where: 'firefox.com', name: '', browser: '', to: '' })
check('a site that is a browser name, with a browser', X.readExtractArgs('edge firefox.com'), { where: 'firefox.com', name: '', browser: 'edge', to: '' })
check('an unknown first word is part of the place', X.readExtractArgs('~/my site/index.html'), { where: '~/my site/index.html', name: '', browser: '', to: '' })

/* What a page loads. */
const page = `<html><head><title>Acme — Fast hosting</title>
<link rel="stylesheet" href="/css/main.css"><link rel=icon href=favicon.ico>
<link rel="preload" as="style" href="fonts.css"><link rel="modulepreload" href="/assets/vendor.js">
<script src="app.js?v=2"></script><script>inline()</script><script src="data:text/javascript,1"></script>
<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;700' rel='stylesheet'>
</head><body><h1>Hi</h1></body></html>`
check('stylesheets and scripts, in order, nothing else', X.pageAssets(page), [
  { kind: 'css', href: '/css/main.css' },
  { kind: 'css', href: 'fonts.css' },
  { kind: 'js', href: '/assets/vendor.js' },
  { kind: 'js', href: 'app.js?v=2' },
  { kind: 'css', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;700' }
])
check('@import, both spellings', X.cssImports('@import url("a.css"); @import \'b.css\';'), ['a.css', 'b.css'])
check('the title', X.pageTitle(page, 'x'), 'Acme — Fast hosting')
check('no title: the fallback', X.pageTitle('<p>hi</p>', 'example.com'), 'example.com')

/* "Put it where I tell you to put the file, like in my downloads folder." */
check('to a known folder', X.readExtractArgs('chrome://dino to downloads'), { where: 'chrome://dino', name: '', browser: '', to: 'downloads' })
check('"my downloads folder"', X.readExtractArgs('example.com into my downloads folder'), { where: 'example.com', name: '', browser: '', to: 'downloads' })
check('a path', X.readExtractArgs('localhost:3000 to ~/sites/mine'), { where: 'localhost:3000', name: '', browser: '', to: '~/sites/mine' })
check('a Windows path', X.readExtractArgs('example.com to C:\\Users\\me\\Desktop'), { where: 'example.com', name: '', browser: '', to: 'C:\\Users\\me\\Desktop' })
check('a quoted one, with spaces', X.readExtractArgs('example.com to "~/My Sites"'), { where: 'example.com', name: '', browser: '', to: '~/My Sites' })
check('every part, any order', X.readExtractArgs('edge example.com as shop to desktop'), { where: 'example.com', name: 'shop', browser: 'edge', to: 'desktop' })
check('and the other order', X.readExtractArgs('example.com to desktop as shop in firefox'), { where: 'example.com', name: 'shop', browser: 'firefox', to: 'desktop' })
check('"in" a browser is not a place', X.readExtractArgs('example.com in edge'), { where: 'example.com', name: '', browser: 'edge', to: '' })
check('words that are not a place stay words', X.readExtractArgs('a timer to focus with'), { where: 'a timer to focus with', name: '', browser: '', to: '' })
check('here is their folder', X.placeOf('here'), '.')
check('"the desktop" is desktop', X.placeOf('the desktop'), 'desktop')

/* What it is called. */
check('as asked', X.outputName('My Portfolio', 'whatever', 'https://x.com'), 'my-portfolio')
check('a browser page by its address', X.outputName('', 'chrome://dino/', 'chrome://dino'), 'chrome-dino')
check('else the start of the title', X.outputName('', 'Acme — Fast hosting', 'https://acme.com/'), 'acme')
check('else the site', X.outputName('', '', 'https://www.example.co/x'), 'example')
check('a local server', X.outputName('', '', 'http://localhost:3000/'), 'local-site')
check('a description, its first words', X.outputName('', '', 'the pomodoro timer from my old phone'), 'pomodoro-timer-from-my-old')
check('never over another', X.freeName('chrome-dino', '.html', (n) => ['chrome-dino.html', 'chrome-dino-2.html'].includes(n)), 'chrome-dino-3.html')

/* chrome://dino, from the browser that has it. */
check('chrome://dino is the browser\'s own page', X.readTarget('chrome://dino'), { kind: 'internal', url: 'chrome://dino' })
check('and edge://, about:', [X.readTarget('edge://settings')?.kind, X.readTarget('about:config')?.kind], ['internal', 'internal'])
check('a site is still a site', X.readTarget('chrome.google.com')?.kind, 'url')
check('chrome:// from Chrome first, then the ones built on it', X.browserOrder('chrome://dino'), ['chrome', 'chromium', 'brave', 'edge', 'vivaldi', 'opera'])
check('edge:// only from Edge', X.browserOrder('edge://surf'), ['edge'])
const dino = '<html><head><style>.a{background:url(data:image/png;base64,AAAA)}</style></head><body><img src="data:image/png;base64,BBBB"><script>const t = `<img src="${x}">`; load("chrome://resources/x.js")</script></body></html>'
check('a page with its pictures inside runs from a file', X.selfContained(dino), { ok: true, why: '' })
check('one built from the browser\'s parts does not', X.selfContained('<html><head><script type="module" src="chrome://resources/js/app.js"></script></head></html>').ok, false)
check('nor one with a picture of the browser\'s', X.selfContained('<img src="chrome://theme/IDR_X">').ok, false)
check('says why it is rebuilt', [/built into the browser/.test(X.rebuildWhy(X.readTarget('chrome://dino'), '')), /could not be had \(refused\)/.test(X.rebuildWhy(X.readTarget('example.com'), 'refused.'))], [true, true])

/* The rebuild's page, from the answer. */
const whole = '<!DOCTYPE html>\n<html><body><canvas id=c></canvas><script>let x = 1</script></body></html>'
check('the page is the html block of the answer', X.pageIn(`Here it is.\n\n\`\`\`html\n${whole}\n\`\`\``), whole)
check('or a wumpy-write one', X.pageIn(`\`\`\`wumpy-write\n# Save it\npath: ~/x.html\n---\n${whole}\n\`\`\``), whole)
check('the biggest whole page, not a fragment', X.pageIn(`\`\`\`html\n<div>part</div>\n\`\`\`\n\`\`\`html\n${whole}\n\`\`\``), whole)
check('and none when there is none', [X.pageIn('No page here.'), X.pageIn('```html\n<div>a fragment</div>\n```')], ['', ''])

/* "Pull code and HTML things and extract them from GitHub." */
check('a repo', X.githubTarget('https://github.com/octocat/Hello-World'), { owner: 'octocat', repo: 'Hello-World', ref: 'HEAD', path: '', kind: 'repo' })
check('typed bare, with .git', X.githubTarget(X.readTarget('github.com/octocat/Hello-World.git').url), { owner: 'octocat', repo: 'Hello-World', ref: 'HEAD', path: '', kind: 'repo' })
check('one folder of it', X.githubTarget('https://github.com/o/r/tree/main/src/ui'), { owner: 'o', repo: 'r', ref: 'main', path: 'src/ui', kind: 'folder' })
check('a branch, all of it', X.githubTarget('https://github.com/o/r/tree/dev'), { owner: 'o', repo: 'r', ref: 'dev', path: '', kind: 'repo' })
check('one file', X.githubTarget('https://github.com/o/r/blob/main/web/index.html'), { owner: 'o', repo: 'r', ref: 'main', path: 'web/index.html', kind: 'file' })
check('a raw file', X.githubTarget('https://raw.githubusercontent.com/o/r/HEAD/a/b.js'), { owner: 'o', repo: 'r', ref: 'HEAD', path: 'a/b.js', kind: 'file' })
check('not code: a profile, an issue, a github.io site', [X.githubTarget('https://github.com/octocat'), X.githubTarget('https://github.com/o/r/issues/4'), X.githubTarget('https://octocat.github.io/x')], [null, null, null])
{
  const G = await (async () => {
    const o = '.github-check.mjs'
    await build({ entryPoints: ['src/main/github.ts'], bundle: true, platform: 'node', format: 'esm', outfile: o, logLevel: 'error', alias: { '@shared': './src/shared' } })
    const m = await import(pathToFileURL(o).href)
    rmSync(o, { force: true })
    return m
  })()
  /* A tar as GitHub makes them: a pax global header, the repo-<commit>/ folder, a pax long name. */
  const block512 = (b) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)])
  const header = (name, size, flag) => {
    const h = Buffer.alloc(512)
    h.write(name.slice(0, 100), 0)
    h.write('0000644\0', 100)
    h.write(size.toString(8).padStart(11, '0') + '\0', 124)
    h.write(flag, 156)
    h.write('ustar\0', 257)
    h.write('00', 263)
    h.write('        ', 148)
    let sum = 0
    for (const b of h) sum += b
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
    return h
  }
  const entry = (name, body, flag = '0') => Buffer.concat([header(name, body.length, flag), block512(Buffer.from(body))])
  const pax = (record) => entry('pax_header', record, 'x')
  const long = 'r-abc123/src/' + 'deep/'.repeat(25) + 'far.js'
  const tar = Buffer.concat([
    entry('pax_global_header', '52 comment=abc123\n', 'g'),
    entry('r-abc123/', '', '5'),
    entry('r-abc123/index.html', '<h1>hi</h1>'),
    entry('r-abc123/src/app.js', 'run()'),
    pax(`${long.length + 7 + String(long.length + 7).length} path=${long}\n`),
    entry('r-abc123/src/ignored-short-name.js', 'far()'),
    entry('r-abc123/../escape.txt', 'no'),
    entry('r-abc123/link', '', '2'),
    Buffer.alloc(1024)
  ])
  const { gzipSync } = await import('node:zlib')
  const asked = []
  const get = async (url) => (asked.push(url), /nope/.test(url) ? { status: 404, body: Buffer.alloc(0) } : { status: 200, body: /raw\./.test(url) ? Buffer.from('let a = 1') : gzipSync(tar) })
  const root = mkdtempSync(join(tmpdir(), 'wumpy-gh-check-'))
  const all = await G.githubCode({ owner: 'o', repo: 'r', ref: 'HEAD', path: '', kind: 'repo' }, join(root, 'all'), get)
  check('a repo: one download, from codeload', asked[0], 'https://codeload.github.com/o/r/tar.gz/HEAD')
  check('every file, the page first, its long names whole', all.files.map((f) => f.path), ['index.html', 'src/app.js', 'src/' + 'deep/'.repeat(25) + 'far.js'])
  check('and written', [readFileSync(join(root, 'all', 'src', 'app.js'), 'utf8'), existsSync(join(root, 'escape.txt')), existsSync(join(root, 'all', 'link'))], ['run()', false, false])
  const part = await G.githubCode({ owner: 'o', repo: 'r', ref: 'main', path: 'src', kind: 'folder' }, join(root, 'part'), get)
  check('a folder: only it, from its own top', [part.title, part.files.map((f) => f.path).sort()[0], existsSync(join(root, 'part', 'index.html'))], ['src', 'app.js', false])
  check('a folder that is not there says so', (await G.githubCode({ owner: 'o', repo: 'r', ref: 'main', path: 'nothing', kind: 'folder' }, join(root, 'x'), get)).ok, false)
  const file = await G.githubCode({ owner: 'o', repo: 'r', ref: 'main', path: 'a/b.js', kind: 'file' }, join(root, 'f'), get)
  check('a file: from raw, by its own name', [asked.at(-1), file.files[0].path, readFileSync(join(root, 'f', 'b.js'), 'utf8')], ['https://raw.githubusercontent.com/o/r/main/a/b.js', 'b.js', 'let a = 1'])
  check('a repo that is not there, or private, says so', /no o\/nope.*private/.test((await G.githubCode({ owner: 'o', repo: 'nope', ref: 'HEAD', path: '', kind: 'repo' }, join(root, 'n'), get)).why), true)
  check('no path out of the folder', [G.safeJoin(root, '../x'), G.safeJoin(root, '/etc/x'), G.safeJoin(root, 'a//b'), G.safeJoin(root, 'C:/x')], [null, null, null, null])
  rmSync(root, { recursive: true, force: true })
}

/* Skills /extract made before: their code stays listed. */
const files = [{ path: 'index.html', bytes: 2048, from: 'https://acme.com/' }, { path: 'css/main.css', bytes: 900, from: 'https://acme.com/css/main.css' }]
const section = X.sourceSection('/skills/acme-site/source', files)
check('a rewrite that dropped the code gets it back', X.keepSource('# Acme\nUse orange.', '/skills/acme-site/source', section).endsWith(section), true)
check('one that kept it is left alone', X.keepSource(`# Acme\n${section}`, '/skills/acme-site/source', section), `# Acme\n${section}`)

/* Saved, for real, in folders made for this. */
{
  const E = await (async () => {
    const o = '.extractions-check.mjs'
    await build({ entryPoints: ['src/main/extractions.ts'], bundle: true, platform: 'node', format: 'esm', outfile: o, logLevel: 'error', alias: { '@shared': './src/shared' } })
    const m = await import(pathToFileURL(o).href)
    rmSync(o, { force: true })
    return m
  })()
  const root = mkdtempSync(join(tmpdir(), 'wumpy-extract-check-'))
  const downloads = join(root, 'Downloads')
  const desktop = join(root, 'Desktop')
  const site = async (where, folder) => {
    if (/blocked/.test(where)) return { ok: false, why: 'Could not load it.', title: '', where, files: [] }
    if (/nofile/.test(where)) return { ok: false, why: 'There is no page there.', title: '', where, files: [] }
    mkdirSync(join(folder, 'css'), { recursive: true })
    writeFileSync(join(folder, 'index.html'), '<link rel=stylesheet href="css/a.css"><h1>Acme</h1>')
    if (/chrome:/.test(where)) return { ok: true, title: 'chrome://dino/', where, files: [{ path: 'index.html', bytes: 50, from: where }], from: 'Chromium' }
    writeFileSync(join(folder, 'css', 'a.css'), 'h1{color:red}')
    return { ok: true, title: 'Acme — hosting', where, files: [{ path: 'index.html', bytes: 50, from: where }, { path: 'css/a.css', bytes: 13, from: where }] }
  }
  const x = new E.Extractions({ record: join(root, 'extracted.json'), places: { downloads, desktop }, fetchSite: site })
  const run = (where, more = {}) => x.run({ where, name: '', to: '', cwd: root, as: null, rebuild: false, anywhere: true, ...more })
  const one = await run('chrome://dino')
  check('told nowhere, a one-file page is one file in Downloads', [one.ok, one.path, existsSync(one.path), one.from, one.folder], [true, join(downloads, 'chrome-dino.html'), true, 'Chromium', undefined])
  check('no skill, no folder of parts', existsSync(join(downloads, 'chrome-dino')), false)
  check('again, beside it, not over it', (await run('chrome://dino')).path, join(downloads, 'chrome-dino-2.html'))
  const many = await run('https://acme.com/', { to: 'desktop' })
  check('a page with parts, in a folder of its own where they said', [many.path, existsSync(join(desktop, 'acme', 'css', 'a.css')), many.page], [join(desktop, 'acme'), true, join(desktop, 'acme', 'index.html')])
  check('a path of theirs', (await run('https://acme.com/', { to: 'mine/sites', name: 'shop' })).path, join(root, 'mine', 'sites', 'shop'))
  check('the file they named', (await run('chrome://dino', { to: join(root, 'game.html') })).path, join(root, 'game.html'))
  check('a place that holds credentials is refused', (await run('chrome://dino', { to: '~/.ssh', anywhere: false })).ok, false)
  check('a local file that is not there says so', (await run('./nofile.html')).ok, false)
  const blocked = await run('https://blocked.example/')
  check('a site that will not be copied is rebuilt instead', [blocked.ok, Boolean(blocked.rebuild?.token), blocked.path], [true, true, join(downloads, 'blocked.html')])
  const words = await run('a pomodoro timer', { rebuild: true })
  check('and a description is rebuilt', words.rebuild?.file, join(downloads, 'pomodoro-timer.html'))
  check('its page is saved there from the answer', [x.savePage(words.rebuild.token, whole).ok, readFileSync(words.rebuild.file, 'utf8').trim()], [true, whole])
  check('but not by a token it never gave', x.savePage('made-up', whole).ok, false)
  check('the links to its pages open', [x.opens(pathToFileURL(one.path).href), x.opens(pathToFileURL(words.rebuild.file).href)], [one.path, words.rebuild.file])
  check('no other file does', [x.opens(pathToFileURL(join(root, 'extracted.json')).href), x.opens('file:///etc/passwd'), x.opens('https://acme.com/index.html')], ['', '', ''])
  const ghSite = async (where, folder) => {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, /blob/.test(where) ? 'index.html' : 'README'), 'hi')
    return /blob/.test(where)
      ? { ok: true, title: 'index.html', where, files: [{ path: 'index.html', bytes: 2, from: where }], from: 'GitHub' }
      : { ok: true, title: 'Hello-World', where, files: [{ path: 'README', bytes: 2, from: where }], from: 'GitHub' }
  }
  const y = new E.Extractions({ record: join(root, 'extracted2.json'), places: { downloads }, fetchSite: ghSite })
  const yrun = (where) => y.run({ where, name: '', to: '', cwd: root, as: null, rebuild: false, anywhere: true })
  const hello = await yrun('https://github.com/octocat/Hello-World')
  check('a one-file repo is still a folder, by the repo\'s own name', [hello.path, hello.folder], [join(downloads, 'Hello-World'), true])
  check('a GitHub file keeps its own name, even index.html', (await yrun('https://github.com/o/r/blob/main/index.html')).path, join(downloads, 'index.html'))
  rmSync(root, { recursive: true, force: true })
}

const read = (p) => readFileSync(p, 'utf8')
/* Wired: the command, the store, the model told. */
check('/extract is a command', /name: 'extract'/.test(read('src/renderer/src/commands.ts')), true)
check('/replicate is one too', /name: 'replicate'/.test(read('src/renderer/src/commands.ts')), true)
check('an old extracted skill keeps its code list', /keepSource\(body, source\.folder, source\.section\)/.test(read('src/main/skills.ts')), true)
check('a browser page is asked for with its scripts off', /setScriptExecutionDisabled/.test(read('src/main/browsercopy.ts')) && /--headless/.test(read('src/main/browsercopy.ts')), true)
check('a saved page\'s link gets through the chat', /urlTransform=\{keepUrl\}/.test(read('src/renderer/src/components/Markdown.tsx')) && /if \(this\.ownPage\(url\)\)/.test(read('src/main/panel.ts')) && /extractionsRef\?\.opens\(url\)/.test(read('src/main/index.ts')), true)
check('the rebuild is saved from the answer', /pageIn\(text\)/.test(read('src/renderer/src/saves.ts')), true)
check('a page on the web is also loaded after its scripts run', /rendered\.html/.test(read('src/main/extract.ts')), true)
check('in a hidden, muted window that opens nothing', /show: false/.test(read('src/main/extract.ts')) && /setAudioMuted\(true\)/.test(read('src/main/extract.ts')) && /action: 'deny'/.test(read('src/main/extract.ts')), true)
check('the model knows it can', /\/extract <site>/.test(read('src/shared/assistant.ts')), true)

console.log(`\n${count - failed}/${count} extract checks correct`)
process.exit(failed === 0 ? 0 : 1)
