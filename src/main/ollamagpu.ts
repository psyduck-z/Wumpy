/**
 * Settings → "Use graphics for local models", on Windows: the user's
 * environment settings that tell Ollama to use the built-in GPU, and Ollama
 * restarted so it reads them (see @shared/ollamagpu).
 *
 * Set for the user (HKCU\Environment), so Ollama started any other way - the
 * Start menu, at login - uses them too, and taken away again when it is
 * turned off. Ollama is restarted only when something changed, and only the
 * server and its tray app: an `ollama run` open in a terminal is left alone.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { GPU_ENV, gpuChanges } from '@shared/ollamagpu'
import { findOllama } from './ollama'

function run(file: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 30_000 }, (err, out) => resolve({ ok: !err, out: String(out ?? '') }))
  })
}

async function readUserEnv(name: string): Promise<string | null> {
  const r = await run('reg', ['query', 'HKCU\\Environment', '/v', name])
  if (!r.ok) return null
  const m = new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, 'm').exec(r.out)
  return m ? m[1].trim() : null
}

/**
 * Brings the user's settings and Wumpy's own environment in line with `on`,
 * and restarts Ollama when that changed anything and it is running. Returns
 * whether Ollama was restarted.
 */
export async function applyOllamaGpu(on: boolean, running: boolean, log: (line: string) => void): Promise<boolean> {
  if (process.platform !== 'win32') return false
  /* Wumpy's own copy: an Ollama Wumpy starts later (main/ollama.ts) inherits it. */
  for (const [name, value] of Object.entries(GPU_ENV)) {
    if (on) process.env[name] = value
    else delete process.env[name]
  }
  const now: Record<string, string | null> = {}
  for (const name of Object.keys(GPU_ENV)) now[name] = await readUserEnv(name)
  const changes = gpuChanges(on, now)
  if (Object.keys(changes).length === 0) return false

  /* SetEnvironmentVariable for the user also tells Windows, so what starts next sees it. Constant names and values only. */
  const script = Object.entries(changes)
    .map(([name, value]) => `[Environment]::SetEnvironmentVariable('${name}', ${value === null ? '$null' : `'${value}'`}, 'User')`)
    .join('; ')
  const set = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  log(`[wumpy] Ollama graphics ${on ? 'on' : 'off'}: ${set.ok ? 'set' : 'could not set'} ${Object.keys(changes).join(', ')} for this user`)
  if (!set.ok || !running) return false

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
    const child = spawn(found.command, found.args, { detached: true, stdio: 'ignore', windowsHide: true, env: process.env })
    child.on('error', (err) => log(`[wumpy] could not start Ollama again: ${err.message}`))
    child.unref()
    log(`[wumpy] restarted Ollama so it reads the graphics settings (${found.command})`)
    return true
  } catch (err) {
    log(`[wumpy] could not start Ollama again: ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}
