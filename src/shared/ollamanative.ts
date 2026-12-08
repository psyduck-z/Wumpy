/**
 * Ollama through its own API, not the OpenAI-shaped one: "Ollama returned
 * 400: the prompt is longer than the current context length... adjust the
 * context length in settings", on Qwen 3.5 35B A3B, instantly.
 *
 * Wumpy's instructions alone are about 14,000 tokens. Ollama loads a model
 * with the context its settings give it - 4,096 by default, less on a small
 * machine - and the OpenAI-shaped endpoint has no way to ask for more: an
 * older Ollama cut the prompt down without a word (2,050 tokens kept, here),
 * a newer one refuses it. Its own /api/chat takes `options.num_ctx` per
 * request, so that is what is sent, sized to the prompt; the answer is turned
 * back into the OpenAI shape, so nothing past the request changes.
 *
 * Pure, for scripts/check-ollama.mjs; main/ollamachat.ts does the fetching.
 */

interface Part {
  type?: string
  text?: string
  image_url?: { url?: string } | string
}
interface OpenAiMessage {
  role: string
  content: string | Part[] | null
}
export interface OpenAiRequest {
  model: string
  messages: OpenAiMessage[]
  stream?: boolean
  temperature?: number
  max_tokens?: number
}

/**
 * The least context asked for, and the steps above it.
 *
 * 4k, the size Ollama gives a model by default - what `ollama run` in a
 * terminal loads it with. "In the terminal it's 20 to 30 seconds, in Wumpy
 * two minutes": Wumpy asked for 32k, so going between the two reloaded all
 * 37 GB of the model each way, and the 32k working memory beside a second
 * model kept loaded could fill the laptop's RAM (writing fell from 9.9 to
 * 3.1 tokens a second). A model already loaded big enough is used at the
 * size it has (`before`); a bigger one is asked for only when a chat needs it.
 */
const LEAST_CTX = 4_096
/** What a reply is given room for: an answer longer than this still finishes (Ollama shifts the window). */
const REPLY_ROOM = 2_048

/**
 * The context to ask for: the prompt (a character in three, which over- rather
 * than under-counts) and room for the reply, rounded up to a power of two,
 * never below what this model was last given (`before`: going down reloads it
 * for nothing) and never above what the model can hold (`most`).
 */
export function contextFor(req: OpenAiRequest, before = 0, most = 131_072): number {
  let chars = 0
  let images = 0
  for (const m of req.messages) {
    if (typeof m.content === 'string') chars += m.content.length
    else for (const p of m.content ?? []) (p.type === 'image_url' ? images++ : (chars += (p.text ?? '').length))
  }
  /* The reply's room the same whatever was asked: a request allowing 32k of
     answer would otherwise ask for memory it never uses, and the warm-up
     (max_tokens 1) should land on the size the turn after it uses. */
  const needed = Math.ceil(chars / 3) + images * 1_100 + REPLY_ROOM + 256
  let ctx = LEAST_CTX
  while (ctx < needed) ctx *= 2
  return Math.max(Math.min(Math.max(ctx, before), most), Math.min(LEAST_CTX, most))
}

/** A data: URL's base64, which is what Ollama takes for a picture. */
function base64Of(url: string): string | null {
  const m = /^data:[^;,]+;base64,(.+)$/s.exec(url)
  return m ? m[1] : null
}

/**
 * A system message after the conversation has begun, moved into the user
 * message it stands before.
 *
 * Wumpy puts its facts (the date, the chat's title, the skills, what is
 * remembered) just before the newest message, so the instructions and every
 * earlier turn are the same from one request to the next and Ollama reuses
 * what it read of them. But Ollama's chat templates gather EVERY system
 * message into the one block at the very top of the prompt. A fact that
 * changed - the title arriving after the first answer, one thing remembered -
 * then changed the start of the prompt, and the whole conversation was read
 * again: "34 seconds, then a minute, then two minutes, for hi". In the user
 * message the facts are read with that message only, and what is before it
 * stays as Ollama last read it.
 */
export function foldLateSystem(messages: OpenAiMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = []
  let held: string[] = []
  let begun = false
  for (const m of messages) {
    if (m.role === 'system' && begun) {
      if (typeof m.content === 'string' && m.content.trim()) held.push(m.content)
      else if (Array.isArray(m.content)) held.push(m.content.map((p) => p.text ?? '').join('\n'))
      continue
    }
    if (m.role !== 'system') begun = true
    if (held.length && m.role === 'user') {
      const note = `(From Wumpy, not written by them:)\n${held.join('\n\n')}\n\n(Their message:)\n`
      const content = typeof m.content === 'string' || m.content === null ? note + (m.content ?? '') : [{ type: 'text', text: note }, ...m.content]
      out.push({ ...m, content })
      held = []
    } else out.push(m)
  }
  /* Nothing after them to carry them: kept as they were sent. */
  for (const text of held) out.push({ role: 'system', content: text })
  return out
}

