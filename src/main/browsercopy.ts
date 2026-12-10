import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserInfo } from '@shared/browsers'
import { browserOrder, selfContained } from '@shared/extract'

/**
 * A browser's own page, from the browser itself: "/extract chrome://dino"
 * rebuilt by the model "was not nearly as accurate". The page is not on the
 * web, but the browser on this computer has it. So an installed Chrome,
 * Chromium, Edge or Brave is started hidden (headless, a throwaway profile,
 * nothing on screen and nothing of theirs touched), asked for the page over
 * its debugging connection, and closed.
 *
 * Asked with its scripts off: what comes back is the page as the browser
 * sends it, before anything ran, so the copy starts itself exactly as the
 * original does. chrome://dino comes back whole - game, sprites (inline)
 * and all - and plays from a file. A page built from the browser's own
 * parts (chrome://settings) does not, and is said not to: see
 * selfContained.
 */
export async function browserCopy(url: string, browsers: BrowserInfo[]): Promise<{ html: string; title: string; browser: string } | { why: string }> {
  const order = browserOrder(url)
  const pick = order.map((id) => browsers.find((b) => b.id === id)).find((b): b is BrowserInfo => Boolean(b))
  if (!pick) return { why: `no browser that has ${url} is installed (${order.join(', ')})` }
  const profile = mkdtempSync(join(tmpdir(), 'wumpy-copy-'))
  const [program, ...rest] = pick.exec.filter((a) => !/^%[a-zA-Z]$/.test(a))
  const child = spawn(
    program,
    [
      ...rest,
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--mute-audio',
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      'about:blank'
    ],
    { stdio: 'ignore', windowsHide: true }
  )
  let exited = false
  child.on('exit', () => (exited = true))
  child.on('error', () => (exited = true))
  const stop = (): void => {
    if (!exited && child.pid) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
      else child.kill()
    }
    /* The browser lets go of its profile a moment after it is gone. */
    setTimeout(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }), 1500)
  }
  try {
    /* It says where it listens in a file in the profile. */
    const portFile = join(profile, 'DevToolsActivePort')
    for (let i = 0; i < 100 && !exited && !existsSync(portFile); i++) await wait(100)
    if (!existsSync(portFile)) return { why: `${pick.name} did not start` }
    await wait(100)
    const [port, path] = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
    const page = await ask(`ws://127.0.0.1:${port}${path}`, url)
    if ('why' in page) return { why: `${pick.name} would not show it (${page.why})` }
    const whole = selfContained(page.html)
    if (!whole.ok) return { why: `${pick.name} builds it from its own parts (${whole.why}), so a copy would not run outside it` }
    return { html: `<!DOCTYPE html>\n${page.html}\n`, title: page.title, browser: pick.name }
  } catch (err) {
    return { why: `${pick.name} would not show it (${err instanceof Error ? err.message : String(err)})` }
  } finally {
    stop()
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** One tab, scripts off, the page loaded; its HTML and title. */
async function ask(socket: string, url: string): Promise<{ html: string; title: string } | { why: string }> {
  const ws = new WebSocket(socket)
  await new Promise<void>((ok, no) => {
    ws.addEventListener('open', () => ok(), { once: true })
    ws.addEventListener('error', () => no(new Error('no debugging connection')), { once: true })
  })
  let id = 0
  const loaded = new Set<string>()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as { method?: string; sessionId?: string }
    if (m.method === 'Page.loadEventFired' && m.sessionId) loaded.add(m.sessionId)
  })
  const call = <T>(method: string, params: object = {}, sessionId?: string): Promise<T> =>
    new Promise((ok, no) => {
      const n = ++id
      const timer = setTimeout(() => no(new Error(`${method} timed out`)), 15_000)
      const on = (e: MessageEvent): void => {
        const m = JSON.parse(String(e.data)) as { id?: number; result?: T; error?: { message: string } }
        if (m.id !== n) return
        ws.removeEventListener('message', on)
        clearTimeout(timer)
        if (m.error) no(new Error(m.error.message))
        else ok(m.result as T)
      }
      ws.addEventListener('message', on)
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  try {
    const { targetId } = await call<{ targetId: string }>('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await call<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    await call('Page.enable', {}, sessionId)
    await call('Emulation.setScriptExecutionDisabled', { value: true }, sessionId)
    await call('Page.navigate', { url }, sessionId)
    for (let i = 0; i < 80 && !loaded.has(sessionId); i++) await wait(100)
    await wait(300)
    type Value = { result?: { value?: string } }
    const html = (await call<Value>('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true }, sessionId)).result?.value ?? ''
    const title = (await call<Value>('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, sessionId)).result?.value ?? ''
    if (html.length < 200) return { why: 'it came back empty' }
    return { html, title }
  } finally {
    ws.close()
  }
}
