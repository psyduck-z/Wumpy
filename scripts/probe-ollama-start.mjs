/**
 * Started by Wumpy, Ollama's app said "starting ollama server" and no server
 * came. Started by a script, it did. Which difference is it: Wumpy's hidden
 * window (windowsHide), the settings it passes (OLLAMA_VULKAN and
 * OLLAMA_IGPU_ENABLE), or the `hidden` argument? Each tried alone, on
 * Windows with Ollama installed:
 *   node scripts/probe-ollama-start.mjs
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

if (process.platform !== 'win32') process.exit(0)
const app = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama app.exe')
const appLog = join(process.env.LOCALAPPDATA ?? '', 'Ollama', 'app.log')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const up = () => fetch('http://127.0.0.1:11434/api/version', { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)
const stop = () => {
  for (const n of ['ollama app.exe', 'ollama.exe', 'llama-server.exe'])
    try {
      execFileSync('taskkill', ['/IM', n, '/F', '/T'], { windowsHide: true, stdio: 'ignore' })
    } catch {
      /* not running */
    }
}
const gpu = { OLLAMA_VULKAN: '1', OLLAMA_IGPU_ENABLE: '1' }

const tries = [
  ['plain', [], {}, false],
  ['hidden argument', ['hidden'], {}, false],
  ['windowsHide', [], {}, true],
  ['graphics settings', [], gpu, false],
  ['all three, as Wumpy', ['hidden'], gpu, true],
  ['plain again', [], {}, false]
]
for (const [what, args, env, windowsHide] of tries) {
  stop()
  await wait(4000)
  const before = existsSync(appLog) ? readFileSync(appLog, 'utf8').length : 0
  spawn(app, args, { detached: true, stdio: 'ignore', windowsHide, env: { ...process.env, ...env } }).unref()
  const t = Date.now()
  let ok = false
  while (!ok && Date.now() - t < 40_000) {
    await wait(500)
    ok = await up()
  }
  console.log(`${ok ? 'UP  ' : 'DOWN'}  ${what}${ok ? ` in ${((Date.now() - t) / 1000).toFixed(1)}s` : ' after 40s'}`)
  if (!ok && existsSync(appLog))
    console.log(readFileSync(appLog, 'utf8').slice(before).split(/\r?\n/).filter(Boolean).slice(-8).map((l) => '      ' + l.slice(0, 220)).join('\n'))
}
stop()
