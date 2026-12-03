import { app, utilityProcess, type UtilityProcess } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import workerPath from './detectorworker?modulePath'

/**
 * An AI-text detector, run on this machine, for /humanize.
 *
 * "humanizer still writes AI detected text". A list of banned words and
 * shapes (@shared/aitells) catches what a reader notices; a detector does not
 * read like that. It scores how predictable the words are, and a rewrite
 * free of every tell can still score 100%. So the rewrite is put through one,
 * and the passages it scores highest go back to be written again - checked
 * the way the person will check it, not the way the prompt hoped.
 *
 * The model is Fakespot's RoBERTa detector (Apache 2.0), trained on the
 * output of current models, in a quantized ONNX build: 125 MB, fetched the
 * first time /humanize is used, pinned to one revision and checked against
 * its hash. Within about a quarter of the original's score, and the same at
 * both ends: 100% on the text people ask to humanize, 2-3% on a person's.
 * Not GPTZero or Turnitin, which are private, but it flags what they flag.
 *
 * It runs in a utility process on onnxruntime's WebAssembly build, as the
 * voiceprint does, and that process is ended after IDLE_MS so its few
 * hundred megabytes are only held while it is being used. Nothing leaves the
 * machine. When it cannot run - no network for the download - humanize works
 * as before, with the plain check alone.
 */

const REV = 'https://huggingface.co/amankrai28/fakespot-roberta-ai-detector-onnx/resolve/403ab9033c9502455cfb7f58e50e65620b422cec'
const FILES = {
  model: { url: `${REV}/onnx/model_quantized.onnx`, sha: '49cb7cc6f6f30799e2a8f9f00a72909682a84ddb1fbf98d150454bbdf3a33b0b', name: 'model_quantized.onnx' },
  vocab: { url: `${REV}/vocab.json`, sha: 'ed19656ea1707df69134c4af35c8ceda2cc9860bf2c3495026153a133670ab5e', name: 'vocab.json' },
  merges: { url: `${REV}/merges.txt`, sha: '1ce1664773c50f3e0cc8842619a93edc4624525b728b188a9e0be33b7726adc5', name: 'merges.txt' }
} as const

const RETRY_MS = 10 * 60 * 1000
const LOAD_TIMEOUT_MS = 90_000
const SCORE_TIMEOUT_MS = 60_000
/** Ended this long after it was last used: memory back, and a second humanize soon after is still quick. */
const IDLE_MS = 3 * 60 * 1000

const dir = (): string => join(app.getPath('userData'), 'detector')
const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')

let log: (line: string) => void = () => {}
export function setDetectorLog(l: (line: string) => void): void {
  log = l
}

async function fetchOne(f: (typeof FILES)[keyof typeof FILES]): Promise<string> {
  const file = join(dir(), f.name)
  if (existsSync(file)) {
    if (sha256(readFileSync(file)) === f.sha) return file
    rmSync(file, { force: true })
  }
  const res = await fetch(f.url, { signal: AbortSignal.timeout(10 * 60 * 1000) })
  if (!res.ok) throw new Error(`${f.name} could not be fetched (HTTP ${res.status})`)
  const got = new Uint8Array(await res.arrayBuffer())
  if (sha256(got) !== f.sha) throw new Error(`${f.name} fetched was not the one expected`)
  mkdirSync(dir(), { recursive: true })
  writeFileSync(`${file}.part`, got)
  renameSync(`${file}.part`, file)
  return file
}

type Reply = { id: number; ok: boolean; error?: string; scores?: number[] }
type Worker = { child: UtilityProcess; ask: (m: Record<string, unknown>, ms: number) => Promise<Reply> }

let worker: Promise<Worker | null> | null = null
let failedAt = 0
let idle: NodeJS.Timeout | null = null

function spawn(): Worker & { ready: Promise<void> } {
  const child = utilityProcess.fork(workerPath, [], { serviceName: 'Wumpy detector', stdio: 'pipe' })
  child.stderr?.on('data', (d) => log(`[detector] worker: ${String(d).trim().slice(0, 300)}`))
  let next = 1
  const waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
  child.on('message', (reply: Reply) => {
    const w = waiting.get(reply.id)
    if (!w) return
    waiting.delete(reply.id)
    clearTimeout(w.timer)
    w.resolve(reply)
  })
  child.on('exit', () => {
    for (const w of waiting.values()) {
      clearTimeout(w.timer)
      w.reject(new Error('the detector ended'))
    }
    waiting.clear()
    worker = null
  })
  const ready = new Promise<void>((resolve) => child.once('spawn', () => resolve()))
  const ask = (message: Record<string, unknown>, ms: number): Promise<Reply> =>
    new Promise<Reply>((resolve, reject) => {
      const id = next++
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new Error(`the detector did not answer in ${ms / 1000}s`))
        child.kill()
      }, ms)
      waiting.set(id, { resolve, reject, timer })
      child.postMessage({ ...message, id })
    })
  return { child, ask, ready }
}

function model(): Promise<Worker | null> {
  if (worker) return worker
  if (failedAt && Date.now() - failedAt < RETRY_MS) return Promise.resolve(null)
  let started: Promise<Worker | null> | null = null
  started = (async (): Promise<Worker | null> => {
    try {
      const fresh = !existsSync(join(dir(), FILES.model.name))
      if (fresh) log('[detector] fetching the AI-text detector (125 MB, once)')
      const [m, v, g] = [await fetchOne(FILES.model), await fetchOne(FILES.vocab), await fetchOne(FILES.merges)]
      const w = spawn()
      await w.ready
      const loaded = await w.ask({ kind: 'load', model: m, vocab: v, merges: g }, LOAD_TIMEOUT_MS)
      if (!loaded.ok) {
        w.child.kill()
        throw new Error(loaded.error ?? 'the detector would not load')
      }
      log('[detector] ready')
      return w
    } catch (err) {
      log(`[detector] not available: ${String((err as Error)?.message ?? err).slice(0, 200)}`)
      failedAt = Date.now()
      if (worker === started) worker = null
      return null
    }
  })()
  worker = started
  return started
}

/**
 * The chance each text was written by a model, 0 to 1, or an error saying
 * why there is no answer. Only the first 512 tokens of each are read.
 */
export async function detectAi(texts: string[]): Promise<{ ok: true; scores: number[] } | { ok: false; error: string }> {
  const list = texts.map((t) => String(t ?? '').slice(0, 6000)).slice(0, 24)
  if (!list.length) return { ok: true, scores: [] }
  const w = await model()
  if (!w) return { ok: false, error: 'The AI detector could not be fetched or started.' }
  if (idle) clearTimeout(idle)
  try {
    const r = await w.ask({ kind: 'score', texts: list }, SCORE_TIMEOUT_MS)
    if (!r.ok || !r.scores) return { ok: false, error: r.error ?? 'The detector gave no answer.' }
    return { ok: true, scores: r.scores }
  } catch (err) {
    return { ok: false, error: String((err as Error)?.message ?? err).slice(0, 200) }
  } finally {
    idle = setTimeout(() => {
      idle = null
      void worker?.then((x) => x?.child.kill())
      worker = null
    }, IDLE_MS)
    idle.unref?.()
  }
}

/** Fetched already, so a score costs seconds and not a download. */
export function detectorFetched(): boolean {
  return existsSync(join(dir(), FILES.model.name))
}
