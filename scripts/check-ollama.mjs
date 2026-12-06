/**
 * Ollama, local models only: "local models for Ollama only, all cloud Ollama
 * models need to pay", "connection to Ollama fails", and "after I rebooted,
 * Wumpy says Ollama is not running, even when it's installed".
 *
 * Run with: node scripts/check-ollama.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(66)} ${JSON.stringify(got).slice(0, 90)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const O = await load('src/main/ollama.ts', 'ollama')
const C = await load('src/shared/cloud.ts', 'ollama-cloud')
const A = await load('src/shared/assistant.ts', 'ollama-assistant')

/* ------------------------------------------------------ finding it to start */
const has = (...paths) => (p) => paths.includes(p.replace(/\\/g, '/'))
const win = { LOCALAPPDATA: 'C:/Users/me/AppData/Local', PATH: '' }
check('Windows: the Ollama app, as the Start menu opens it', O.findOllama('win32', win, has('C:/Users/me/AppData/Local/Programs/Ollama/ollama app.exe')).args, [])
check('Windows without the app: ollama serve', O.findOllama('win32', win, has('C:/Users/me/AppData/Local/Programs/Ollama/ollama.exe')).args, ['serve'])
check('macOS: the app, in the background', O.findOllama('darwin', {}, has('/Applications/Ollama.app')), { kind: 'start', command: 'open', args: ['-g', '-a', 'Ollama'] })
check('Linux on PATH: ollama serve', O.findOllama('linux', { PATH: '/opt/x/bin' }, has('/opt/x/bin/ollama')), { kind: 'start', command: '/opt/x/bin/ollama', args: ['serve'] })
check('Linux with a system service: said, not started as the user', O.findOllama('linux', { PATH: '/usr/bin' }, has('/usr/bin/ollama', '/usr/lib/systemd/system/ollama.service')).kind, 'service')
check('not installed: missing', O.findOllama('linux', { PATH: '/usr/bin' }, has()).kind, 'missing')

/* ------------------------------------------------------------ local only */
check('cloud models are never listed from the daemon', C.readLocalModels({ data: [{ id: 'qwen3:0.6b' }, { id: 'gemma4:31b-cloud' }, { id: 'minimax-m3.1-flash:cloud' }] }, 'ollama'), ['qwen3:0.6b'])
check('none in the catalogue either', C.CLOUD_MODELS.filter((m) => m.provider === 'ollama').map((m) => m.id), [])
check('a saved cloud choice is moved off', [A.isGoneModel('gemma4:31b-cloud'), A.isGoneModel('glm-5:cloud'), A.isGoneModel('qwen3:0.6b'), A.isGoneModel('nvidia/nemotron-3-ultra-550b-a55b')], [true, true, false, false])

/* ---------------------------------------------- a 401 is the model, not a key */
const cloud = readFileSync('src/main/cloud.ts', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
check('chat: a keyless 401 refuses that model and steps to another', /\(res\.status === 401 \|\| res\.status === 403\) && PROVIDERS\[provider\]\.keyless\) \{[\s\S]{0,400}kind: 'unusable', elsewhere: true/.test(cloud), true)
check('and comes before the key is rejected', cloud.indexOf("&& PROVIDERS[provider].keyless) {") < cloud.indexOf('rotation.reject(index)\n        console.warn'), true)
check('agents: no keyless key is rejected', /\[401, 403\]\.includes\(res\.status\) && !PROVIDERS\[provider\]\.keyless/.test(cloud), true)
check('a refusal the old bug saved is cleared', /if \(PROVIDERS\[provider\]\.keyless\) r\.revive\(0\)/.test(cloud), true)
check('before a request, a stopped Ollama is started and waited for', /refresh: wakeLocal/.test(main) && /startOllama\(/.test(main), true)
check('and why it is not ready says what happened', /this\.local\.why\?\.\(provider\) \|\|/.test(cloud), true)

console.log(failed ? `\n${failed} Ollama checks FAILED` : '\nall Ollama checks pass')
process.exit(failed ? 1 : 0)
