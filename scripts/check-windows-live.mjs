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
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const log = join(dir, 'watch.log')
const SECONDS = 110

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
$end = (Get-Date).AddSeconds(${SECONDS + 15})
while ((Get-Date) -lt $end) {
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

await stamp('started as at login (--hidden)')
const first = launch(['--hidden'])
await wait(40_000)
await stamp('opened (a second launch)')
launch([])
await wait((SECONDS - 40) * 1000)
await stamp('quitting')
try {
  execFileSync('taskkill', ['/PID', String(first.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
} catch {
  /* gone already */
}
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
const root = String(first.pid)
const fromWumpy = (pid) => {
  for (let p = pid, n = 0; p && n < 30; p = parent.get(p), n++) if (p === root) return true
  return false
}

console.log(`\nEverything Wumpy started (pid ${root}), and every window and change of focus:`)
let consoles = 0
let electron = 0
for (const [time, kind, a, b, c, d] of all) {
  if (kind === 'MARK') console.log(`\n${time}  --- ${a} ---`)
  if (kind === 'START' && fromWumpy(a) && a !== root && c?.toLowerCase() === exe.toLowerCase()) electron++
  else if (kind === 'START' && fromWumpy(a) && a !== root)
    console.log(`${time}  started  ${c} (pid ${a}, from ${name.get(b) ?? b})  ${(d ?? '').slice(0, 220)}`)
  if (kind === 'WINDOW' || kind === 'FRONT') {
    const [, pid, cls, title] = [a, b, c, d]
    const mine = fromWumpy(pid) || pid === root
    const console_ = /ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|PseudoConsoleWindow/.test(cls ?? '')
    if (kind === 'WINDOW' && console_ && mine) consoles++
    console.log(
      `${time}  ${kind === 'WINDOW' ? 'window ' : 'focus  '}  ${cls} "${title ?? ''}" of ${name.get(pid) ?? 'pid ' + pid}${mine ? ' (Wumpy)' : ''}${console_ ? '  <-- A CONSOLE' : ''}`
    )
  }
}
console.log(`\n(and ${electron} of Electron's own processes)`)
console.log(consoles ? `\n${consoles} console window(s) from Wumpy.` : '\nNo console window from Wumpy.')
process.exit(consoles ? 1 : 0)
