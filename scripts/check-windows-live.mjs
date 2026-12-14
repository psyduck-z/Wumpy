/**
 * "There's always some sort of terminal that just flashes ... it steals my
 * keyboard" - when Wumpy starts, and again when it is opened.
 *
 * Wumpy, built, started the way a login starts it (--hidden), then opened by
 * a second launch, on Windows for real. Every program started while it runs
 * is written down (Win32_ProcessStartTrace), and so is every window that
 * appears and every change of the window with the keyboard. What Wumpy
 * started is printed with the windows each one showed; a console window from
 * any of them is a failure.
 *
 * Windows only, and needs the build (dist/win-unpacked):
 *   node scripts/check-windows-live.mjs
 */
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if (process.platform !== 'win32') {
  console.log('Windows only.')
  process.exit(0)
}

const unpacked = resolve('dist/win-unpacked')
const exe = existsSync(unpacked) && readdirSync(unpacked).find((f) => /\.exe$/i.test(f) && !/uninstall/i.test(f))
if (!exe) {
  console.error('No dist/win-unpacked build.')
  process.exit(1)
}
const app = join(unpacked, exe)
const dir = mkdtempSync(join(tmpdir(), 'wumpy-windows-'))
const userData = join(dir, 'user-data')
mkdirSync(userData, { recursive: true })
const log = join(dir, 'watch.log')
/* `--ollama=<model>`: with Ollama installed, Wumpy on that model - from Ollama not running, then again with it running. */
const MODEL = process.argv.find((a) => a.startsWith('--ollama='))?.slice(9) ?? ''
const NO_APP = process.argv.includes('--no-app')
const ROUND_MS = 70_000

const watcher = `
$ErrorActionPreference = 'Continue'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Win {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static string Describe(IntPtr h) {
    var c = new StringBuilder(256); GetClassName(h, c, 256);
    var t = new StringBuilder(256); GetWindowText(h, t, 256);
    uint pid; GetWindowThreadProcessId(h, out pid);
    return h.ToInt64() + "\\t" + pid + "\\t" + c + "\\t" + t;
  }
  public static string[] Visible() {
    var all = new List<string>();
    EnumWindows((h, l) => { if (IsWindowVisible(h)) all.Add(Describe(h)); return true; }, IntPtr.Zero);
    return all.ToArray();
  }
  public static string Foreground() { var h = GetForegroundWindow(); return h == IntPtr.Zero ? "" : Describe(h); }
}
'@
$out = '${log.replace(/'/g, "''")}'
function Say($line) { Add-Content -LiteralPath $out -Value ("{0}\`t{1}" -f [DateTime]::Now.ToString('HH:mm:ss.fff'), $line) }
Register-CimIndicationEvent -ClassName Win32_ProcessStartTrace -SourceIdentifier started | Out-Null
$seen = @{}
foreach ($w in [Win]::Visible()) { $seen[$w.Split("\`t")[0]] = 1 }
$front = ''
Say "READY"
$end = (Get-Date).AddSeconds(900)
while ((Get-Date) -lt $end -and -not (Test-Path -LiteralPath '${join(dir, 'stop').replace(/'/g, "''")}')) {
  foreach ($e in @(Get-Event -SourceIdentifier started -ErrorAction SilentlyContinue)) {
    $p = $e.SourceEventArgs.NewEvent
    $line = ''
    try { $line = (Get-CimInstance Win32_Process -Filter ("ProcessId=" + $p.ProcessID) -ErrorAction Stop).CommandLine } catch {}
    Say ("START\`t{0}\`t{1}\`t{2}\`t{3}" -f $p.ProcessID, $p.ParentProcessID, $p.ProcessName, $line)
    Remove-Event -EventIdentifier $e.EventIdentifier
  }
  foreach ($w in [Win]::Visible()) {
    $h = $w.Split("\`t")[0]
    if (-not $seen.ContainsKey($h)) { $seen[$h] = 1; Say ("WINDOW\`t" + $w) }
  }
  $f = [Win]::Foreground()
  if ($f -ne $front) { $front = $f; Say ("FRONT\`t" + $f) }
  Start-Sleep -Milliseconds 40
}
Say "DONE"
`
writeFileSync(join(dir, 'watch.ps1'), watcher)
const watching = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'watch.ps1')], {
  windowsHide: true,
  stdio: ['ignore', 'inherit', 'inherit']
})

