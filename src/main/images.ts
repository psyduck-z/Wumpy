import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from './atomic'
import { IMAGE_MODELS, imageFileName, readImageReply, readPrompt, shapeOf, type ImageResult } from '@shared/image'

/**
 * Making a picture and keeping it (@shared/image for the why).
 *
 * Each picture is saved in Pictures/Wumpy under a name made from its prompt,
 * and remembered by the card that asked for it, so reopening a chat shows the
 * picture it made then instead of spending another request on a new one.
 */

type KeyFor = (model: string) => Promise<{ key: string; done(status: number): void } | null>

const KEY = /^[\w:.-]{1,200}$/
/** Enough remembered pictures for any chat anyone reopens; the files themselves stay. */
const KEEP = 500

export class ImageMaker {
  private readonly index: string
  private made: Record<string, string> | null = null
  private readonly running = new Map<string, Promise<ImageResult>>()

  constructor(
    private readonly keyFor: KeyFor,
    private readonly dir: () => string,
    userData: string,
    private readonly log: (line: string) => void = () => {}
  ) {
    this.index = join(userData, 'images.json')
  }

  private load(): Record<string, string> {
    if (this.made) return this.made
    try {
      const o = JSON.parse(readFileSync(this.index, 'utf8')) as unknown
      this.made = o && typeof o === 'object' ? (o as Record<string, string>) : {}
    } catch {
      this.made = {}
    }
    return this.made
  }

  private remember(key: string, path: string): void {
    const made = this.load()
    delete made[key]
    made[key] = path
    const keys = Object.keys(made)
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) delete made[old]
    writeAtomic(this.index, JSON.stringify(made))
  }

  /** The picture this card already made, if it is still there. */
  shown(key: string): ImageResult | null {
    if (!KEY.test(key)) return null
    const path = this.load()[key]
    if (!path) return null
    if (!existsSync(path)) return { ok: false, path, error: 'This picture was moved or deleted.' }
    return { ok: true, path, src: `data:image/jpeg;base64,${readFileSync(path).toString('base64')}` }
  }

  /**
   * Make one. `key` is the card's, so the same card asking twice - a
   * remount, a reopened chat - gets the same picture; `again` makes a new one.
   */
  make(rawPrompt: string, key: string, again = false): Promise<ImageResult> {
    const prompt = readPrompt(String(rawPrompt ?? ''))
    if (!prompt) return Promise.resolve({ ok: false, error: 'Say what the picture should show.' })
    if (!KEY.test(key)) return Promise.resolve({ ok: false, error: 'That request was not from a card.' })
    if (!again) {
      const before = this.shown(key)
      if (before?.ok) return Promise.resolve(before)
    }
    const running = this.running.get(key)
    if (running) return running
    const job = this.draw(prompt, key).finally(() => this.running.delete(key))
    this.running.set(key, job)
    return job
  }

  private async draw(prompt: string, key: string): Promise<ImageResult> {
    let last = 'No NVIDIA key is set: `/key nvidia <key>` adds one.'
    for (const model of IMAGE_MODELS) {
      const k = await this.keyFor(`image:${model.id}`)
      if (!k) continue
      const start = Date.now()
      let status = 0
      let body: unknown = null
      try {
        const res = await fetch(model.url, {
          method: 'POST',
          headers: { authorization: `Bearer ${k.key}`, accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(model.body(prompt, shapeOf(prompt))),
          signal: AbortSignal.timeout(180_000)
        })
        status = res.status
        const text = await res.text()
        try {
          body = JSON.parse(text)
        } catch {
          body = { detail: text.slice(0, 200) }
        }
      } catch (err) {
        body = { detail: /timeout|abort/i.test(String(err)) ? 'it took over three minutes' : 'the network did not answer' }
      }
      k.done(status)
      const ms = Date.now() - start
      const got = readImageReply(status, body)
      if ('error' in got) {
        this.log(`image ${model.id}: ${status} in ${ms}ms: ${got.error}`)
        last = got.error
        /* A refused prompt is refused by the next model too; anything else
           (down, busy, a key it will not take) is worth the next one. */
        if (/safety filter|refused the request/.test(got.error)) break
        continue
      }
      const dir = this.dir()
      mkdirSync(dir, { recursive: true })
      const path = join(dir, imageFileName(prompt, new Date()))
      writeFileSync(path, Buffer.from(got.base64, 'base64'))
      this.remember(key, path)
      this.log(`image ${model.id}: made in ${ms}ms -> ${path}`)
      return { ok: true, path, src: `data:image/jpeg;base64,${got.base64}`, model: model.label, ms }
    }
    return { ok: false, error: last }
  }
}
