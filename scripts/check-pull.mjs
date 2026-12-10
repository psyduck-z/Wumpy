/**
 * /github and /replicate (shared/pull.ts, main/github.ts, main/pulls.ts).
 *
 * "Delete the extract skill, it's useless. Use the pull from GitHub one
 * instead, call it /github." Saved where they say: "put it where I tell
 * you to put the file, like in my downloads folder."
 *
 * Run with: node scripts/check-pull.mjs
 */
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const load = async (entry, tag) => {
  const o = `.pull-check-${tag}.mjs`
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: o, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(o).href)
  rmSync(o, { force: true })
  return m
}
const X = await load('src/shared/pull.ts', 'shared')

let failed = 0
let count = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  count++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(56)} ${JSON.stringify(got)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const read = (p) => readFileSync(p, 'utf8')

/* Where it goes. */
check('nowhere said', X.readPullArgs('octocat/Hello-World'), { where: 'octocat/Hello-World', name: '', to: '' })
check('to a known folder', X.readPullArgs('octocat/Hello-World to downloads'), { where: 'octocat/Hello-World', name: '', to: 'downloads' })
check('"my downloads folder"', X.readPullArgs('o/r into my downloads folder'), { where: 'o/r', name: '', to: 'downloads' })
check('a path', X.readPullArgs('o/r to ~/code/mine'), { where: 'o/r', name: '', to: '~/code/mine' })
check('a Windows path', X.readPullArgs('o/r to C:\\Users\\me\\Desktop'), { where: 'o/r', name: '', to: 'C:\\Users\\me\\Desktop' })
check('a quoted one, with spaces', X.readPullArgs('o/r to "~/My Code"'), { where: 'o/r', name: '', to: '~/My Code' })
check('a name, either order', [X.readPullArgs('o/r as shop to desktop'), X.readPullArgs('o/r to desktop as shop')], [{ where: 'o/r', name: 'shop', to: 'desktop' }, { where: 'o/r', name: 'shop', to: 'desktop' }])
check('words that are not a place stay words', X.readPullArgs('a timer to focus with'), { where: 'a timer to focus with', name: '', to: '' })
check('here is their folder; "the desktop" is desktop', [X.placeOf('here'), X.placeOf('the desktop')], ['.', 'desktop'])

/* Which links. */
check('owner/repo', X.githubLink('octocat/Hello-World'), 'https://github.com/octocat/Hello-World')
check('typed without https', X.githubLink('github.com/o/r/tree/main/src'), 'https://github.com/o/r/tree/main/src')
check('a full link', X.githubLink('https://github.com/o/r/blob/main/a.js'), 'https://github.com/o/r/blob/main/a.js')
check('not GitHub', [X.githubLink('example.com'), X.githubLink('https://gitlab.com/o/r'), X.githubLink('~/code/x'), X.githubLink('a timer')], ['', '', '', ''])
check('a repo', X.githubTarget('https://github.com/octocat/Hello-World'), { owner: 'octocat', repo: 'Hello-World', ref: 'HEAD', path: '', kind: 'repo' })
check('with .git', X.githubTarget('https://github.com/octocat/Hello-World.git'), { owner: 'octocat', repo: 'Hello-World', ref: 'HEAD', path: '', kind: 'repo' })
check('one folder of it', X.githubTarget('https://github.com/o/r/tree/main/src/ui'), { owner: 'o', repo: 'r', ref: 'main', path: 'src/ui', kind: 'folder' })
check('a branch, all of it', X.githubTarget('https://github.com/o/r/tree/dev'), { owner: 'o', repo: 'r', ref: 'dev', path: '', kind: 'repo' })
check('one file', X.githubTarget('https://github.com/o/r/blob/main/web/index.html'), { owner: 'o', repo: 'r', ref: 'main', path: 'web/index.html', kind: 'file' })
check('a raw file', X.githubTarget('https://raw.githubusercontent.com/o/r/HEAD/a/b.js'), { owner: 'o', repo: 'r', ref: 'HEAD', path: 'a/b.js', kind: 'file' })
check('not code: a profile, an issue, a github.io site', [X.githubTarget('https://github.com/octocat'), X.githubTarget('https://github.com/o/r/issues/4'), X.githubTarget('https://octocat.github.io/x')], [null, null, null])

/* What a rebuild is called, and its page. */
check('rebuild names', [X.outputName('My Dino', 'x'), X.outputName('', 'chrome://dino'), X.outputName('', 'https://www.example.co/x'), X.outputName('', 'the pomodoro timer from my old phone')], ['my-dino', 'chrome-dino', 'example', 'pomodoro-timer-from-my-old'])
check('never over another', X.freeName('chrome-dino', '.html', (n) => ['chrome-dino.html', 'chrome-dino-2.html'].includes(n)), 'chrome-dino-3.html')
const whole = '<!DOCTYPE html>\n<html><body><canvas id=c></canvas><script>let x = 1</script></body></html>'
check('the page is the html block of the answer', X.pageIn(`Here it is.\n\n\`\`\`html\n${whole}\n\`\`\``), whole)
check('or a wumpy-write one', X.pageIn(`\`\`\`wumpy-write\n# Save it\npath: ~/x.html\n---\n${whole}\n\`\`\``), whole)
check('the biggest whole page, not a fragment', X.pageIn(`\`\`\`html\n<div>part</div>\n\`\`\`\n\`\`\`html\n${whole}\n\`\`\``), whole)
check('and none when there is none', [X.pageIn('No page here.'), X.pageIn('```html\n<div>a fragment</div>\n```')], ['', ''])

/* GitHub's archives, read. */
{
  const G = await load('src/main/github.ts', 'github')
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

/* Saved, for real, in folders made for this. */
{
  const P = await load('src/main/pulls.ts', 'pulls')
  const root = mkdtempSync(join(tmpdir(), 'wumpy-pull-check-'))
  const downloads = join(root, 'Downloads')
  const desktop = join(root, 'Desktop')
  const { gzipSync } = await import('node:zlib')
  const block512 = (b) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)])
  const header = (name, size, flag) => {
    const h = Buffer.alloc(512)
    h.write(name, 0)
    h.write('0000644\0', 100)
    h.write(size.toString(8).padStart(11, '0') + '\0', 124)
    h.write(flag, 156)
    h.write('ustar\0', 257)
    return h
  }
  const entry = (name, body) => Buffer.concat([header(name, body.length, '0'), block512(Buffer.from(body))])
  const repo = (files) => gzipSync(Buffer.concat([...files.map(([n, b]) => entry(`r-1/${n}`, b)), Buffer.alloc(1024)]))
  const get = async (url) => {
    if (/Hello-World/.test(url)) return { status: 200, body: repo([['README', 'Hello']]) }
    if (/Spoon-Knife/.test(url)) return { status: 200, body: repo([['index.html', '<h1>Spoon</h1>'], ['styles.css', 'h1{}']]) }
    if (/raw\./.test(url)) return { status: 200, body: Buffer.from('<h1>one</h1>') }
    return { status: 404, body: Buffer.alloc(0) }
  }
  const p = new P.Pulls({ record: join(root, 'pulled.json'), places: { downloads, desktop }, get })
  const run = (where, more = {}) => p.github({ where, name: '', to: '', cwd: root, anywhere: true, ...more })
  const hello = await run('octocat/Hello-World')
  check('told nowhere, Downloads, in a folder by the repo\'s own name', [hello.ok, hello.path, hello.folder, readFileSync(join(hello.path, 'README'), 'utf8')], [true, join(downloads, 'Hello-World'), true, 'Hello'])
  check('a one-file repo is still a folder, with no page to open', hello.page, '')
  check('again, beside it, not over it', (await run('octocat/Hello-World')).path, join(downloads, 'Hello-World-2'))
  const spoon = await run('https://github.com/octocat/Spoon-Knife', { to: 'desktop' })
  check('where they said, its page to open', [spoon.path, spoon.page, existsSync(join(desktop, 'Spoon-Knife', 'styles.css'))], [join(desktop, 'Spoon-Knife'), join(desktop, 'Spoon-Knife', 'index.html'), true])
  check('a path of theirs, and a name', (await run('octocat/Spoon-Knife', { to: 'code', name: 'spoon' })).path, join(root, 'code', 'spoon'))
  const one = await run('https://github.com/o/r/blob/main/index.html')
  check('a file keeps its own name', [one.path, one.folder, one.page], [join(downloads, 'index.html'), undefined, join(downloads, 'index.html')])
  check('or the file they named', (await run('https://github.com/o/r/blob/main/index.html', { to: join(root, 'game.html') })).path, join(root, 'game.html'))
  check('not GitHub says so', /not a GitHub/.test((await run('example.com')).why), true)
  check('a repo that is not there, or private, says so', /private/.test((await run('o/nope')).why), true)
  check('a place that holds credentials is refused', (await run('octocat/Hello-World', { to: '~/.ssh', anywhere: false })).ok, false)
  const words = p.rebuild({ where: 'a pomodoro timer', name: '', to: '', cwd: root, anywhere: true })
  check('/replicate: a file to come, in Downloads', words.rebuild?.file, join(downloads, 'pomodoro-timer.html'))
  check('its page is saved there from the answer', [p.savePage(words.rebuild.token, whole).ok, readFileSync(words.rebuild.file, 'utf8').trim()], [true, whole])
  check('but not by a token it never gave', p.savePage('made-up', whole).ok, false)
  check('the links to its pages open', [p.opens(pathToFileURL(spoon.page).href), p.opens(pathToFileURL(words.rebuild.file).href)], [spoon.page, words.rebuild.file])
  check('no other file does', [p.opens(pathToFileURL(join(root, 'pulled.json')).href), p.opens('file:///etc/passwd'), p.opens('https://x.com/index.html')], ['', '', ''])
  rmSync(root, { recursive: true, force: true })
}

/* Wired. */
check('/github is a command, and /extract is gone', /name: 'github'/.test(read('src/renderer/src/commands.ts')) && !/name: 'extract'/.test(read('src/renderer/src/commands.ts')), true)
check('/replicate is one too', /name: 'replicate'/.test(read('src/renderer/src/commands.ts')), true)
check('a saved page\'s link gets through the chat', /urlTransform=\{keepUrl\}/.test(read('src/renderer/src/components/Markdown.tsx')) && /if \(this\.ownPage\(url\)\)/.test(read('src/main/panel.ts')) && /pullsRef\?\.opens\(url\)/.test(read('src/main/index.ts')), true)
check('the rebuild is saved from the answer', /pageIn\(text\)/.test(read('src/renderer/src/saves.ts')), true)
check('the model knows /github', /\/github <repo>/.test(read('src/shared/assistant.ts')), true)

console.log(`\n${count - failed}/${count} pull checks correct`)
process.exit(failed === 0 ? 0 : 1)
