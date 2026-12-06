/**
 * Skills over Wi-Fi (src/main/lansync.ts): two devices, for real, over
 * localhost - SPAKE2 agrees only on the same code, a wrong code fails and
 * three of them end it, the right one pairs both, and from then on a skill
 * made, changed or deleted on one reaches the other by itself. A device that
 * was never paired gets nothing.
 *
 * Run with: node scripts/check-lansync.mjs
 */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { createConnection } from 'node:net'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(62)} ${JSON.stringify(got)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}

const root = mkdtempSync(join(tmpdir(), 'wumpy-lan-'))
const out = join(process.cwd(), '.lansync-check.mjs')
await build({ entryPoints: ['src/main/lansync.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
const L = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

/* ------------------------------------------------------------- SPAKE2 */

let t = Date.now()
const s1 = L.spakeStart('482913', true)
const t1 = L.spakeStart('482913', false)
const ids = { shows: 'a', types: 'b' }
const k1 = L.spakeFinish(s1, t1.msg, ids)
const k2 = L.spakeFinish(t1, s1.msg, ids)
check('the same code: both get the same key', k1.equals(k2), true)
const wrong = L.spakeStart('482914', false)
check('a different code: different keys', L.spakeFinish(s1, wrong.msg, ids).equals(L.spakeFinish(wrong, s1.msg, ids)), false)
check('a value outside the group is refused', L.spakeFinish(s1, 1n, ids), null)
check('zero is refused too', L.spakeFinish(s1, 0n, ids), null)
check('the halves differ every time', L.spakeStart('482913', true).msg !== s1.msg, true)
console.log(`     (one exchange took ${Date.now() - t} ms)`)
check('"482 913" reads as a code', L.pairCode('482 913'), '482913')
check('"48291" is not a code', L.pairCode('48291'), null)

/* ---------------------------------------------------- two devices, for real */

function store() {
  const skills = new Map()
  const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)
  return {
    skills,
    write(name, body, at = Date.now()) {
      skills.set(name, { text: `---\nname: ${name}\ndescription: ${body}\n---\n${body}\n`, at })
    },
    syncView() {
      const o = {}
      for (const [n, v] of skills) o[n] = { text: v.text, hash: hash(v.text), at: v.at }
      return o
    },
    put(name, text) {
      skills.set(name, { text, at: Date.now() })
      return true
    },
    drop(name) {
      return skills.delete(name)
    }
  }
}

const udp = { a: 47900 + Math.floor(Math.random() * 50), b: 47960 + Math.floor(Math.random() * 30), c: 47995 }
const notes = []
/* Which build each says it runs, and who was asked to update ("also allow us to sync versions"). */
const builds = {
  desk: { version: '0.1.0', commit: 'aaaaaaa', committed: '2026-11-29T12:00:00Z', platform: 'linux' },
  laptop: { version: '0.1.90', commit: 'bbbbbbb', committed: '2026-11-28T12:00:00Z', platform: 'win32' }
}
const updates = []
const wants = []
/* The gallery each keeps ("keep images safe"): in memory, as main/gallery.ts would. */
function pictureStore() {
  const kept = new Map()
  const gone = []
  return {
    kept,
    syncList: () => ({ ids: [...kept.keys()], gone: [...gone] }),
    read: (id) => kept.get(id) ?? null,
    take(id, facts, bytes) {
      if (kept.has(id) || gone.includes(id)) return false
      kept.set(id, { facts, bytes })
      return true
    },
    forget(ids) {
      let n = 0
      for (const id of ids) {
        if (kept.delete(id)) n++
        if (!gone.includes(id)) gone.push(id)
      }
      return n
    },
    remove(id) {
      kept.delete(id)
      gone.push(id)
    }
  }
}
const galleries = {}
/* API keys, as main/keys.ts keeps them, with the real merge (@shared/keysync). */
const keyrings = {}
const { createHash: keyDigest } = await import('node:crypto')
function keyring(keys = {}) {
  const r = { keys, marks: {} }
  return {
    r,
    set: () => structuredClone(r),
    take: (set) => {
      r.keys = structuredClone(set.keys)
      r.marks = structuredClone(set.marks)
    },
    hash: (k) => keyDigest('sha256').update(`wumpy key ${k}`).digest('hex'),
    valid: (provider, key) => provider === 'nvidia' && key.startsWith('nvapi-')
  }
}
function device(name, port, others, st) {
  const lan = new L.LanSync({
    dir: mkdtempSync(join(root, `${name}-`)),
    store: st,
    name,
    log: (l) => process.env.LANLOG && console.log(name, l),
    changed: () => undefined,
    note: (text) => notes.push(`${name}: ${text}`),
    port: 0,
    udpPort: port,
    targets: () => others.map((p) => ({ address: '127.0.0.1', port: p })),
    quick: true,
    build: () => builds[name] ?? null,
    update: (from, want) => updates.push(`${name} asked by ${from}`) && wants.push(want?.commit ?? null),
    pictures: () => galleries[name] ?? null,
    keys: () => keyrings[name] ?? null,
    diagnostics: () => `the log of ${name}\n`.repeat(3)
  })
  return lan
}
const sa = store()
const sb = store()
sa.write('standup', 'The morning standup')
sb.write('recipe', 'How I like recipes written')
const A = device('desk', udp.a, [udp.b, udp.c], sa)
const B = device('laptop', udp.b, [udp.a, udp.c], sb)
await A.start()
await B.start()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await wait(50)
  }
  return false
}

