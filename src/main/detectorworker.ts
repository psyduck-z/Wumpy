import { readFileSync } from 'node:fs'
import { makeBpe, type Bpe } from '@shared/bpe'

/**
 * Runs the AI-text detector, in a process of its own (see main/detector.ts):
 * a RoBERTa pass over 512 tokens is a quarter of a second of solid work, and
 * nothing in the main process should wait on it.
 */

type Request = { id: number; kind: 'load'; model: string; vocab: string; merges: string } | { id: number; kind: 'score'; texts: string[] }

type Session = {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>
  outputNames: readonly string[]
}

let model: { session: Session; bpe: Bpe; tensor: (data: BigInt64Array, dims: number[]) => unknown } | null = null

async function load(req: Extract<Request, { kind: 'load' }>): Promise<void> {
  const ort = await import('onnxruntime-web')
  ort.env.wasm.numThreads = 1
  const session = (await ort.InferenceSession.create(readFileSync(req.model))) as unknown as Session
  const bpe = makeBpe(readFileSync(req.vocab, 'utf8'), readFileSync(req.merges, 'utf8'))
  model = { session, bpe, tensor: (data, dims) => new ort.Tensor('int64', data, dims) }
}

/** The chance each text was written by a model, 0 to 1. */
async function score(texts: string[]): Promise<number[]> {
  if (!model) throw new Error('the detector is not loaded')
  const out: number[] = []
  for (const text of texts) {
    const ids = model.bpe.encode(text, 512)
    const input = BigInt64Array.from(ids, (n) => BigInt(n))
    const mask = new BigInt64Array(ids.length).fill(1n)
    const got = await model.session.run({ input_ids: model.tensor(input, [1, ids.length]), attention_mask: model.tensor(mask, [1, ids.length]) })
    const [human, ai] = Array.from(got[model.session.outputNames[0]].data)
    const top = Math.max(human, ai)
    out.push(Math.exp(ai - top) / (Math.exp(human - top) + Math.exp(ai - top)))
  }
  return out
}

process.parentPort.on('message', (e) => {
  const req = e.data as Request
  void (async () => {
    try {
      if (req.kind === 'load') {
        await load(req)
        process.parentPort.postMessage({ id: req.id, ok: true })
      } else {
        process.parentPort.postMessage({ id: req.id, ok: true, scores: await score(req.texts) })
      }
    } catch (err) {
      process.parentPort.postMessage({ id: req.id, ok: false, error: String((err as Error)?.message ?? err).slice(0, 300) })
    }
  })()
})
