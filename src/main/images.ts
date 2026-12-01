import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { writeAtomic } from './atomic'
import { IMAGE_MODELS, imageFileName, readImageReply, readPrompt, shapeOf, type ImageResult, type PictureReview } from '@shared/image'

/**
 * Making a picture and holding it (@shared/image for the why).
 *
 * "when ai creates an image, i can choose to download or put into gallery
 * or both." So a new picture is not dropped in their Pictures folder any
 * more: it waits in a holding folder in Wumpy's own data, under a name made
 * from its prompt, until the card's Download (main/index.ts) or Add to
 * gallery (main/gallery.ts) copies it somewhere theirs.
 *
 * It is remembered by the card that asked for it, so reopening a chat shows
 * the picture it made then, and what was done with it, instead of spending
 * another request on a new one.
 */

type KeyFor = (model: string) => Promise<{ key: string; done(status: number): void } | null>

const KEY = /^[\w:.-]{1,200}$/
/** Enough remembered pictures for any chat anyone reopens. */
const KEEP = 500

/** One card's picture. An index from before this was only the path. */
export interface Held {
  path: string
  prompt?: string
  model?: string
  /** Where Download put its copy. */
  downloaded?: string
  /** Its id in the gallery. */
  gallery?: string
  /** What looking at it found (@shared/image PictureReview). */
  review?: PictureReview
}

/** Looks at a picture beside its prompt; null when nothing could look. */
export type PictureChecker = (path: string, prompt: string) => Promise<{ ok: true } | { ok: false; wrong: string; prompt: string } | null>

export class ImageMaker {
  private readonly index: string
  private made: Record<string, Held> | null = null
  private readonly running = new Map<string, Promise<ImageResult>>()

  constructor(
    private readonly keyFor: KeyFor,
    private readonly dir: () => string,
    userData: string,
    private readonly log: (line: string) => void = () => {}
  ) {
    this.index = join(userData, 'images.json')
  }

  private load(): Record<string, Held> {
    if (this.made) return this.made
    const made: Record<string, Held> = {}
    try {
      const o = JSON.parse(readFileSync(this.index, 'utf8')) as Record<string, unknown>
      for (const [k, v] of Object.entries(o && typeof o === 'object' ? o : {})) {
        if (typeof v === 'string') made[k] = { path: v }
        else if (v && typeof v === 'object' && typeof (v as Held).path === 'string') made[k] = v as Held
      }
    } catch {
      /* none yet */
    }
    this.made = made
    return made
  }

  /** Only a file in the holding folder is Wumpy's to delete; one in Pictures/Wumpy from before is theirs. */
  private held(path: string): boolean {
    return resolve(path).startsWith(resolve(this.dir()) + sep)
  }

  private drop(entry: Held | undefined): void {
    if (entry && this.held(entry.path)) rmSync(entry.path, { force: true })
  }

  private save(): void {
    writeAtomic(this.index, JSON.stringify(this.load()))
  }

  private remember(key: string, entry: Held): void {
    const made = this.load()
    if (made[key]?.path !== entry.path) this.drop(made[key])
    delete made[key]
    made[key] = entry
    const keys = Object.keys(made)
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) {
      /* Downloaded or in the gallery, it has its own copy; either way the held one goes. */
      this.drop(made[old])
      delete made[old]
    }
    this.save()
  }

  /** What this card's picture is, for main/index.ts to download or keep. */
  entry(key: string): Held | null {
    return KEY.test(key) ? (this.load()[key] ?? null) : null
  }

  /** Download or Add to gallery done: remembered, so the card says so when the chat is reopened. */
  mark(key: string, patch: Pick<Held, 'downloaded' | 'gallery'>): void {
    const e = this.entry(key)
    if (!e) return
    Object.assign(e, patch)
    this.save()
  }

  /** The picture this card already made, if it is still there. */
  shown(key: string): ImageResult | null {
    const e = this.entry(key)
    if (!e) return null
    const { path } = e
    if (!existsSync(path)) return { ok: false, path, error: 'This picture was moved or deleted.' }
    return {
      ok: true,
      path,
      src: `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`,
      model: e.model,
      downloaded: e.downloaded && existsSync(e.downloaded) ? e.downloaded : undefined,
      review: e.review
    }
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
    const job = this.draw(prompt, key)
      .then((first) => this.reflect(first, prompt, key))
      .finally(() => this.running.delete(key))
    this.running.set(key, job)
    return job
  }

  /** Self-reflection's checker, set by main/index.ts; none means pictures are not checked. */
  checker: PictureChecker | null = null

  /**
   * Looks at what was drawn, and draws it once more if it is not what was
   * asked for (see PictureReview). One redraw, not a loop: each is five
   * seconds and a request, and a second miss is said rather than chased.
   */
  private async reflect(first: ImageResult, prompt: string, key: string): Promise<ImageResult> {
    if (!first.ok || !first.path || !this.checker) return first
    const said = (review: PictureReview, r: ImageResult): ImageResult => {
      const e = this.entry(key)
      if (e) {
        e.review = review
        this.save()
      }
      return { ...r, review }
    }
    const look = await this.checker(first.path, prompt).catch(() => null)
    if (!look) return first
    if (look.ok) return said({ verdict: 'ok', note: '' }, first)
    this.log(`image check: ${look.wrong}; drawing it again`)
    const second = await this.draw(readPrompt(look.prompt) || prompt, key)
    if (!second.ok || !second.path) return said({ verdict: 'off', note: look.wrong }, first)
    const again = await this.checker(second.path, prompt).catch(() => null)
    const ms = (first.ms ?? 0) + (second.ms ?? 0)
    if (again && !again.ok) return said({ verdict: 'off', note: again.wrong }, { ...second, ms })
    return said({ verdict: 'redrawn', note: look.wrong }, { ...second, ms })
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
      this.remember(key, { path, prompt, model: model.label })
      this.log(`image ${model.id}: made in ${ms}ms -> ${path}`)
      return { ok: true, path, src: `data:image/jpeg;base64,${got.base64}`, model: model.label, ms }
    }
    return { ok: false, error: last }
  }
}
