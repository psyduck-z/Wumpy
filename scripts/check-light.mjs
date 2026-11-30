/**
 * "make wumpy a bit lighter. on this machine, it takes like a 3 sec delay to
 * open and also make it not take up as much RAM."
 *
 * Run with: node scripts/check-light.mjs
 */
import { readFileSync } from 'node:fs'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(66)} ${JSON.stringify(got).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const read = (p) => readFileSync(p, 'utf8')
const main = read('src/main/index.ts')
const installer = read('scripts/install-linux.mjs')

/* The 3 seconds: Alt+J booted a second Electron only to say "toggle". */
check('the launcher says it over the socket first', /--unix-socket "\$sock" "http:\/\/wumpy\/\$say"/.test(installer), true)
check('and starts Electron when nothing answers', /&& exit 0',\s+'fi',\s+`exec "\$\{join\(appDir, 'wumpy'\)\}" "\$@"`/.test(installer), true)
check('only toggle, voice and a bare start go that way', /--toggle\) say=toggle[\s\S]{0,80}--voice\) say=voice[\s\S]{0,60}''\) say=show/.test(installer), true)
check('Wumpy listens for them', /listenForLauncher\(\)\n/.test(main) && /server\.listen\(path/.test(main), true)
check('a test copy does not take the shortcut', /app\.commandLine\.hasSwitch\('user-data-dir'\)\) return/.test(main), true)
check('the socket is the user\'s alone', /chmodSync\(path, 0o600\)/.test(main), true)
check('it answers only the three words', /const SOCKET_SAYS: Record<string, string\[\]> = \{ '\/toggle': \['--toggle'\], '\/voice': \['--voice'\], '\/show': \[\] \}/.test(main), true)
check('and does them as a second Wumpy would', /if \(argv\) fromOutside\(argv\)/.test(main) && /app\.on\('second-instance', \(_event, argv\) => fromOutside\(argv\)\)/.test(main), true)

/* The RAM. */
check('gRPC loads when speech is used, not at start', /^import \* as grpc/m.test(read('src/main/nvspeech.ts')), false)
check('nor proto-loader', /^import .* from '@grpc\/proto-loader'/m.test(read('src/main/nvspeech.ts')), false)
check('the Windows updater loads only on Windows', /^import \{ autoUpdater \}/m.test(read('src/main/updater.ts')), false)
check('the network service runs in the main process on Linux', /appendSwitch\('enable-features', 'NetworkServiceInProcess2'\)/.test(main), true)
check('the GPU stays on: WebGL games must pass their check', /disableHardwareAcceleration\(\)/.test(main), false)

console.log(failed ? `\n${failed} light check(s) FAILED` : '\nall light checks pass')
process.exit(failed ? 1 : 0)