const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').split(/\r?\n/).filter(Boolean) : [])
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (let i = 0; i < 300 && !lines().some((l) => l.endsWith('READY')); i++) await wait(100)
if (!lines().some((l) => l.endsWith('READY'))) {
  console.error('The watcher did not start.')
  process.exit(1)
}

const stamp = async (what) => {
  for (let i = 0; i < 20; i++) {
    try {
      return writeFileSync(log, `${new Date().toTimeString().slice(0, 8)}.000\tMARK\t${what}\n`, { flag: 'a' })
    } catch {
      await wait(25) /* the watcher has it open for a moment */
    }
  }
}
const launch = (args) => spawn(app, [`--user-data-dir=${userData}`, ...args], { stdio: 'ignore', detached: false })
const ollamaDir = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama')
const API = 'http://127.0.0.1:11434'
const quiet = (file, args) => {
  try {
    execFileSync(file, args, { windowsHide: true, stdio: 'ignore' })
  } catch {
    /* nothing to stop */
  }
}
const stopOllama = () => ['ollama app.exe', 'ollama.exe', 'llama-server.exe'].forEach((n) => quiet('taskkill', ['/IM', n, '/F']))
const up = async () => fetch(`${API}/api/version`).then((r) => r.ok, () => false)
const roots = []
let upBeforeRestart = false

/* One round: started as a login starts it, opened by a second launch, then gone. */
async function round(what) {
  await stamp(`${what}: started as at login (--hidden)`)
  const wumpy = launch(['--hidden'])
  roots.push(String(wumpy.pid))
  await wait(ROUND_MS / 2)
  await stamp(`${what}: opened (a second launch)`)
  launch([])
  await wait(ROUND_MS / 2)
  await stamp(`${what}: quit`)
  /* Wumpy alone: an Ollama it started keeps running, as it does when Wumpy quits. */
  quiet('taskkill', ['/PID', String(wumpy.pid), '/F'])
  await wait(3000)
}

if (MODEL) {
  /* Installed by the workflow; the model fetched here, from Ollama's app as the Start menu starts it.
     --no-app: from `ollama serve` started as Wumpy started it before, detached with no console, and a
     model loaded - the llama-server windows "D:\ollama\lib\ollama\llama..." should show here. */
  if (NO_APP) {
    stopOllama()
    await wait(2000)
    await stamp('before Wumpy: ollama serve started the old way (detached), a model loaded')
    spawn(join(ollamaDir, 'ollama.exe'), ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  } else if (!(await up())) spawn(join(ollamaDir, 'ollama app.exe'), [], { detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 60 && !(await up()); i++) await wait(1000)
  const pulled = await fetch(`${API}/api/pull`, { method: 'POST', body: JSON.stringify({ model: MODEL, stream: false }) }).then((r) => r.text(), (e) => String(e))
  console.log(`Ollama ${(await up()) ? 'up' : 'NOT up'}; pull ${MODEL}: ${pulled.slice(0, 200)}`)
  if (NO_APP) {
    await fetch(`${API}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, prompt: 'hi', stream: false, options: { num_predict: 4 } }) }).catch(() => undefined)
    await wait(3000)
    await stamp('before Wumpy: done')
  }
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ model: MODEL }))
  stopOllama()
  await wait(2000)
  /* Ollama on another drive with only ollama.exe found: Wumpy starts `ollama serve` itself. */
  if (NO_APP) renameSync(join(ollamaDir, 'ollama app.exe'), join(ollamaDir, 'ollama app.exe.off'))
  await round('Ollama not running yet, as after a reboot')
  console.log(`Ollama answering after Wumpy started it: ${await up()}`)
  /* The model unloaded, so opening Wumpy again loads it again. */
  await fetch(`${API}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }) }).catch(() => undefined)
  await wait(3000)
  upBeforeRestart = await up()
  console.log(`Ollama answering before the restart round: ${upBeforeRestart}`)
  await round('Ollama running, as after a restart of Wumpy')
  console.log(`Ollama answering after it: ${await up()}`)
} else {
  await round('Wumpy')
}
if (NO_APP) {
  stopOllama()
  renameSync(join(ollamaDir, 'ollama app.exe.off'), join(ollamaDir, 'ollama app.exe'))
}
writeFileSync(join(dir, 'stop'), '')
await new Promise((r) => watching.on('exit', r))

/* ------------------------------------------------------------- the report */