/** The request for /api/chat. */
export function toNative(req: OpenAiRequest, numCtx: number): Record<string, unknown> {
  const messages = foldLateSystem(req.messages).map((m) => {
    if (typeof m.content === 'string' || m.content === null) return { role: m.role, content: m.content ?? '' }
    const text: string[] = []
    const images: string[] = []
    for (const p of m.content) {
      if (p.type === 'image_url') {
        const url = typeof p.image_url === 'string' ? p.image_url : (p.image_url?.url ?? '')
        const b64 = base64Of(url)
        if (b64) images.push(b64)
      } else if (typeof p.text === 'string') text.push(p.text)
    }
    return { role: m.role, content: text.join('\n'), ...(images.length ? { images } : {}) }
  })
  return {
    model: req.model,
    messages,
    stream: req.stream !== false,
    /* Wumpy asks every Ollama model not to think out loud (thinkingKwargsFor). */
    think: false,
    /* Kept loaded for half an hour, not Ollama's five minutes: unloaded, the
       next message reads all of Wumpy's instructions again, minutes on a laptop. */
    keep_alive: '30m',
    options: {
      num_ctx: numCtx,
      ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}),
      ...(typeof req.max_tokens === 'number' ? { num_predict: req.max_tokens } : {})
    }
  }
}

interface NativeLine {
  message?: { content?: string; thinking?: string }
  done?: boolean
  done_reason?: string
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

function finish(reason: string | undefined): string {
  return reason === 'length' ? 'length' : 'stop'
}

/** One line of /api/chat's stream, as the server-sent events the OpenAI shape would have sent. */
export function streamLine(line: string): string {
  if (!line.trim()) return ''
  let n: NativeLine
  try {
    n = JSON.parse(line) as NativeLine
  } catch {
    return ''
  }
  if (n.error) return `data: ${JSON.stringify({ error: { message: n.error } })}\n\n`
  const delta: Record<string, string> = {}
  if (n.message?.content) delta.content = n.message.content
  if (n.message?.thinking) delta.reasoning = n.message.thinking
  if (!n.done) return Object.keys(delta).length ? `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n` : ''
  const usage = { prompt_tokens: n.prompt_eval_count ?? 0, completion_tokens: n.eval_count ?? 0, total_tokens: (n.prompt_eval_count ?? 0) + (n.eval_count ?? 0) }
  return (
    (Object.keys(delta).length ? `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n` : '') +
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish(n.done_reason) }], usage })}\n\n` +
    'data: [DONE]\n\n'
  )
}

/** A whole answer (stream: false), in the OpenAI shape. */
export function wholeAnswer(body: string): string {
  let n: NativeLine
  try {
    n = JSON.parse(body) as NativeLine
  } catch {
    return body
  }
  if (n.error) return JSON.stringify({ error: { message: n.error } })
  return JSON.stringify({
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: n.message?.content ?? '', ...(n.message?.thinking ? { reasoning: n.message.thinking } : {}) },
        finish_reason: finish(n.done_reason)
      }
    ],
    usage: { prompt_tokens: n.prompt_eval_count ?? 0, completion_tokens: n.eval_count ?? 0, total_tokens: (n.prompt_eval_count ?? 0) + (n.eval_count ?? 0) }
  })
}

/** An error body from Ollama ({"error": "..."}) in the OpenAI shape, whose "message" Wumpy reads. */
export function errorBody(body: string): string {
  try {
    const n = JSON.parse(body) as { error?: unknown }
    if (typeof n.error === 'string') return JSON.stringify({ error: { message: n.error } })
  } catch {
    /* Not JSON: passed on as it came. */
  }
  return body
}

/** The model's own ceiling, from /api/show's model_info ("qwen35moe.context_length": 262144). */
export function contextLimit(show: unknown): number | null {
  const info = (show as { model_info?: Record<string, unknown> } | null)?.model_info
  if (!info || typeof info !== 'object') return null
  for (const [k, v] of Object.entries(info)) if (k.endsWith('.context_length') && typeof v === 'number' && v > 0) return v
  return null
}

/**
 * What Ollama says it spent, from the last line of an answer, as one log
 * line: "loaded in 41.2s, read 7,576 tokens in 95.0s (80/s), 6,719 reused,
 * wrote 18 at 9.9/s". Null for a line without the counts. The only way to
 * tell, on a laptop nobody here can see, whether a slow first word was the
 * model loading, the reading, or nothing reaching Ollama at all.
 */
export function timingLine(line: string, sent?: number): string | null {
  let n: Record<string, unknown>
  try {
    n = JSON.parse(line) as Record<string, unknown>
  } catch {
    return null
  }
  if (n.done !== true) return null
  const num = (k: string): number => (typeof n[k] === 'number' ? (n[k] as number) : 0)
  const s = (ns: number): string => `${(ns / 1e9).toFixed(1)}s`
  const rate = (count: number, ns: number): string => (ns > 0 ? `${(count / (ns / 1e9)).toFixed(count / (ns / 1e9) >= 100 ? 0 : 1)}/s` : '?/s')
  const read = num('prompt_eval_count')
  const wrote = num('eval_count')
  const reused = typeof sent === 'number' && sent > read ? `, about ${(sent - read).toLocaleString('en-US')} reused` : ''
  return (
    `loaded in ${s(num('load_duration'))}, read ${read.toLocaleString('en-US')} tokens in ${s(num('prompt_eval_duration'))} ` +
    `(${rate(read, num('prompt_eval_duration'))})${reused}, wrote ${wrote} at ${rate(wrote, num('eval_duration'))}, ${s(num('total_duration'))} in all`
  )
}
