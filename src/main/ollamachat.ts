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

/** Per model: what it can hold, and the context last asked for (kept, so it is not reloaded for less). */
const limits = new Map<string, number | null>()
const given = new Map<string, number>()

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
  const numCtx = contextFor(req, given.get(req.model) ?? 0, await limitOf(req.model, init.signal))
  given.set(req.model, numCtx)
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