const all = lines().map((l) => l.split('\t'))
const parent = new Map()
const name = new Map()
const command = new Map()
for (const [, kind, pid, ppid, exeName, cmd] of all) {
  if (kind !== 'START') continue
  parent.set(pid, ppid)
  name.set(pid, exeName)
  command.set(pid, cmd ?? '')
}
const fromWumpy = (pid) => {
  for (let p = pid, n = 0; p && n < 30; p = parent.get(p), n++) if (roots.includes(p)) return true
  return false
}

console.log(`\nEverything Wumpy (${roots.join(', ')}) and Ollama started, and every window and change of focus:`)
let consoles = 0
let before = 0
let electron = 0
const wrong = []
let during = ''
for (const [time, kind, a, b, c, d] of all) {
  if (kind === 'MARK') console.log(`\n${time}  --- ${(during = a)} ---`)
  /* Ollama's app, started hidden or not at all: its window opening, or coming to the front, is what took the keyboard. */
  if (during && !during.startsWith('before Wumpy') && (kind === 'WINDOW' || kind === 'FRONT') && /^ollama|^llama/i.test(name.get(b) ?? '') && !/quit$/.test(during))
    wrong.push(`${time} Ollama's window ${kind === 'WINDOW' ? 'opened' : 'took the keyboard'} (${during})`)
  /* Only when it really was: Ollama's app here does not bring its server back after being force-closed. */
  if (kind === 'START' && (/^ollama app/i.test(c ?? '') || (/^ollama\.exe$/i.test(c ?? '') && /\bserve\b/.test(d ?? ''))) && fromWumpy(a) && /Ollama running/.test(during) && upBeforeRestart)
    wrong.push(`${time} Wumpy started Ollama while it was running`)
  const shown = fromWumpy(a) || /ollama/i.test(c ?? '') || /ollama/i.test(name.get(b) ?? '')
  if (kind === 'START' && fromWumpy(a) && !roots.includes(a) && c?.toLowerCase() === exe.toLowerCase()) electron++
  else if (kind === 'START' && shown && !roots.includes(a))
    console.log(`${time}  started  ${c} (pid ${a}, from ${name.get(b) ?? b})  ${(d ?? '').slice(0, 220)}`)
  if (kind === 'WINDOW' || kind === 'FRONT') {
    const [, pid, cls, title] = [a, b, c, d]
    const mine = fromWumpy(pid) || roots.includes(pid)
    const console_ = /ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|PseudoConsoleWindow/.test(cls ?? '')
    /* Any new one: Ollama's, started by Wumpy or not, is what would flash. */
    /* Any new one while Wumpy runs: Ollama's, started by Wumpy or not, is what would flash. Before it, the old way, for comparison. */
    if (kind === 'WINDOW' && console_ && during.startsWith('before Wumpy') && !during.endsWith('done')) before++
    else if (kind === 'WINDOW' && console_ && during) consoles++
    console.log(
      `${time}  ${kind === 'WINDOW' ? 'window ' : 'focus  '}  ${cls} "${title ?? ''}" of ${name.get(pid) ?? 'pid ' + pid}${mine ? ' (Wumpy)' : ''}${console_ ? '  <-- A CONSOLE' : ''}`
    )
  }
}
console.log(`\n(and ${electron} of Electron's own processes)`)
if (NO_APP) console.log(`\nThe old way, before Wumpy: ${before} console window(s).`)
console.log(consoles ? `\n${consoles} console window(s) appeared with Wumpy.` : '\nNo console window appeared with Wumpy.')
const wumpyLog = join(userData, 'wumpy.log')
if (existsSync(wumpyLog)) {
  console.log('\nWhat Wumpy wrote about Ollama:')
  for (const l of readFileSync(wumpyLog, 'utf8').split(/\r?\n/)) if (/ollama|graphics|warm|answering/i.test(l)) console.log('  ' + l.slice(0, 240))
}
for (const f of ['app.log', 'server.log']) {
  const file = join(process.env.LOCALAPPDATA ?? '', 'Ollama', f)
  if (MODEL && existsSync(file)) console.log(`\nOllama's ${f}, last lines:\n${readFileSync(file, 'utf8').split(/\r?\n/).slice(-40).map((l) => '  ' + l.slice(0, 240)).join('\n')}`)
}
for (const w of wrong) console.log(`WRONG: ${w}`)
process.exit(consoles || wrong.length ? 1 : 0)
