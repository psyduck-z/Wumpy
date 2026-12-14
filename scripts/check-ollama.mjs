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
check('Windows: the Ollama app, hidden, as login starts it (no window, no focus)', O.findOllama('win32', win, has('C:/Users/me/AppData/Local/Programs/Ollama/ollama app.exe')).args, ['hidden'])
check('Windows without the app: ollama serve', O.findOllama('win32', win, has('C:/Users/me/AppData/Local/Programs/Ollama/ollama.exe')).args, ['serve'])
check('Windows, installed on D: and on PATH: the app beside it, hidden', O.findOllama('win32', { ...win, PATH: 'C:/Windows;D:/ollama' }, has('D:/ollama/ollama.exe', 'D:/ollama/ollama app.exe')), { kind: 'start', command: 'D:\\ollama\\ollama app.exe', args: ['hidden'] })
check('Windows, the app anywhere beats ollama.exe in the usual place', O.findOllama('win32', { ...win, PATH: 'D:/ollama' }, has('C:/Users/me/AppData/Local/Programs/Ollama/ollama.exe', 'D:/ollama/ollama app.exe')).command, 'D:\\ollama\\ollama app.exe')
check('Windows, only ollama.exe on PATH: ollama serve', O.findOllama('win32', { ...win, PATH: 'D:/ollama' }, has('D:/ollama/ollama.exe')), { kind: 'start', command: 'D:\\ollama\\ollama.exe', args: ['serve'] })
check('Windows, PATH as Path, quoted', O.findOllama('win32', { LOCALAPPDATA: 'C:/x', Path: '"D:/ollama"' }, has('D:/ollama/ollama app.exe')).command, 'D:\\ollama\\ollama app.exe')
const olSrc = readFileSync('src/main/ollama.ts', 'utf8')
check('ollama serve on Windows gets a console with no window (start /b), not none: its llama-servers share it', /found\.args\[0\] === 'serve'[\s\S]{0,200}'\/c', `"start "" \/b/.test(olSrc), true)
check('both starts go through it', /spawnOllama\(found, ollamaStartEnv\(\)\)/.test(olSrc) && /spawnOllama\(found, ollamaStartEnv\(\)\)/.test(readFileSync('src/main/ollamagpu.ts', 'utf8')), true)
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

/* --------------------------------- its own API, with room for the prompt */
const N = await load('src/shared/ollamanative.ts', 'ollama-native')
const long = { model: 'qwen3.5:35b-a3b', stream: true, temperature: 0.3, max_tokens: 32_000, messages: [{ role: 'system', content: 'x'.repeat(56_000) }, { role: 'user', content: [{ type: 'text', text: 'what is this?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] }] }
check('Wumpy\'s 14k-token prompt gets a 32k context, not Ollama\'s 4k', N.contextFor(long), 32_768)
check('a short chat gets 4k, the size `ollama run` loads a model with', N.contextFor({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }), 4_096)
check('loaded by the terminal at 4k and it fits: used as it is, no reload', N.contextFor({ model: 'm', messages: [{ role: 'system', content: 'x'.repeat(1_800) }, { role: 'user', content: 'hi' }] }, 4_096), 4_096)
check('loaded bigger already: that size, no reload', N.contextFor({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }, 32_768), 32_768)
/* The warm-up's short instructions (about 22,500 characters) and a real first message (a little more) used to straddle 16k: one load, then a reload. */
const sized = (chars) => N.contextFor({ model: 'm', messages: [{ role: 'system', content: 'x'.repeat(chars) }, { role: 'user', content: 'hi' }] })
check('quick: the warm-up and the first message land on one size', [sized(1_000), sized(2_000)], [4_096, 4_096])
check('full instructions: so do they', [sized(22_500), sized(26_000)], [16_384, 16_384])
check('never less than last time: going down reloads the model', N.contextFor({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }, 65_536), 65_536)
check('never more than the model holds', N.contextFor(long, 0, 8_192), 8_192)
const nat = N.toNative(long, 32_768)
check('the context goes as options.num_ctx', nat.options, { num_ctx: 32_768, temperature: 0.3, num_predict: 32_000 })
check('no thinking out loud', nat.think, false)
check('a picture goes as Ollama wants it', nat.messages[1], { role: 'user', content: 'what is this?', images: ['QUJD'] })
check('a word streamed is a delta', N.streamLine('{"message":{"role":"assistant","content":"Hi"},"done":false}'), 'data: {"choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":null}]}\n\n')
check('the end carries the counts and [DONE]', /"finish_reason":"length"[\s\S]*"prompt_tokens":7603,"completion_tokens":9[\s\S]*data: \[DONE\]/.test(N.streamLine('{"done":true,"done_reason":"length","prompt_eval_count":7603,"eval_count":9}')), true)
check('an error in the stream is one Wumpy reads', N.streamLine('{"error":"model ran out of memory"}'), 'data: {"error":{"message":"model ran out of memory"}}\n\n')
check('an error body too', N.errorBody('{"error":"the prompt is longer than the context"}'), '{"error":{"message":"the prompt is longer than the context"}}')
check('the model\'s ceiling is read from /api/show', N.contextLimit({ model_info: { 'general.architecture': 'qwen35moe', 'qwen35moe.context_length': 262144 } }), 262144)
const chat = readFileSync('src/main/ollamachat.ts', 'utf8')
check('every chat request goes through chatFetch', (cloud.match(/await chatFetch\(provider, \{/g) ?? []).length, 6)
check('and none straight to /chat/completions', /fetch\(`\$\{PROVIDERS\[provider\]\.base\}\/chat\/completions`/.test(cloud), false)
check('Ollama by node:http, with no five-minute header limit', /request\(url, \{ method: 'POST'/.test(chat) && /post\(`\$\{ollamaRoot\(\)\}\/api\/chat`/.test(chat), true)
check('a local model gets fifteen minutes before its first word', /LOCAL_FIRST_MS = 15 \* 60_000/.test(cloud) && /keyless && waits\+\+ === 0/.test(cloud), true)

/* ---------------- "a version that uses the GPU ... if it's not faster, go back" */
const G = await load('src/shared/ollamagpu.ts', 'ollama-gpu')
const env = (gpu, review) => G.ollamaEnv(gpu, review)
check('on: both graphics settings set for the user, whichever this Ollama reads', G.envChanges(env(true, false), {}), { OLLAMA_IGPU_ENABLE: '1', OLLAMA_VULKAN: '1' })
check('already set: nothing to change, so Ollama is not restarted', G.envChanges(env(true, false), { OLLAMA_IGPU_ENABLE: '1', OLLAMA_VULKAN: '1' }), {})
check('off: taken away again, "go back"', G.envChanges(env(false, false), { OLLAMA_IGPU_ENABLE: '1', OLLAMA_VULKAN: '1' }), { OLLAMA_IGPU_ENABLE: null, OLLAMA_VULKAN: null })
check('off and never set: nothing', G.envChanges(env(false, false), { OLLAMA_IGPU_ENABLE: null }), {})
check('"self review ... two of the same model at the same time": two at once while self-review is on', G.envChanges(env(true, true), { OLLAMA_IGPU_ENABLE: '1', OLLAMA_VULKAN: '1' }), { OLLAMA_NUM_PARALLEL: '2' })
check('and back to one when it is off', G.envChanges(env(true, false), { OLLAMA_IGPU_ENABLE: '1', OLLAMA_VULKAN: '1', OLLAMA_NUM_PARALLEL: '2' }), { OLLAMA_NUM_PARALLEL: null })
check('turning self-review on or off restarts Ollama with it', /\|\| \(next\.reflect === true\) !== \(known\.reflect === true\)/.test(main) && /ollamaEnv\(gpu, review\)/.test(main), true)
const ps = { models: [{ name: 'qwen4:latest', size: 40e9, size_vram: 30e9 }] }
check('how much is on the graphics, from /api/ps (a bare name is :latest)', [G.gpuShare(ps, 'qwen4'), G.gpuShare(ps, 'qwen4:latest'), G.gpuShare(ps, 'gemma3'), G.gpuShare(null, 'qwen4')], [75, 75, null, null])
check('said as ollama ps says it', G.gpuWords('qwen4', 75, true), '**qwen4** is running 75% on the graphics, 25% on the processor.')
check('and when the graphics were not used, how to go back', /processor only[\s\S]*off puts it back/.test(G.gpuWords('qwen4', 0, true)), true)
const gpuMain = readFileSync('src/main/ollamagpu.ts', 'utf8')
{
  /* "I set it to 32768": a setting added after Wumpy started reaches the Ollama it starts. */
  const reg = '\r\nHKEY_CURRENT_USER\\Environment\r\n    OLLAMA_CONTEXT_LENGTH    REG_SZ    32768\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin\r\n    OLLAMA_VULKAN    REG_SZ    1\r\n'
  check('reg query read: name and value, plain or expandable', G.parseRegEnv(reg), { OLLAMA_CONTEXT_LENGTH: '32768', Path: '%USERPROFILE%\\bin', OLLAMA_VULKAN: '1' })
  const was = { PATH: 'C:\\x', OLLAMA_HOST: '0.0.0.0', OLLAMA_VULKAN: '1', OLLAMA_NUM_PARALLEL: '2' }
  const got = G.freshOllamaEnv(was, { OLLAMA_MODELS: 'D:\\m' }, G.parseRegEnv(reg), G.MANAGED_ENV)
  check('a setting added since Wumpy started is passed on', got.OLLAMA_CONTEXT_LENGTH, '32768')
  check('and one from the whole computer', got.OLLAMA_MODELS, 'D:\\m')
  check('one the user has since removed is not', 'OLLAMA_HOST' in got, false)
  check("Wumpy's own (graphics, two at once) stay as Wumpy has them", [got.OLLAMA_VULKAN, got.OLLAMA_NUM_PARALLEL], ['1', '2'])
  check('everything else as it was', got.PATH, 'C:\\x')
  check("the user's wins over the computer's, whatever the case", G.freshOllamaEnv({}, { ollama_context_length: '8192' }, { OLLAMA_CONTEXT_LENGTH: '32768' }, []), { OLLAMA_CONTEXT_LENGTH: '32768' })
  const startMain = readFileSync('src/main/ollama.ts', 'utf8')
  check('both ways Wumpy starts Ollama use it', /spawnOllama\(found, ollamaStartEnv\(\)\)/.test(startMain) && /spawnOllama\(found, ollamaStartEnv\(\)\)/.test(readFileSync('src/main/ollamagpu.ts', 'utf8')), true)
}
check('only the server and tray app restarted, not an ollama run in a terminal', /'ollama app\.exe'/.test(gpuMain) && /\(serve\|runner\)/.test(gpuMain), true)
check('restarted only when something changed', /if \(Object\.keys\(changes\)\.length === 0\) return \[\]/.test(gpuMain), true)
check('applied at start, and when the switch is flipped', /moveOffMissingLocal\(\)\n  void useGraphics\(\)/.test(main) && /if \(graphics\) void useGraphics\(\)/.test(main), true)
check('where the model landed is said once it is loaded', /ahead of time \(\$\{s\}s\)`\)\n        void sayGraphics\(model\)/.test(main), true)

