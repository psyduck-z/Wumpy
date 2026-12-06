/**
 * Never restarting into an update in the middle of work: "make sure it never
 * updates in between sessions while it's crunching" (@shared/busy, and the
 * restarts in main/index.ts and main/updater.ts that wait on it).
 *
 * Run with: node scripts/check-busy.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${JSON.stringify(got)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const out = join(process.cwd(), '.busy-check.mjs')
await build({ entryPoints: ['src/shared/busy.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const B = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

let t = 1_000_000
const busy = B.makeBusy(() => t)
check('nothing has happened: free', busy.now(), null)
const end = busy.begin('a command')
check('a command running: busy with it', busy.now(), 'a command')
t += 60 * 60_000
check('however long it runs', busy.now(), 'a command')
end()
check('just after it ends: still busy, the next step is coming', busy.now(), 'just finished a step')
check('but not for an /update they typed', busy.now(t, false), null)
t += B.SETTLE_MS
check('once it has settled: free', busy.now(), null)
end()
check('ending twice changes nothing', busy.now(), null)
const a = busy.begin('speaking')
const b = busy.begin('a picture')
a()
check('one of two still running is still busy', busy.now(), 'a picture')
b()

const working = B.workingWith(busy)
let seen = null
await working('a command', async () => { seen = busy.now(t, false) })()
check('a wrapped handler counts while it runs', seen, 'a command')
await working('a command', async () => { throw new Error('x') })().catch(() => {})
check('and stops counting when it throws', busy.now(t, false), null)

const main = readFileSync('src/main/index.ts', 'utf8')
const upd = readFileSync('src/main/updater.ts', 'utf8')
for (const ch of ['shellRun', 'doRun', 'imageMake', 'voiceSpeak', 'voiceSpeakStream']) {
  check(`${ch} counts as work`, new RegExp(`ipcMain\\.handle\\(\\s*IPC\\.${ch},\\s*working\\(`).test(main), true)
}
check('busyNow counts answers and agents too', /function busyNow[\s\S]{0,600}turnStartedAt !== null[\s\S]{0,200}agents\?\.active\(\)/.test(main), true)
check('the updater restarts only through restartWhenFree', /restart: \(why, typed\) => restartWhenFree\(why, typed\)/.test(main), true)
check('and its idle and answering both ask busyNow', /idle: \(\) =>\s+busyNow\(\) === null/.test(main) && /answering: \(\) => busyNow\(\) !== null/.test(main), true)
check('wumpy --restart (what an install runs) waits too', /argv\.includes\('--restart'\)\) \{\s+void restartWhenFree\('wumpy --restart'\)/.test(main), true)
check('the updater never calls a restart that skips the wait', (upd.match(/(?:askRestart|restartWumpy|app\.relaunch)\(/g) ?? []).length, 0)
check('another device asking is not an update typed here', /updateNow\(false, false\)/.test(upd), true)

console.log(failed ? `\n${failed} busy checks FAILED` : '\nall busy checks pass')
process.exit(failed ? 1 : 0)
