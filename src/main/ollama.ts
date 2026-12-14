/**
 * Starting Ollama when it is installed and not running: "after I rebooted,
 * Wumpy says Ollama is not running, even when it's installed".
 *
 * Ollama's own app starts its server at login, when it is set to; after a
 * reboot where it was not, every local model was "not running on this
 * computer" until the user went and opened Ollama by hand. Now Wumpy opens
 * it, the same way the user would: the Ollama app on Windows and macOS (its
 * tray icon and server, models where the app keeps them), `ollama serve`
 * elsewhere.
 *
 * Except a Linux install with a system service (the Arch and official
 * packages' ollama.service): that keeps its models under /var/lib/ollama as
 * its own user, so a server started here as the user would see none of
 * them. Starting the service needs the system password; it is said instead.
 *
 * findOllama is pure, for scripts/check-ollama.mjs.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { MANAGED_ENV, freshOllamaEnv, parseRegEnv } from '@shared/ollamagpu'

export type OllamaStart =
  | { kind: 'start'; command: string; args: string[] }
  | { kind: 'service'; hint: string }
  | { kind: 'missing' }

export function findOllama(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean
): OllamaStart {
  /* The platform's own paths, whatever this runs on (the check runs both everywhere). */
  const join = platform === 'win32' ? win32.join : posix.join
  if (platform === 'win32') {
    /* Where the installer puts it by default, then wherever PATH has it:
       "D:\ollama\lib\ollama\llama..." - installed on D:, found on PATH as
       ollama.exe alone, with the app beside it never looked for. */
    const dirs = [
      env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Ollama'),
      env.ProgramFiles && join(env.ProgramFiles, 'Ollama'),
      ...(env.PATH ?? env.Path ?? '').split(';').map((d) => d.trim().replace(/^"|"$/g, ''))
    ].filter((d): d is string => Boolean(d))
    /* The app: tray icon and server. Hidden, as Windows starts it at login:
       without it the app opens its window, or brings the one already open
       to the front and takes the keyboard - "some sort of terminal just
       flashes ... it steals my keyboard", at every start of Wumpy. */
    for (const dir of dirs) {
      const app = join(dir, 'ollama app.exe')
      if (exists(app)) return { kind: 'start', command: app, args: ['hidden'] }
    }
    for (const dir of dirs) {
      const cli = join(dir, 'ollama.exe')
      if (exists(cli)) return { kind: 'start', command: cli, args: ['serve'] }
    }
    return { kind: 'missing' }
  }
  if (platform === 'darwin' && exists('/Applications/Ollama.app')) {
    return { kind: 'start', command: 'open', args: ['-g', '-a', 'Ollama'] }
  }
  if (platform === 'linux') {
    const units = ['/etc/systemd/system/ollama.service', '/usr/lib/systemd/system/ollama.service', '/lib/systemd/system/ollama.service']
    if (units.some(exists)) return { kind: 'service', hint: 'sudo systemctl enable --now ollama' }
  }
  const dirs = [...(env.PATH ?? '').split(platform === 'win32' ? ';' : ':'), '/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', env.HOME && join(env.HOME, '.local', 'bin')]
  const exe = platform === 'win32' ? 'ollama.exe' : 'ollama'
  for (const dir of dirs) {
    if (!dir) continue
    const path = join(dir, exe)
    if (exists(path)) return { kind: 'start', command: path, args: ['serve'] }
  }
  return { kind: 'missing' }
}

const AGAIN_MS = 2 * 60_000
let lastTried = 0

/**
 * Starts Ollama if it is installed and has not been tried in the last two
 * minutes. Returns what it did, as a sentence for "why is it not ready".
 */
/**
 * What Ollama is started with: on Windows, the user's OLLAMA_ settings as
 * Windows has them now, not as they were when Wumpy started (see
 * freshOllamaEnv). Anything that cannot be read leaves Wumpy's own.
 */
export function ollamaStartEnv(): Record<string, string | undefined> {
  if (process.platform !== 'win32') return process.env
  const read = (key: string): Record<string, string> => {
    try {
      return parseRegEnv(execFileSync('reg', ['query', key], { windowsHide: true, timeout: 5_000, encoding: 'utf8' }))
    } catch {
      return {}
    }
  }
  return freshOllamaEnv(
    process.env,
    read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'),
    read('HKCU\\Environment'),
    MANAGED_ENV
  )
}

/**
 * Whether Ollama answers, given time: the half-minute look gives it a second
 * and a half, which a Wumpy still starting up can spend before it reads the
 * answer, and Ollama was started again while it was running.
 */
export async function ollamaAnswers(ms = 5000): Promise<boolean> {
  return fetch('http://127.0.0.1:11434/api/version', { signal: AbortSignal.timeout(ms) }).then(
    (r) => r.ok,
    () => false
  )
}

/**
 * Starts what findOllama found, left running after Wumpy quits.
 *
 * `ollama serve` on Windows not detached from a console but given one
 * without a window, through `start /b`: detached, the server had no console
 * at all, so every model it loaded - each llama-server it starts is a
 * console program - got a console window of its own, in front, with the
 * keyboard ("it says like a D drive olama/lib/olama/llama"). In the hidden
 * console cmd has, they share it and nothing shows. cmd is gone at once;
 * the server, started by it, is not one of Wumpy's own and outlives it.
 */
export function spawnOllama(found: { command: string; args: string[] }, env: Record<string, string | undefined>): ChildProcess {
  if (process.platform === 'win32' && found.args[0] === 'serve') {
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"start "" /b "${found.command}" ${found.args.join(' ')}"`], {
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
      env
    })
  }
  const child = spawn(found.command, found.args, { detached: true, stdio: 'ignore', windowsHide: true, env })
  child.unref()
  return child
}

export function startOllama(log: (line: string) => void): { started: boolean; why: string } {
  const found = findOllama(process.platform, process.env, existsSync)
  if (found.kind === 'missing') {
    return { started: false, why: 'Ollama is not installed on this computer. Get it from ollama.com, or pick another model with /model.' }
  }
  if (found.kind === 'service') {
    return {
      started: false,
      why: `Ollama is installed as a system service that is not running. Start it with \`${found.hint}\`, or pick another model with /model.`
    }
  }
  if (Date.now() - lastTried < AGAIN_MS) {
    return { started: true, why: 'Ollama is starting. Give it a few seconds, then ask again.' }
  }
  lastTried = Date.now()
  try {
    const child = spawnOllama(found, ollamaStartEnv())
    child.on('error', (err) => log(`[wumpy] could not start Ollama: ${err.message}`))
    log(`[wumpy] Ollama was installed but not running; started ${found.command}${found.args.length ? ' ' + found.args.join(' ') : ''}`)
    return { started: true, why: 'Ollama was not running, so Wumpy started it. Give it a few seconds, then ask again.' }
  } catch (err) {
    return { started: false, why: `Ollama is installed but would not start: ${err instanceof Error ? err.message : String(err)}` }
  }
}
