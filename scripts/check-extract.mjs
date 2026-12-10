/**
 * A website's code, made into a skill (shared/extract.ts).
 *
 * "Allow Wumpy to extract code or HTML, like websites I give it - even if
 * it's a local website - and make that a skill."
 *
 * Run with: node scripts/check-extract.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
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
check('"as <name>" names it', X.readExtractArgs('example.com as my site'), { where: 'example.com', name: 'my site', browser: '' })
check('without it, no name', X.readExtractArgs('localhost:5173'), { where: 'localhost:5173', name: '', browser: '' })
/* "/extract <browser> url": served the page as that browser. */
check('a browser first', X.readExtractArgs('edge https://teams.microsoft.com'), { where: 'https://teams.microsoft.com', name: '', browser: 'edge' })
check('a browser last', X.readExtractArgs('https://x.com/a in firefox'), { where: 'https://x.com/a', name: '', browser: 'firefox' })
check('a browser and a name', X.readExtractArgs('chrome example.com as my site'), { where: 'example.com', name: 'my site', browser: 'chrome' })
check('"ms edge" is not two words of site', X.readExtractArgs('msedge example.com'), { where: 'example.com', name: '', browser: 'edge' })
check('firefox.com alone is a site, not a browser', X.readExtractArgs('firefox.com'), { where: 'firefox.com', name: '', browser: '' })
check('a site that is a browser name, with a browser', X.readExtractArgs('edge firefox.com'), { where: 'firefox.com', name: '', browser: 'edge' })
check('an unknown first word is part of the place', X.readExtractArgs('~/my site/index.html'), { where: '~/my site/index.html', name: '', browser: '' })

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

/* What it is called. */
check('as asked', X.extractName('My Portfolio', 'whatever', 'https://x.com'), 'my-portfolio')
check('else the start of the title', X.extractName('', 'Acme — Fast hosting', 'https://acme.com'), 'acme-site')
check('else the host', X.extractName('', '', 'https://www.example.com/'), 'example-site')

/* The look. */
const css = ':root{--brand:#ff5a1f;--bg:#0b0b0c}body{font-family:"Inter",sans-serif;color:#ff5a1f;background:#0b0b0c}a{color:#ff5a1f}.flex.px-4{--tw-x:1}'
const d = X.readDesign(css, page)
check('colours, most used first', d.colours.slice(0, 2), ['#ff5a1f', '#0b0b0c'])
check('fonts, from CSS and Google Fonts', d.fonts, ['Inter'])
check('CSS variables', d.variables.slice(0, 2), ['--brand: #ff5a1f', '--bg: #0b0b0c'])
check('what it was built with', d.builtWith, ['Tailwind'])

/* The skill. */
const files = [{ path: 'index.html', bytes: 2048, from: 'https://acme.com/' }, { path: 'css/main.css', bytes: 900, from: 'https://acme.com/css/main.css' }]
const starter = X.starterSkill({ name: 'acme-site', title: 'Acme — Fast hosting', where: 'https://acme.com/', folder: '/skills/acme-site/source', files, design: d, when: 'today' })
check('the starter names its code folder', starter.body.includes('/skills/acme-site/source'), true)
check('and lists the files', starter.body.includes('- css/main.css (900 B)'), true)
check('and the look', starter.body.includes('#ff5a1f'), true)
check('fits in a skill', starter.body.length <= 4000, true)
check('triggers include the host', starter.triggers.includes('acme.com'), true)
const section = X.sourceSection('/skills/acme-site/source', files)
check('a rewrite that dropped the code gets it back', X.keepSource('# Acme\nUse orange.', '/skills/acme-site/source', section).endsWith(section), true)
check('one that kept it is left alone', X.keepSource(`# Acme\n${section}`, '/skills/acme-site/source', section), `# Acme\n${section}`)
const ex = X.excerpt({ title: 'Acme', where: 'https://acme.com/', html: page.replace('<h1>Hi</h1>', `<h1>Hi</h1><script>${'x'.repeat(9000)}</script>`), css: css.repeat(400), design: d, files }, 6000)
check('the excerpt leaves scripts out', ex.includes('xxxxxxxx'), false)
check('and stays near its budget', ex.length < 6800, true)

/* Wired: the command, the store, the model told. */
const read = (p) => readFileSync(p, 'utf8')
check('/extract is a command', /name: 'extract'/.test(read('src/renderer/src/commands.ts')), true)
check('the store keeps the code list on every save', /keepSource\(body, source\.folder, source\.section\)/.test(read('src/main/skills.ts')), true)
check('and removes the code with the skill', /rmSync\(join\(this\.dir, name, 'source'\)/.test(read('src/main/skills.ts')), true)
check('a page on the web is also loaded after its scripts run', /rendered\.html/.test(read('src/main/extract.ts')), true)
check('in a hidden, muted window that opens nothing', /show: false/.test(read('src/main/extract.ts')) && /setAudioMuted\(true\)/.test(read('src/main/extract.ts')) && /action: 'deny'/.test(read('src/main/extract.ts')), true)
check('the model knows it can', /\/extract <site>/.test(read('src/shared/assistant.ts')), true)

console.log(`\n${count - failed}/${count} extract checks correct`)
process.exit(failed === 0 ? 0 : 1)