const shown = A.show()
check('a code is six digits', /^\d{6}$/.test(shown.code), true)
const bad = String((Number(shown.code) + 1) % 1_000_000).padStart(6, '0')
const r1 = await B.join(bad)
check('a wrong code does not pair', [r1.ok, r1.message], [false, 'That code did not match.'])
check('nobody is paired after a wrong code', [A.peers().length, B.peers().length], [0, 0])

const r2 = await B.join(shown.code)
check('the right code pairs', r2.ok, true)
check('it says who with, and what moved', r2.message.replace(/\/\w+/g, '/x'), 'Paired with **desk**: received /x; sent /x.')
check('both know each other', [A.peers().map((p) => p.name), B.peers().map((p) => p.name)], [['laptop'], ['desk']])
check('the one showing the code is told', notes.includes('desk: Paired with **laptop**. Skills sync over Wi-Fi now.'), true)
check('the first sync swapped both skills', [[...sa.skills.keys()].sort(), [...sb.skills.keys()].sort()], [['recipe', 'standup'], ['recipe', 'standup']])

/* By itself, from here on. */
sa.write('hangman', 'Playing hangman out loud')
A.nudge()
check('a new skill on one reaches the other by itself', await until(() => sb.skills.has('hangman')), true)
sb.write('standup', 'The morning standup, shorter', Date.now() + 1000)
B.nudge()
check('an edit on the other comes back by itself', await until(() => sa.skills.get('standup')?.text.includes('shorter')), true)
sa.drop('recipe')
A.nudge()
check('a deletion follows', await until(() => !sb.skills.has('recipe')), true)
check('and nothing else was lost', [[...sa.skills.keys()].sort(), [...sb.skills.keys()].sort()], [['hangman', 'standup'], ['hangman', 'standup']])
const now = await A.syncAll()
check('/sync now: up to date', now.map((r) => r.message), ['nothing new either way'])

