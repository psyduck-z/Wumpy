/**
 * A chat request, to whichever provider: the OpenAI-shaped endpoint for the
 * hosted ones, Ollama's own /api/chat for Ollama, answered in the OpenAI shape
 * either way - so every caller reads one kind of Response. See
 * @shared/ollamanative for why Ollama needs its own.
 */
import { request } from 'node:http'
import { Readable } from 'node:stream'
import { PROVIDERS, type ProviderId } from '@shared/cloud'
import { contextFor, contextLimit, errorBody, streamLine, timingLine, toNative, wholeAnswer, type OpenAiRequest } from '@shared/ollamanative'

/** The server, without the /v1 the OpenAI-shaped endpoint lives under. */
function ollamaRoot(): string {
  return PROVIDERS.ollama.base.replace(/\/v1\/?$/, '')
}

/** Per model: what it can hold. */
const limits = new Map<string, number | null>()
/** The models Wumpy has loaded this session: the ones it may unload when another is picked. */
const ours = new Set<string>()

interface Loaded {
  name: string
  context: number
}
/** What Ollama has in memory now, and at what context (/api/ps). Empty when it cannot say. */
async function loadedNow(): Promise<Loaded[]> {
  try {
    const r = await fetch(`${ollamaRoot()}/api/ps`, { signal: AbortSignal.timeout(3_000) })
    if (!r.ok) return []
    const body = (await r.json()) as { models?: Array<{ name?: string; model?: string; context_length?: number }> }
    return (body.models ?? []).map((m) => ({ name: m.name ?? m.model ?? '', context: typeof m.context_length === 'number' ? m.context_length : 0 }))
  } catch {
    return []
  }
}

/** Ollama's /api/ps as it answers, or null. */
export async function ollamaPs(): Promise<unknown> {
  try {
    const r = await fetch(`${ollamaRoot()}/api/ps`, { signal: AbortSignal.timeout(3_000) })
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

/**
 * Whether this model is in Ollama's memory right now; null when Ollama does
 * not answer. A bare name is Ollama's `:latest`.
 */
export async function isLoaded(model: string): Promise<boolean | null> {
  try {
    const r = await fetch(`${ollamaRoot()}/api/ps`, { signal: AbortSignal.timeout(3_000) })
    if (!r.ok) return null
    const body = (await r.json()) as { models?: Array<{ name?: string; model?: string }> }
    return (body.models ?? []).some((m) => [m.name, m.model].some((n) => n === model || n === `${model}:latest`))
  } catch {
    return null
  }
}

/**
 * Takes out of memory the other models Wumpy loaded, before loading this one.
 * Ollama keeps a model half an hour after Wumpy's last use (toNative's
 * keep_alive); a 23 GB Qwen 3.6 still held while a 37 GB Qwen 4 loads is
 * 60 GB on a 64 GB laptop, and what does not fit is swapped - every word
 * slower. Only models Wumpy loaded: one they loaded themselves stays.
 */
async function unloadOthers(model: string, loaded: Loaded[]): Promise<void> {
  for (const m of loaded) {
    if (m.name === model || !ours.has(m.name)) continue
    await fetch(`${ollamaRoot()}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: m.name, keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000)
    })
      .then(() => console.log(`[wumpy] ollama: unloaded ${m.name}, which Wumpy had loaded, to make room for ${model}`))
      .catch(() => undefined)
    ours.delete(m.name)
  }
}

/** Every model Wumpy loaded, let go now: Settings → "Use Ollama" turned off. Returns their names. */
export async function unloadOurs(also: string[] = []): Promise<string[]> {
  const names = [...new Set([...ours, ...also.filter(Boolean)])]
  for (const name of names)
    await fetch(`${ollamaRoot()}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name, keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000)
    }).catch(() => undefined)
  ours.clear()
  return names
}

async function limitOf(model: string, signal?: AbortSignal | null): Promise<number | undefined> {
  if (!limits.has(model)) {
    const got = await fetch(`${ollamaRoot()}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: signal ?? AbortSignal.timeout(10_000)
    })
      .then(async (r) => (r.ok ? contextLimit(await r.json()) : null))
      .catch(() => null)
    /* Not remembered when the call itself failed, so the next request asks again. */
    if (got !== null) limits.set(model, got)
    return got ?? undefined
  }
  return limits.get(model) ?? undefined
}

/**
 * A POST through node:http rather than fetch. Ollama sends no headers until
 * the model's first word, which on a laptop reading Wumpy's prompt can be
 * minutes; fetch gives up on headers after five (undici's headersTimeout,
 * "fetch failed", which reads as "could not reach the provider"). This has
 * no such limit; the caller's signal and the turn's own quiet cap still do.
 */
function post(url: string, body: string, signal?: AbortSignal | null): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, signal: signal ?? undefined }, (res) => {
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status: res.statusCode ?? 500 }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

export async function chatFetch(provider: ProviderId, init: RequestInit): Promise<Response> {
  if (provider !== 'ollama') return fetch(`${PROVIDERS[provider].base}/chat/completions`, init)
  const req = JSON.parse(String(init.body)) as OpenAiRequest
  const loaded = await loadedNow()
  await unloadOthers(req.model, loaded)
  /* Loaded already, at a size that fits: that size, so it is not reloaded. */
  const now = loaded.find((m) => m.name === req.model)?.context ?? 0
  const numCtx = contextFor(req, now, await limitOf(req.model, init.signal))
  ours.add(req.model)
  const native = JSON.stringify(toNative(req, numCtx))
  /* What went, so the log shows a request that reached Ollama and never came back. */
  const what = req.max_tokens === 1 ? 'warm-up' : req.stream === false ? 'request' : 'turn'
  const started = Date.now()
  console.log(`[wumpy] ollama ${req.model}: ${what} sent, ${req.messages.length} messages, ~${Math.round(native.length / 4).toLocaleString('en-US')} tokens, context ${numCtx}`)
  const timing = (line: string): void => {
    const t = timingLine(line)
    if (t) console.log(`[wumpy] ollama ${req.model}: ${what} ${t}`)
  }
  let res: Response
  try {
    res = await post(`${ollamaRoot()}/api/chat`, native, init.signal)
  } catch (err) {
    console.log(`[wumpy] ollama ${req.model}: ${what} failed after ${Math.round((Date.now() - started) / 1000)}s: ${err instanceof Error ? err.message : String(err)}`)
    throw err
  }
  const headers = { 'Content-Type': req.stream === false ? 'application/json' : 'text/event-stream' }
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '')
    console.log(`[wumpy] ollama ${req.model}: ${what} refused (${res.status}) after ${Math.round((Date.now() - started) / 1000)}s: ${body.slice(0, 300)}`)
    return new Response(errorBody(body), { status: res.status, headers: { 'Content-Type': 'application/json' } })
  }
  console.log(`[wumpy] ollama ${req.model}: first word of the ${what} after ${Math.round((Date.now() - started) / 1000)}s`)
  if (req.stream === false) {
    const body = await res.text()
    timing(body)
    return new Response(wholeAnswer(body), { status: res.status, headers })
  }
  /* Line by line: Ollama streams one JSON object a line. */
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          timing(buffer)
          const rest = streamLine(buffer)
          if (rest) controller.enqueue(encoder.encode(rest))
          controller.close()
          return
        }
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const l of lines) if (l.includes('"done":true')) timing(l)
        const out = lines.map(streamLine).join('')
        if (out) {
          controller.enqueue(encoder.encode(out))
          return
        }
      }
    },
    cancel(reason) {
      void reader.cancel(reason)
    }
  })
  return new Response(body, { status: res.status, headers })
}
