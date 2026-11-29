/**
 * "Also create a command called /version." See src/shared/version.ts.
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(56)} ${JSON.stringify(got).slice(0, 110)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const out = join(process.cwd(), '.version-check.mjs')
await build({ entryPoints: ['src/shared/version.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const V = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

const info = { version: '0.1.0', commit: 'e173382', built: '2026-11-29T18:40:00.000Z', dirty: false, electron: '44.0.0', chrome: '146.0', node: '24.1.0', os: 'Arch Linux (Linux 7.3.4), arm64', model: 'GLM 5.3 Flash', update: 'Up to date' }
const lines = V.versionLines(info)
check('it names the build, not only the number', /^\*\*Wumpy 0\.1\.0\*\* - build `e173382`, built /.test(lines[0]), true)
check('what it runs on', lines[1], '- Runs on Arch Linux (Linux 7.3.4), arm64')
check('the runtime', lines[2], '- Electron 44.0.0, Chromium 146.0, Node 24.1.0')
check('the model answering', lines[3], '- Answering with GLM 5.3 Flash')
check('and whether an update is waiting', lines[4], '- Up to date')
check('uncommitted changes are said', /with uncommitted changes/.test(V.versionLines({ ...info, dirty: true })[0]), true)
check('a run with no build says so', V.versionLines({ ...info, commit: '', built: '' })[0], '**Wumpy 0.1.0** - a development run')
check('no update line when there is nothing to say', V.versionLines({ ...info, update: undefined }).length, 4)
check('spoken, the hash is letter by letter', /^Wumpy 0\.1\.0, build e 1 7 3 3 8 2, built /.test(V.versionSpoken(info)), true)

const cmds = readFileSync('src/renderer/src/commands.ts', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
check('/version is a command', /name: 'version',[\s\S]{0,300}run: \(\) => \(\{ kind: 'version' \}\)/.test(cmds), true)
check('the panel shows it', /case 'version': \{[\s\S]{0,200}versionLines\(info\)/.test(app), true)
check('main answers it', /ipcMain\.handle\(IPC\.appVersion, \(\): VersionInfo => versionInfo\(\)\)/.test(main), true)
check('the build stamps the commit in', /__WUMPY_BUILD__: JSON\.stringify\(buildInfo\(\)\)/.test(readFileSync('electron.vite.config.ts', 'utf8')), true)

console.log(failed ? `\n${failed} version check(s) FAILED` : '\n/version says which build this is')
process.exit(failed ? 1 : 0)