/* Pictures: "keep images safe". Big enough to go in several pieces. */
{
  galleries.desk = pictureStore()
  galleries.laptop = pictureStore()
  const big = Buffer.alloc(300 * 1024 + 17)
  for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) & 255
  const pig = '0b5f8d1e-2c3a-4b6d-9e8f-102938475601'
  const fox = '7c1d2e3f-4a5b-4c6d-8e9f-a0b1c2d3e4f5'
  galleries.desk.kept.set(pig, { facts: { prompt: 'a pig, plain white background', model: 'flux', addedAt: 1764590000000, name: 'pig.jpg' }, bytes: big })
  const first = await A.syncAll()
  const got = galleries.laptop.kept.get(pig)
  check('a kept picture reaches the other device', Boolean(got), true)
  check('every byte of it, across pieces', got ? Buffer.compare(got.bytes, big) === 0 : false, true)
  check('with what it was drawn from', got?.facts, { prompt: 'a pig, plain white background', model: 'flux', addedAt: 1764590000000, name: 'pig.jpg' })
  check('and /sync now says so', first.map((r) => r.message), ['1 picture sent'])
  galleries.laptop.kept.set(fox, { facts: { prompt: 'a fox', addedAt: 1764590001000, name: '../../evil\u0000.sh' }, bytes: Buffer.from('fox') })
  B.nudge()
  check('one kept on the other comes back by itself', await until(() => galleries.desk.kept.has(fox)), true)
  check('a name from the wire is made safe', galleries.desk.kept.get(fox)?.facts.name, 'picture.jpg')
  galleries.laptop.remove(pig)
  B.nudge()
  check('a picture deleted on one is deleted on the other', await until(() => !galleries.desk.kept.has(pig)), true)
  await A.syncAll()
  check('and not brought back by the next sync', [galleries.desk.kept.has(pig), galleries.laptop.kept.has(pig)], [false, false])
  check('the rest stays', [[...galleries.desk.kept.keys()], [...galleries.laptop.kept.keys()]], [[fox], [fox]])
  /* With sharing it off on one, nothing moves (and the skills still sync). */
  const off = galleries.laptop
  galleries.laptop = undefined
  galleries.desk.kept.set(pig.replace('0b', '1b'), { facts: { prompt: 'x', addedAt: 1, name: 'x.jpg' }, bytes: Buffer.from('x') })
  const quiet = await A.syncAll()
  check('sharing the gallery off on one: no pictures move', [quiet[0].ok, off.kept.size], [true, 1])
  galleries.desk = undefined
  check('readFacts: no facts, no picture', L.readFacts(null), null)
}

/* API keys: "allow devices to sync keys, because I lost 2 keys". */
{
  const k1 = 'nvapi-' + 'a'.repeat(40)
  const k2 = 'nvapi-' + 'b'.repeat(40)
  const k3 = 'nvapi-' + 'c'.repeat(40)
  keyrings.desk = keyring({ nvidia: [k1, k2, k3] })
  keyrings.laptop = keyring({ nvidia: [k1] })
  const first = await A.syncAll()
  check('the keys one device lost come back from the other', keyrings.laptop.r.keys.nvidia, [k1, k2, k3])
  check('and /sync now says how many, never which', first.map((r) => r.message), ['2 API keys sent'])
  check('the message names no key', /nvapi-/.test(JSON.stringify(first)), false)
  /* Taken out by hand on the laptop: a mark, as main/keys.ts writes one. */
  keyrings.laptop.r.keys.nvidia = [k1, k3]
  keyrings.laptop.r.marks[keyrings.laptop.hash(k2)] = { at: Date.now(), gone: true }
  B.nudge()
  check('a key dropped on one goes from the other', await until(() => !keyrings.desk.r.keys.nvidia.includes(k2)), true)
  await A.syncAll()
  check('and does not come back', [keyrings.desk.r.keys.nvidia, keyrings.laptop.r.keys.nvidia], [[k1, k3], [k1, k3]])
  /* Junk from the other side is not taken. */
  keyrings.laptop.r.keys.nvidia.push('not-a-key-at-all-but-long')
  keyrings.laptop.r.keys.evil = ['nvapi-' + 'd'.repeat(40)]
  await B.syncAll()
  check('a key of the wrong shape or provider is not taken', [keyrings.desk.r.keys.nvidia, keyrings.desk.r.keys.evil], [[k1, k3], undefined])
  /* Sharing off on one: nothing moves. */
  const off = keyrings.laptop
  keyrings.laptop = undefined
  keyrings.desk.r.keys.nvidia.push(k2.replace('b', 'e'))
  await A.syncAll()
  check('sharing keys off on one: no keys move', off.r.keys.nvidia.length, 3)
  keyrings.desk = undefined
}

/* Its log, fetched by a paired device: a problem on one looked at from another. */
{
  const got = await B.fetchLog('desk')
  check('a paired device can fetch the other\'s log', [got.ok, got.text], [true, 'the log of desk\n'.repeat(3)])
  check('nobody by that name: no log', (await B.fetchLog('nobody')).text, undefined)
}

/* Versions: each tells the other its build as they sync. */
check('each knows which build the other runs', [A.peers()[0].build?.commit, B.peers()[0].build?.commit], ['bbbbbbb', 'aaaaaaa'])
/* "when I'm syncing and then I try to update the other device, sometimes it
   doesn't work": asked in the middle of a sync, it waits for it to finish. */
