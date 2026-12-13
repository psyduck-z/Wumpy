/**
 * Ollama's settings that Wumpy manages, on Windows: the built-in GPU
 * (Settings → "Use graphics for local models") and two requests at once while
 * self-review is on - set as the user's environment, and Ollama restarted so
 * it reads them (see @shared/ollamagpu).
 *
 * Set for the user (HKCU\Environment), so Ollama started any other way - the
 * Start menu, at login - uses them too, and taken away again when it is
 * turned off. Ollama is restarted only when something changed, and only the
 * server and its tray app: an `ollama run` open in a terminal is left alone.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { envChanges, parseRegEnv } from '@shared/ollamagpu'
import { findOllama, ollamaStartEnv } from './ollama'

function run(file: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 30_000 }, (err, out) => resolve({ ok: !err, out: String(out ?? '') }))
  })
}

/*
 * The user's settings, in one `reg query` for all of them: it was one per
 * name, three helper programs at every start - "some sort of terminal just
 * flashes up". Hidden, and now one.
 */
async function readUserEnv(): Promise<Record<string, string>> {
  const r = await run('reg', ['query', 'HKCU\\Environment'])
  return r.ok ? parseRegEnv(r.out) : {}
}

/**
 * Brings the user's settings and Wumpy's own environment in line with
 * `wanted` (@shared/ollamagpu ollamaEnv), and restarts Ollama when that
 * changed anything and it is running. Returns the names that changed when
 * Ollama was restarted, else an empty list.
 */
export async function applyOllamaEnv(wanted: Record<string, string | null>, running: boolean, log: (line: string) => void): Promise<string[]> {
  if (process.platform !== 'win32') return []
  /* Wumpy's own copy: an Ollama Wumpy starts later (main/ollama.ts) inherits it. */
  for (const [name, value] of Object.entries(wanted)) {
    if (value !== null) process.env[name] = value
    else delete process.env[name]
  }
  const now: Record<string, string | null> = {}
  const user = await readUserEnv()
  for (const name of Object.keys(wanted)) now[name] = Object.entries(user).find(([n]) => n.toUpperCase() === name)?.[1] ?? null
  const changes = envChanges(wanted, now)
  if (Object.keys(changes).length === 0) return []

  /* SetEnvironmentVariable for the user also tells Windows, so what starts next sees it. Constant names and values only. */
  const script = Object.entries(changes)
    .map(([name, value]) => `[Environment]::SetEnvironmentVariable('${name}', ${value === null ? '$null' : `'${value}'`}, 'User')`)
    .join('; ')
  const set = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  log(`[wumpy] Ollama settings: ${set.ok ? 'set' : 'could not set'} ${Object.entries(changes).map(([n, v]) => `${n}=${v ?? '(none)'}`).join(', ')} for this user`)
  if (!set.ok || !running) return []

  return (await restartOllama(log)) ? Object.keys(changes) : []
}

/**
 * Stops Ollama's server and tray app and starts the server again with
 * Wumpy's environment, so it reads the settings above. True when it was
 * started again.
 */
export async function restartOllama(log: (line: string) => void): Promise<boolean> {
  if (process.platform !== 'win32') return false
  const found = findOllama('win32', process.env, existsSync)
  if (found.kind !== 'start') return false
  await run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'ollama app.exe' -or ($_.Name -eq 'ollama.exe' -and $_.CommandLine -match '\\s(serve|runner)(\\s|$)') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
  ])
  await new Promise((r) => setTimeout(r, 1500))
  try {
    const child = spawn(found.command, found.args, { detached: true, stdio: 'ignore', windowsHide: true, env: ollamaStartEnv() })
    child.on('error', (err) => log(`[wumpy] could not start Ollama again: ${err.message}`))
    child.unref()
    log(`[wumpy] restarted Ollama so it reads them (${found.command})`)
    return true
  } catch (err) {
    log(`[wumpy] could not start Ollama again: ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}
