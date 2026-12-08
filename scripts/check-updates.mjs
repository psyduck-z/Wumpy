/**
 * Checks the Windows self-update is wired end to end: the workflow publishes
 * a newer numbered release on every push, every installer knows where to look,
 * and the app looks, installs on restart, and never on Linux or a dev run.
 *
 * Run with: node scripts/check-updates.mjs
 */
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(p, 'utf8')
let failed = 0
const check = (what, ok) => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
}

const flow = read('.github/workflows/windows.yml')
check('the workflow may write a release', /permissions:\s*\n\s*contents: write/.test(flow))
check('each build has a version of its own', /--publish never -c\.extraMetadata\.version=0\.1\.\$\{\{ github\.run_number \}\}/.test(flow))
check('and is published whole, in one step: installer, blockmap and latest.yml', /gh release create "v\$v" "dist\/Wumpy-\$v-setup\.exe" "dist\/Wumpy-\$v-setup\.exe\.blockmap" dist\/latest\.yml/.test(flow))
check('in bash, where the -c.flag survives', /--publish never[^\n]*\n\s*shell: bash/.test(flow))
check('with the token to do it', /GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/.test(flow))
const yml = read('electron-builder.yml')
check('installers know where to look', /publish:\s*\n\s*provider: github\s*\n\s*owner: psyduck-z\s*\n\s*repo: Wumpy\s*\n\s*releaseType: release/.test(yml))
const up = read('src/main/updater.ts')
check('installed builds only, never a dev run', /if \(deps \|\| !app\.isPackaged\) return/.test(up))
check('downloads on Windows only; Linux looks at its source folder', /if \(process\.platform === 'linux'\) \{\s*startLinuxUpdates\(d\)\s*return\s*\}\s*if \(process\.platform !== 'win32'\) return/.test(up))
check('every 30 minutes, as asked', /export const EVERY_MS = 30 \* 60 \* 1000/.test(up))
check('Linux checks every 30 minutes too', /setInterval\(\(\) => void checkLinux\(\), EVERY_MS\)/.test(up))
check('a Linux restart never runs the Windows installer', /if \(linux \|\| state\.stage !== 'ready'\) return false/.test(up))
check('looks at startup and every 30 minutes, and downloads by itself', /setTimeout\(checkForUpdate, 60_000\)/.test(up) && /setInterval\(checkForUpdate, EVERY_MS\)/.test(up) && /autoDownload = true/.test(up))
check('and installs itself once nobody is using Wumpy', /state\.stage === 'ready' && d\.idle\(\)\) d\.restart\(/.test(up))
check('a restart with an update waiting installs it and starts the new one', /quitAndInstall\(true, true\)/.test(up))
const main = read('src/main/index.ts')
check('the app starts it', /startUpdates\(\{/.test(main))
check('idle is nothing running (busyNow: answers, agents, commands...), the panel away, ten quiet minutes',
  /idle: \(\) =>\s*busyNow\(\) === null &&\s*!panel\.onScreen &&\s*Date\.now\(\) - Math\.max\(startedAt, lastTurnEndedAt\) >= QUIET_FOR_MS/.test(main))
check('its restart saves the chat first (through the panel), once nothing is running', /restart: \(why, typed\) => restartWhenFree\(why, typed\)/.test(main) && /function restartWhenFree[\s\S]{0,400}askRestart\(why\)/.test(main))
check('and the chat it left opens again after the installer starts the new one',
  /writeFileSync\(join\(app\.getPath\('userData'\), 'resume-chat\.txt'\), chatId\)/.test(main) && /unlinkSync\(left\)/.test(main))
check('the panel hears every change', /changed: \(state\) => panel\.send\(IPC\.updateState, state\)/.test(main))
const header = read('src/renderer/src/components/Header.tsx')
check('the header shows it downloading', /update\?\.stage === 'downloading'/.test(header) && /updating \{update\.percent \?\? 0\}%/.test(header))
check('and a button once it is ready, held while an answer is written', /update\?\.stage === 'ready'/.test(header) && /disabled=\{busy\}/.test(header))
const appTsx = read('src/renderer/src/App.tsx')
check('which restarts through the chat-saving restart', /: void restartRef\.current\(`to install Wumpy/.test(appTsx))
check('and a restart goes through it before relaunching the old copy', /if \(restartIntoUpdate\(.*\)\) return\s*\n\s*app\.relaunch/.test(main))
const pkg = JSON.parse(read('package.json'))
check('electron-updater ships with the app', Boolean(pkg.dependencies?.['electron-updater']))


/* /update, and the Linux source updater. */
const commands = read('src/renderer/src/commands.ts')
check('/update is a command', /name: 'update',[\s\S]{0,200}kind: 'update', force: \/\^\(force\|anyway\|rebuild\)\$\/i/.test(commands))
check('which asks main to update now', /window\.wumpy\.update\.now\(action\.force\)/.test(appTsx) && /ipcMain\.handle\(IPC\.updateNow, \(_e, force: boolean\) => updateNow\(force === true\)\)/.test(main))
check('the header offers an available update, through /update', /update\?\.stage === 'available'/.test(header) && /runCommandRef\.current\(\{ kind: 'update', force: false \}, '\/update'\)/.test(appTsx))
check('a Linux update restarts once installed', /restart\('to start the updated Wumpy', 'Updated\. Restarting\.'/.test(up))
check('nothing new means nothing built, unless forced', /if \(!about && !force\) \{/.test(up))
const src = read('src/main/sourceupdate.ts')
check('pulls fast-forward only, so nothing is merged or thrown away', /\['pull', '--ff-only', '--quiet', \.\.\.from\]/.test(src) && !/reset --hard|checkout --|stash/.test(src))
check('a branch with no upstream still sees origin\'s commits', /refs\/remotes\/origin\/\$\{branch\}/.test(src) && /HEAD\.\.\$\{pullFrom\.remote\}\/\$\{pullFrom\.branch\}/.test(src))
check('git never waits on a password prompt', /GIT_TERMINAL_PROMPT: '0'/.test(src))
check('builds with the same script a person runs', /run\('npm', \['run', 'install:linux'\]/.test(src))
check('no shell between Wumpy and the build', /spawn\(cmd, args, \{/.test(src) && !/shell: true/.test(src))
check('the install says where it was built from', /writeFileSync\(join\(root, 'source\.txt'\), process\.cwd\(\)\)/.test(read('scripts/install-linux.mjs')))

/* In the background, and without popping up. */
check('Linux builds a found update by itself while nobody is using Wumpy', /if \(state\.stage === 'available'\) void buildInBackground\(d\)/.test(up) && /c\.dirty \|\| !d\.idle\(\)/.test(up))
check('but never from a folder with uncommitted work', /if \(state\.stage !== 'available' \|\| !c\?\.source \|\| c\.dirty/.test(up))
check('a failed background build is not retried in a loop', /failedFor === stateOf\(c\)/.test(up) && /failedFor = stateOf\(c\)/.test(up))
check('and restarts into it once idle, as Windows does', /else if \(state\.stage === 'ready' && d\.idle\(\)\) d\.restart\(/.test(up))
check('an update installed from the tray starts in the tray (Windows)', /process\.platform === 'win32' && updateState\(\)\.stage === 'ready' && !panel\?\.onScreen/.test(main) && /!startsHidden\(\) && !process\.argv\.includes\('--restart'\)\) panel\.show\('launch'\)/.test(main))
check('and the note that says so is read once, whatever the flags', /noted = Date\.now\(\) - statSync\(note\)\.mtimeMs < 10 \* 60_000\s*unlinkSync\(note\)/.test(main) && /return noted \|\| process\.argv\.includes\('--hidden'\)/.test(main))

const { build } = await import('esbuild')
const { join } = await import('node:path')
const { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync, symlinkSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { pathToFileURL } = await import('node:url')
const out = join(process.cwd(), '.updates-check.mjs')
await build({ entryPoints: ['src/main/sourceupdate.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const S = await import(pathToFileURL(out).href)
rmSync(out, { force: true })
check('nothing new says nothing', S.whatsNew({ behind: 0, edited: false }) === '')
check('new commits are counted', S.whatsNew({ behind: 2, edited: false }) === '2 new commits on GitHub')
check('and edits since the install named', S.whatsNew({ behind: 1, edited: true }) === '1 new commit on GitHub and changes made in the source folder since it was installed')
const dir = mkdtempSync(join(tmpdir(), 'wumpy-src-'))
mkdirSync(join(dir, 'src', 'main'), { recursive: true })
mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true })
writeFileSync(join(dir, 'src', 'main', 'a.ts'), '')
writeFileSync(join(dir, 'node_modules', 'x', 'b.js'), '')
utimesSync(join(dir, 'src', 'main', 'a.ts'), 1000, 1000)
utimesSync(join(dir, 'node_modules', 'x', 'b.js'), 9e8, 9e8)
check('the newest edit is of the build inputs', S.newestEdit(dir) === 1_000_000)
check('and node_modules is not an edit', S.newestEdit(dir) < 9e11)
const ran = await S.run('node', ['-e', 'console.log("hi"); process.exit(3)'], dir, 10_000)
check('a failed step is a failure, with its output', ran.ok === false && /hi/.test(ran.out))
check('the tail of a build is its last lines', S.tail('a\nb\nc\nd', 2) === 'c\nd')
rmSync(dir, { recursive: true, force: true })

/* Asked by another device: it keeps at it until it has the build, then restarts. */
{
  const up = read('src/main/updater.ts')
  check('a release not out yet is waited for, not given up on', /update-not-available'[\s\S]{0,200}if \(asked\) notOutYet\(\)/.test(up))
  check('a download asked for restarts now, not after ten quiet minutes', /update-downloaded'[\s\S]{0,700}if \(asked\) void tryAsked\(\)/.test(up))
  check('never in the middle of an answer', /if \(deps\.answering\?\.\(\)\) return again\(30_000\)/.test(up))
  check('for up to 45 minutes, every 2', /const ASKED_FOR_MS = 45 \* 60_000/.test(up) && /const ASKED_AGAIN_MS = 2 \* 60_000/.test(up))
  /* "Always update to the latest version, don't just update step by step." */
  check('still looked for while one waits, so a newer one replaces it', /state\.stage === 'downloading' \|\| state\.stage === 'checking'\) return/.test(up) && !/state\.stage === 'downloading' \|\| state\.stage === 'ready'\) return/.test(up))
  check('the one waiting, found again, is not downloaded again', /if \(state\.stage === 'ready' && info\.version === state\.next\) return/.test(up))
  check('Update pressed: one more look first, and the newest is what restarts', /if \(!\(await stillNewest\(\)\)\) \{\s+restartWhenReady = /.test(up) && /if \(restartWhenReady\) \{[\s\S]{0,200}d\.restart\(/.test(up))
  check('so too when another device asks, and when it installs while idle', /if \(!\(await stillNewest\(\)\)\) return again\(/.test(up) && /void stillNewest\(\)\.then\(\(newest\) =>/.test(up))
  const V = await import('data:text/javascript,' + encodeURIComponent(up.match(/export function newerVersion[\s\S]*?\n\}/)[0].replace(/: string/g, '').replace('): boolean', ')')))
  check('0.1.136 is newer than 0.1.135, and 0.1.135 than 0.1.99', JSON.stringify([V.newerVersion('0.1.136', '0.1.135'), V.newerVersion('0.1.135', '0.1.99'), V.newerVersion('0.1.135', '0.1.135'), V.newerVersion('0.1.134', '0.1.135')]) === '[true,true,false,false]')
  check('the asked device is told which build', /updateWhenAsked\(want, /.test(read('src/main/index.ts')))
}

console.log(failed ? `\n${failed} FAILED of the update checks` : '\nall update checks correct')
process.exit(failed ? 1 : 0)