const syncing = A.syncAll()
const asked = await A.askUpdate('laptop')
await syncing
check('a device can be asked to update, even mid-sync', [asked.ok, asked.message], [true, 'Asked **laptop** to update itself. It restarts on its own once it has the newest build, waiting for it if it is not out yet.'])
check('and it is, once the sync is over', await until(() => updates.includes('laptop asked by desk')), true)
check('told which build to reach, so it waits for it', wants[0], 'aaaaaaa')
check('only that one', updates.filter((u) => u.startsWith('desk')).length, 0)
check('nobody by that name, nothing asked', (await A.askUpdate('nobody')).ok, false)
{
  const out = join(process.cwd(), '.build-check.mjs')
  await build({ entryPoints: ['src/shared/build.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
  const Bd = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  const newest = Bd.newestBuild([builds.desk, builds.laptop, null])
  check('newest is by when the commit was made, not the version number', newest.commit, 'aaaaaaa')
  check('so the laptop is behind, though it says 0.1.90', Bd.isBehind(builds.laptop, newest), true)
  check('and the desk is not', Bd.isBehind(builds.desk, newest), false)
  check('the same commit is the same build', Bd.compareBuilds(builds.desk, { ...builds.desk, version: '9' }), 0)
  check('an unknown build is not called behind', Bd.isBehind(null, newest), false)
  check('a build from the wire is checked', Bd.readBuild({ version: 'x'.repeat(99), commit: 'not-hex!', committed: 'yesterday' }), { version: 'x'.repeat(32), commit: '', committed: '', platform: '' })
  check('nothing is no build', Bd.readBuild('0.1.0'), null)
  /* The day in this machine's own time zone, as the row shows it: CI runs in UTC. */
  check('the row says version, commit and day', Bd.buildWords(builds.laptop), `0.1.90 · bbbbbbb, ${new Date(builds.laptop.committed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`)
}

/* Somebody else on the Wi-Fi, never paired. */
const sc = store()
const C = device('stranger', udp.c, [udp.a, udp.b], sc)
await C.start()
await wait(400)
check('an unpaired device gets nothing', sc.skills.size, 0)
const peerPort = await new Promise((resolve) => {
  const port = A['tcpPort']
  resolve(port)
})
const answer = await new Promise((resolve) => {
  const s = createConnection({ host: '127.0.0.1', port: peerPort }, () => s.write(JSON.stringify({ t: 'hello', id: C.id, n: 'x' }) + '\n'))
  let buf = ''
  s.on('data', (d) => (buf += d))
  s.on('close', () => resolve(buf.trim()))
})
check('a hello from an unpaired device is turned away', JSON.parse(answer), { t: 'unknown' })

/* Three wrong codes end it. */
const again = A.show()
const badly = (n) => String((Number(again.code) + n) % 1_000_000).padStart(6, '0')
const tries = []
for (const n of [1, 2, 3]) tries.push((await C.join(badly(n))).message)
check('each wrong code is told', tries, ['That code did not match.', 'That code did not match.', 'That code did not match.'])
check('after three wrong codes the code is cancelled', await until(() => notes.some((n) => n.startsWith('desk: Pairing code cancelled'))), true)
const late = await C.join(again.code)
check('and even the right one no longer works', late.ok, false)

check('unpair forgets the device', [A.unpair('laptop'), A.peers().length], [1, 0])

A.stop()
B.stop()
C.stop()
rmSync(root, { recursive: true, force: true })
/* "Add an "Are you sure" button when removing paired devices." */
{
  const tab = (await import('node:fs')).readFileSync('src/renderer/src/components/SettingsTab.tsx', 'utf8')
  const unpairs = [...tab.matchAll(/run\('unpair'/g)].length
  check('Unpair only asks first', /onClick=\{\(\) => setConfirming\(p\.id\)\}[\s\S]{0,40}>\s*Unpair/.test(tab), true)
  check('and only "Yes, unpair" does it', unpairs === 1 && /setConfirming\(null\)\s*void run\('unpair'/.test(tab) && /Yes, unpair/.test(tab), true)
  check('naming the device, and on all of them', /Unpair \{p\.name\} from all your devices\?/.test(tab), true)
  check('the keyboard lands on Cancel', /autoFocus onClick=\{\(\) => setConfirming\(null\)\}>\s*Cancel/.test(tab), true)
  check('no window.confirm, which would freeze the panel', /window\.confirm\(|[^.\w]confirm\(/.test(tab), false)
}
if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall wifi sync checks pass')
process.exit(0)
