/**
 * Memory between paired devices (@shared/memorysync, main/memoryshare.ts):
 * "make memory sync". The merge rules, then two devices for real over
 * main/lansync.ts on this machine's loopback.
 *
 * Run with: node scripts/check-memorysync.mjs
 */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(66)} ${String(JSON.stringify(got)).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const M = await load('src/shared/memorysync.ts', 'memorysync')
const S = await load('src/main/memoryshare.ts', 'memoryshare')
const L = await load('src/main/lansync.ts', 'memlan')

const h = (w) => createHash('sha256').update(`wumpy memory ${w}`).digest('hex')
const shared = (lines, marks = {}) => ({ v: 1, lines, marks })

/* ----------------------------------------------------------- the merge */

let m = M.mergeMemory('- Likes tea\n- Projects live on D:', {}, shared(['- Works nights', '- likes tea.']), h)
check('a union: a fact from either is on both, written once', m.text, '- Likes tea\n- Projects live on D:\n- Works nights')
check('and said', [m.added, m.removed], [['Works nights'], []])

m = M.mergeMemory('- Likes tea\n- Lives in Leeds', {}, shared(['- Likes tea'], { [h('lives in leeds')]: { at: 10, gone: true } }), h)
check('a fact forgotten there is forgotten here', [m.text, m.removed], ['- Likes tea', ['Lives in Leeds']])

m = M.mergeMemory('- Likes tea\n- Lives in Leeds', { [h('lives in leeds')]: { at: 20, gone: false } }, shared(['- Likes tea'], { [h('lives in leeds')]: { at: 10, gone: true } }), h)
check('remembered again since: the newer word wins, it stays', m.text, '- Likes tea\n- Lives in Leeds')

m = M.mergeMemory('- Likes tea', { [h('lives in leeds')]: { at: 30, gone: true } }, shared(['- Likes tea', '- Lives in Leeds']), h)
check('one forgotten here does not come back from a device that has it', m.text, '- Likes tea')

const mine = '# About me\n\n- Likes tea\n\nNotes kept by hand'
m = M.mergeMemory(mine, {}, shared(['- Likes tea', 'Notes kept by hand']), h)
check('nothing new: the file is left exactly as it was', [m.text, m.added, m.removed], [mine.trim(), [], []])

check('readMemory keeps only well-formed lines and marks', M.readMemory(JSON.stringify({ v: 1, lines: ['ok line', 7, 'two\nlines', '   ', 'x'.repeat(2000)], marks: { nothex: { at: 1, gone: true }, [h('a')]: { at: 'x', gone: true }, [h('b')]: { at: 3, gone: false } } })), shared(['ok line'], { [h('b')]: { at: 3, gone: false } }))
check('and refuses what is not memory', [M.readMemory('junk'), M.readMemory('{"v":2,"lines":[]}'), M.readMemory('---\nname: x\n---')], [null, null, null])

check('marksBetween: a line gone and one added, by the hash of its words', M.marksBetween('- A\n- B', '- a.\n- C', h, 99), { [h('b')]: { at: 99, gone: true }, [h('c')]: { at: 99, gone: false } })
check('a mark never holds the fact', /tea/i.test(JSON.stringify(M.marksBetween('', '- Likes tea', h, 1))), false)

const one = M.shareMemory('- A\n- B', {}, h)
check('the same facts in another order: the same hash, so nothing to sync', one.hash, M.shareMemory('- B\n- A', {}, h).hash)
check('a forgotten line changes the hash, so the others hear of it', one.hash === M.shareMemory('- A\n- B', { [h('c')]: { at: 5, gone: true } }, h).hash, false)
check('memoryWords says what happened', M.memoryWords(['Works nights'], ['Lives in Leeds']), 'remembered "Works nights"; forgot "Lives in Leeds"')

/* ------------------------------------------- MemoryShare on a real file */

const root = mkdtempSync(join(tmpdir(), 'wumpy-mem-'))
function notesFile(text = '') {
  const n = {
    text,
    read: () => n.text.trim(),
    write: (t) => {
      n.text = t.trim() ? `${t.trim()}\n` : ''
      return { ok: true }
    },
    path: () => join(root, 'missing-context.md')
  }
  return n
}
{
  const notes = notesFile('- Likes tea\n')
  const share = new S.MemoryShare(mkdtempSync(join(root, 'one-')), notes)
  check('what was kept before sharing counts as kept', JSON.parse(share.view().text).lines, ['- Likes tea'])
  notes.text = '- Likes coffee\n'
  check('an edit by hand in Notepad is noticed', share.observe(), true)
  check('as one fact gone and one kept', Object.values(JSON.parse(share.view().text).marks).map((x) => x.gone).sort(), [false, true])
}
{
  /* What failed on Windows CI: the other device's "kept" dated the same
     millisecond as the forget here (or after it - an mtime can read ahead of
     the clock), so the forget lost and the fact came back. Made certain by a
     "kept" from a minute in the future. */
  const notes = notesFile('- Likes tea\n')
  const here = new S.MemoryShare(mkdtempSync(join(root, 'tie-')), notes)
  const ahead = Date.now() + 60_000
  const theirs = JSON.parse(here.view().text)
  theirs.lines.push('- Lives in Leeds')
  for (const m of Object.values(theirs.marks)) m.at = ahead
  here.take(JSON.stringify(theirs))
  const kept = Object.entries(JSON.parse(here.view().text).marks)
  notes.text = '- Lives in Leeds\n'
  here.observe()
  const after = JSON.parse(here.view().text).marks
  const tea = kept.find(([, m]) => m.at === ahead)?.[0]
  check('a forget made here is newer than any mark it has seen, whatever the clock', tea && after[tea].gone && after[tea].at > ahead, true)
}

/* ------------------------------------------------ two devices, for real */

function device(name, port, others, notes) {
  const dir = mkdtempSync(join(root, `${name}-`))
  const share = new S.MemoryShare(dir, notes)
  const said = []
  const lan = new L.LanSync({
    dir,
    store: {
      syncView: () => {
        const v = share.view()
        return v ? { '@memory': v } : {}
      },
      put: (name, text) => {
        if (name !== '@memory') return false
        const took = share.take(text)
        if (took.added.length || took.removed.length) said.push(M.memoryWords(took.added, took.removed))
        return took.ok
      },
      drop: () => false
    },
    name,
    log: (l) => process.env.LANLOG && console.log(name, l),
    changed: () => undefined,
    note: () => undefined,
    port: 0,
    udpPort: port,
    targets: () => others.map((p) => ({ address: '127.0.0.1', port: p })),
    quick: true
  })
  return { lan, share, notes, said }
}
const udp = { a: 48100 + Math.floor(Math.random() * 50), b: 48160 + Math.floor(Math.random() * 30) }
const desk = device('desk', udp.a, [udp.b], notesFile('- Likes tea\n- Lives in Leeds\n'))
const laptop = device('laptop', udp.b, [udp.a], notesFile('- Works nights\n'))
await desk.lan.start()
await laptop.lan.start()
const paired = await laptop.lan.join(desk.lan.show().code)
check('the two pair, and sync as they do', paired.ok, true)
check('after a sync each has both devices\' facts', [desk.notes.read(), laptop.notes.read()], ['- Likes tea\n- Lives in Leeds\n- Works nights', '- Works nights\n- Likes tea\n- Lives in Leeds'])
check('and the device that received them says what came', laptop.said.at(-1) ?? desk.said.at(-1), 'remembered "Likes tea", "Lives in Leeds"')

/* Forgotten on the laptop (<forget>, Settings or Notepad - all the same). */
laptop.notes.text = '- Works nights\n- Likes tea\n'
await laptop.lan.syncAll()
check('a fact forgotten on one is forgotten on the other', desk.notes.read(), '- Likes tea\n- Works nights')
await desk.lan.syncAll()
check('and stays forgotten', laptop.notes.read(), '- Works nights\n- Likes tea')

/* Remembered again later on the desk: it comes back everywhere. */
await new Promise((r) => setTimeout(r, 5))
desk.notes.text = '- Likes tea\n- Works nights\n- Lives in Leeds\n'
await desk.lan.syncAll()
check('remembered again later: back on both', laptop.notes.read(), '- Works nights\n- Likes tea\n- Lives in Leeds')

/* A different fact on each since the last sync: both kept. */
desk.notes.text += '- Has two GPUs\n'
laptop.notes.text += '- Prefers celsius\n'
await laptop.lan.syncAll()
check('a different fact on each: both kept on both', [desk.notes.read().split('\n').length, laptop.notes.read().split('\n').length], [5, 5])
const again = await desk.lan.syncAll()
check('then nothing new either way', again.map((r) => r.ok), [true])

desk.lan.stop()
laptop.lan.stop()

/* ------------------------------------------------------------ the wiring */

const lan = readFileSync('src/main/lansync.ts', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
const gist = readFileSync('src/main/skillsync.ts', 'utf8')
check('merged both ways in one sync, like settings', /const MERGED = new Set\(\['@settings', '@memory'\]\)/.test(lan), true)
check('never to GitHub', /memory|ContextStore|notes/i.test(gist.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false)
check('only while sharing memory is on, both ways', /shareMemory'\) !== false \? memoryShare\.view\(\)/.test(main) && /name === SHARED_MEMORY\) \{\s+if \(settings\.get\('shareMemory'\) === false\) return false/.test(main), true)
check('a change here tells the others at once', (main.match(/shareMemoryNow\(\)/g) ?? []).length, 2)

rmSync(root, { recursive: true, force: true })
console.log(failed ? `\n${failed} memory sync checks FAILED` : '\nall memory sync checks pass')
process.exit(failed ? 1 : 0)