/* ------------------------- a local model stays on the computer that has it */
const S = await load('src/shared/settingsync.ts', 'ollama-settingsync')
const D = await load('src/shared/defaults.ts', 'ollama-defaults')
const here = { ...D.DEFAULT_SETTINGS, model: 'nvidia/nemotron-3-ultra-550b-a55b' }
check('a local model picked on another device is not taken ("Settings from E14G6: the model")', S.merge(here, {}, { model: { v: 'qwen3.6:35b-a3b', at: Date.now() } }).changed, [])
check('nor is a local choice here overwritten by another device\'s pick', S.merge({ ...here, model: 'qwen3.6:35b-a3b' }, {}, { model: { v: 'nvidia/nemotron-3-ultra-550b-a55b', at: Date.now() } }).changed, [])
check('a hosted model still syncs', S.merge(here, {}, { model: { v: 'z-ai/glm-5.3-flash', at: Date.now() } }).changed, ['model'])
check('one that already came is moved off where there is no Ollama', /function moveOffMissingLocal[\s\S]{0,900}localUp\.has\('ollama'\) \|\| findOllama/.test(main) && /await checkLocal\(\)\n[\s\S]{0,120}moveOffMissingLocal\(\)/.test(main), true)
check('a message to a stopped Ollama starts it first, and says why, not "get a key"', /await wakeLocal\(\)\n    const model = resolveModel\(\)/.test(main) && /PROVIDERS\[provider\]\.keyless\n          \? \(cloud\?\.ready\(wanted\)\.why/.test(main), true)

/* --------------------------- quick: "longer than 2 minutes to respond to hi" */
check('a warm-up and the turn after it land on the same context, so nothing reloads', N.contextFor({ model: 'm', max_tokens: 1, messages: [{ role: 'system', content: 'x'.repeat(22_000) }, { role: 'user', content: 'hi' }] }) === N.contextFor({ model: 'm', max_tokens: 4096, messages: [{ role: 'system', content: 'x'.repeat(22_000) }, { role: 'user', content: 'hi' }] }), true)
/* "34 seconds, then a minute, then two minutes, for hi": Ollama puts every system message at the top, so a fact that changed re-read the whole chat. */
const sys0 = { role: 'system', content: 'You are Wumpy.' }
const turn = (title, history) => N.toNative({ model: 'm', messages: [sys0, ...history, { role: 'system', content: `Facts: titled ${title}` }, { role: 'user', content: 'and now?' }] }, 4_096).messages
const one = turn('untitled', [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'Hello!' }])
check('the facts go inside the newest message, not as a second system message', one.filter((m) => m.role === 'system').length === 1 && /Facts: titled untitled[\s\S]*and now\?$/.test(one.at(-1).content), true)
const two = turn('Greetings', [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'Hello!' }])
check('so a changed fact leaves the instructions and every earlier turn as they were', JSON.stringify(one.slice(0, -1)) === JSON.stringify(two.slice(0, -1)), true)
check('the first system message stays where it is', one[0], sys0)
check('a picture in the newest message keeps its picture', N.toNative({ model: 'm', messages: [sys0, { role: 'user', content: 'hi' }, { role: 'system', content: 'Facts' }, { role: 'user', content: [{ type: 'text', text: 'what?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] }] }, 4_096).messages.at(-1), { role: 'user', content: '(From Wumpy, not written by them:)\nFacts\n\n(Their message:)\n\nwhat?', images: ['QUJD'] })
check('"preload the model": picked again, or Wumpy brought up, loads it if Ollama let it go', /if \(switched && providerFor\(next\.model\) === 'ollama'\) void warmLocal\(true\)/.test(main) && /panel\.onShown = \(\) => void warmLocal\(true\)/.test(main) && /if \(check && warmedFor === model[\s\S]{0,200}isLoaded\(model\)\.then[\s\S]{0,120}loaded !== false/.test(main), true)
check('but not every 30 seconds, which would hold it in memory for good', /checkLocal\(\)\.then\(\(\) => warmLocal\(\)\)/.test(main), true)
check('every way the panel is brought up says so', (readFileSync('src/main/panel.ts', 'utf8').match(/send\(IPC\.panelShown\)\n\s+this\.onShown\?\.\(\)/g) ?? []).length, 3)
check('kept loaded for half an hour, not five minutes', N.toNative({ model: 'm', messages: [] }, 16_384).keep_alive, '30m')
check('a local model gets the short form of the instructions', /lean: settings\.get\('leanPrompt'\) \|\| process\.env\.WUMPY_LEAN === '1' \|\| providerFor\(activeModel\(\)\) === 'ollama'/.test(main), true)
check('titles and summaries go elsewhere, not into what Ollama has read', /function backgroundModel[\s\S]{0,700}providerFor\(model\) === 'ollama'\) return cloud\?\.ready\(DEFAULT_MODEL\)\.ok \? DEFAULT_MODEL : null/.test(main), true)
check('the instructions are read in ahead of the first message', /function warmLocal\(check = false\)[\s\S]{0,2000}max_tokens: 1/.test(main) && /checkLocal\(\)\.then\(\(\) => warmLocal\(\)\)/.test(main), true)

check('a message sent while the warm-up reads waits for it, then uses what it read', /if \(model && providerFor\(model\) === 'ollama'\) await localTurnReady\(model\)/.test(main) && /async function localTurnReady[\s\S]{0,300}await warming\.done/.test(main), true)
check('a failed warm-up is not tried again for ten minutes, and says why in the log', /WARM_AGAIN_MS = 10 \* 60_000/.test(main) && /could not read Wumpy's instructions into \$\{model\} ahead of time \(\$\{s\}s\): \$\{why\}/.test(main), true)
check('picking a local model starts the warm-up at once', /switched && providerFor\(next\.model\) === 'ollama'\) void warmLocal\(true\)/.test(main), true)

/* ------------------------------- "in Wumpy it just takes forever" */
check('Ollama\'s own timings, as a log line', N.timingLine('{"done":true,"load_duration":41200000000,"prompt_eval_count":857,"prompt_eval_duration":10700000000,"eval_count":18,"eval_duration":1820000000,"total_duration":53900000000}'), 'loaded in 41.2s, read 857 tokens in 10.7s (80.1/s), wrote 18 at 9.9/s, 53.9s in all')
check('not for a line that is not the last', N.timingLine('{"message":{"content":"hi"},"done":false}'), null)
const chatSrc = readFileSync('src/main/ollamachat.ts', 'utf8')
check('every local request is logged going out, refused, failed, first word and timings', ['sent, ${req.messages.length} messages', 'refused (${res.status})', 'failed after', 'first word of the', 'timing(buffer)'].every((w) => chatSrc.includes(w)), true)
{
  const A = await load('src/shared/assistant.ts', 'assistant-local')
  const shape = { scope: 'full', search: true, screen: true, browser: true, quota: false, lean: true, needs: [], platform: 'win32', sees: true, agents: 2 }
  const local = A.preambleTokens({ ...shape, local: true })
  check('a local model\'s instructions for "hi" are under 3,000 tokens', local < 3_000, true)
  check('half or less of the hosted short form', local * 2 <= A.preambleTokens(shape) + 100, true)
  check('and still name every block Wumpy reads', ['wumpy-run', 'wumpy-ask', 'wumpy-write', 'wumpy-search', '<remember>'].every((b) => A.assemblePrompt({ ...shape, local: true }).includes(b)), true)
  check('local models get it', /local: providerFor\(activeModel\(\)\) === 'ollama'/.test(main), true)
}

/* ------------------------- quick replies: "after 2 minutes it finally replied" */
{
  const A = await load('src/shared/assistant.ts', 'assistant-quick')
  const base = { scope: 'full', search: true, screen: true, browser: true, quota: false, lean: true, local: true, needs: undefined, sees: true, agents: 2 }
  for (const platform of ['win32', 'linux']) {
    check(`quick: a few hundred tokens of instructions (${platform})`, A.preambleTokens({ ...base, platform, quick: true }) < 400, true)
  }
  const win = A.assemblePrompt({ ...base, platform: 'win32', quick: true })
  check('quick still runs a command and searches, and keeps facts', ['```wumpy-run', 'PowerShell 5.1', '```wumpy-search', '<remember>'].every((w) => win.includes(w)), true)
  check('bash on Linux', A.assemblePrompt({ ...base, platform: 'linux', quick: true }).includes('```wumpy-run-bash'), true)
  check('no commands when commands are off', /cannot run commands/.test(A.assemblePrompt({ ...base, scope: 'none', platform: 'win32', quick: true })) && !A.assemblePrompt({ ...base, scope: 'none', platform: 'win32', quick: true }).includes('wumpy-run'), true)
  check('read-only says so', /Only commands that read/.test(A.assemblePrompt({ ...base, scope: 'read', platform: 'win32', quick: true })), true)
  check('on by default, for local models only', /quick: quickLocal\(\)/.test(main) && /function quickLocal\(\)[\s\S]{0,120}providerFor\(activeModel\(\)\) === 'ollama' && settings\.get\('localQuick'\) !== false/.test(main) && /localQuick: true/.test(readFileSync('src/shared/defaults.ts', 'utf8')), true)
  check('quick facts: date, where commands run, memory - not folders or skills', /if \(quickLocal\(\)\) \{[\s\S]{0,900}notes\.forPrompt\(\)[\s\S]{0,80}\.\.\.actions\s+\]/.test(main), true)
}

check('the size Ollama has the model loaded at is asked first (/api/ps), and used when it fits', /const loaded = await loadedNow\(\)[\s\S]{0,300}const now = loaded\.find\(\(m\) => m\.name === req\.model\)\?\.context \?\? 0\s+const numCtx = contextFor\(req, now,/.test(chatSrc), true)
check('other models Wumpy loaded are unloaded first; ones they loaded themselves stay', /async function unloadOthers[\s\S]{0,200}if \(m\.name === model \|\| !ours\.has\(m\.name\)\) continue[\s\S]{0,200}keep_alive: 0/.test(chatSrc) && /await unloadOthers\(req\.model, loaded\)/.test(chatSrc), true)
/* Settings → "Use Ollama": "Add a switch where I can disable [the Ol]lama connection". */
const settingsTab = readFileSync('src/renderer/src/components/SettingsTab.tsx', 'utf8')
check('a "Use Ollama" switch in Settings, on unless turned off', /what="Use Ollama"[\s\S]{0,400}settings\.ollamaEnabled \?\? true/.test(settingsTab) && /ollamaEnabled: true,/.test(readFileSync('src/shared/defaults.ts', 'utf8')), true)
check('off: the half-minute look does not ask Ollama', /const up = id === 'ollama' && !ollamaOn\(\) \? false : await fetch/.test(main), true)
check('off: no warm-up, no graphics settings or restart, no report, no start', ['function warmLocal(check = false): Promise<void> {\n  if (!ollamaOn()) return', "async function useGraphics(): Promise<void> {\n  if (process.platform !== 'win32' || !ollamaOn()) return", "async function sayGraphics(model: string): Promise<void> {\n  if (process.platform !== 'win32' || !ollamaOn()) return", 'async function wakeLocal(): Promise<void> {\n  if (!ollamaOn()) {\n    localWhy = OLLAMA_OFF_WHY'].every((w) => main.includes(w)), true)
check('turned off: what Wumpy loaded is let go, and an Ollama model swapped for the default, remembered', /async function switchOllama[\s\S]{0,600}settings\.patch\(\{ model: DEFAULT_MODEL, ollamaReturnTo: chosen \}\)[\s\S]{0,200}await unloadOurs\(\[warmed\]\)/.test(main), true)
check('turned on: the model put back unless another was picked, then warmed', /const back = settings\.get\('ollamaReturnTo'\)\n  if \(back && settings\.get\('model'\) === DEFAULT_MODEL\) settings\.patch\(\{ model: back, ollamaReturnTo: '' \}\)[\s\S]{0,300}void warmLocal\(\)/.test(main), true)
check('the switch is what calls it', /if \(ollamaSwitched\) void switchOllama\(next\.ollamaEnabled !== false\)/.test(main), true)
check('a slow first look is asked again, patiently, before Ollama is started again', /async function wakeLocal[\s\S]{0,400}if \(await ollamaAnswers\(\)\)[\s\S]{0,200}const tried = startOllama/.test(main), true)

console.log(failed ? `\n${failed} Ollama checks FAILED` : '\nall Ollama checks pass')
process.exit(failed ? 1 : 0)
