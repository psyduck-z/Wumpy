import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { nativeImage, type NativeImage } from 'electron'
import { writeAtomic } from './atomic'
import type { PictureFacts } from './lansync'
import { freeName, type GalleryItem } from '@shared/image'

/**
 * The Images tab's gallery: "in gallery i can download too to keep images
 * safe".
 *
 * Its own copy of every picture, in Wumpy's data folder, so a picture kept
 * here outlives the chat it came from, the card's holding copy (which goes
 * after 500 newer ones) and the file they downloaded and later deleted.
 * Each one has a small thumbnail beside it, so the grid is a few kilobytes
 * a picture rather than a megabyte.
 *
 * And on every device paired over Wi-Fi (main/lansync.ts, the `pictures`
 * part): a picture kept on one is on all of them, so one device lost is not
 * the pictures lost. A picture deleted here is remembered as deleted
 * (gallery-gone.json, just its id), so the next sync deletes it on the
 * others rather than bringing it back.
 */

interface Kept {
  id: string
  prompt: string
  model?: string
  addedAt: number
  name: string
}

const ID = /^[0-9a-f-]{36}$/
/** Ids deleted, kept so a sync does not bring them back. Each is 36 bytes. */
const MAX_GONE = 20_000


export class Gallery {
  private readonly dir: string
  private readonly index: string
  private readonly goneFile: string
  private items: Kept[] | null = null
  private gone: string[] | null = null

  /** `changed`: pictures came or went because of another device. */
  constructor(
    userData: string,
    private readonly changed: () => void = () => undefined
  ) {
    this.dir = join(userData, 'gallery')
    this.index = join(this.dir, 'gallery.json')
    /* Beside gallery.json, not in it: an older Wumpy reads that as a list. */
    this.goneFile = join(this.dir, 'gallery-gone.json')
  }

  private goneIds(): string[] {
    if (this.gone) return this.gone
    try {
      const o = JSON.parse(readFileSync(this.goneFile, 'utf8')) as unknown
      this.gone = Array.isArray(o) ? o.filter((x): x is string => typeof x === 'string' && ID.test(x)) : []
    } catch {
      this.gone = []
    }
    return this.gone
  }

  private markGone(ids: string[]): void {
    const gone = this.goneIds()
    const had = new Set(gone)
    let added = false
    for (const id of ids) {
      if (!ID.test(id) || had.has(id)) continue
      gone.push(id)
      had.add(id)
      added = true
    }
    if (!added) return
    if (gone.length > MAX_GONE) gone.splice(0, gone.length - MAX_GONE)
    mkdirSync(this.dir, { recursive: true })
    writeAtomic(this.goneFile, JSON.stringify(gone))
  }

  private load(): Kept[] {
    if (this.items) return this.items
    try {
      const o = JSON.parse(readFileSync(this.index, 'utf8')) as unknown
      this.items = Array.isArray(o) ? (o as Kept[]).filter((k) => k && typeof k.id === 'string' && ID.test(k.id)) : []
    } catch {
      this.items = []
    }
    return this.items
  }

  private save(): void {
    mkdirSync(this.dir, { recursive: true })
    writeAtomic(this.index, JSON.stringify(this.load()))
  }

  private file(id: string): string {
    return join(this.dir, `${id}.jpg`)
  }

  private thumbFile(id: string): string {
    return join(this.dir, `${id}.thumb.jpg`)
  }

  has(id: string | undefined): boolean {
    return !!id && ID.test(id) && this.load().some((k) => k.id === id) && existsSync(this.file(id))
  }

  /** Keep a copy of `path`. Returns its id. */
  add(path: string, prompt: string, model: string | undefined, name: string): string {
    mkdirSync(this.dir, { recursive: true })
    const id = randomUUID()
    copyFileSync(path, this.file(id))
    this.thumb(id, nativeImage.createFromPath(path))
    this.load().push({ id, prompt, model, addedAt: Date.now(), name })
    this.save()
    return id
  }

  private thumb(id: string, img: NativeImage): void {
    if (img.isEmpty()) return
    const { width, height } = img.getSize()
    const side = 360
    const thumb = width >= height ? img.resize({ width: side, quality: 'good' }) : img.resize({ height: side, quality: 'good' })
    writeFileSync(this.thumbFile(id), thumb.toJPEG(82))
  }

  /** Newest first, with thumbnails; one whose file has gone is left out. */
  list(): GalleryItem[] {
    const out: GalleryItem[] = []
    for (const k of [...this.load()].sort((a, b) => b.addedAt - a.addedAt)) {
      if (!existsSync(this.file(k.id))) continue
      const t = existsSync(this.thumbFile(k.id)) ? this.thumbFile(k.id) : this.file(k.id)
      out.push({ ...k, thumb: `data:image/jpeg;base64,${readFileSync(t).toString('base64')}` })
    }
    return out
  }

  /** The kept file and what it is called, for Download, Open and Copy. */
  get(id: string): { path: string; name: string; prompt: string } | null {
    if (!this.has(id)) return null
    const k = this.load().find((x) => x.id === id)!
    return { path: this.file(id), name: k.name, prompt: k.prompt }
  }

  full(id: string): string | null {
    const g = this.get(id)
    return g ? `data:image/jpeg;base64,${readFileSync(g.path).toString('base64')}` : null
  }

  remove(id: string): boolean {
    if (!ID.test(id)) return false
    const items = this.load()
    const at = items.findIndex((k) => k.id === id)
    if (at < 0) return false
    items.splice(at, 1)
    this.save()
    this.markGone([id])
    rmSync(this.file(id), { force: true })
    rmSync(this.thumbFile(id), { force: true })
    return true
  }

  /* ------------------------------------------- for the Wi-Fi sync (lansync) */

  /** Every picture kept, and every one deleted. */
  syncList(): { ids: string[]; gone: string[] } {
    return { ids: this.load().filter((k) => existsSync(this.file(k.id))).map((k) => k.id), gone: [...this.goneIds()] }
  }

  /** One picture's file and what it says about itself, to send. */
  read(id: string): { facts: PictureFacts; bytes: Buffer } | null {
    if (!this.has(id)) return null
    const k = this.load().find((x) => x.id === id)!
    try {
      return { facts: { prompt: k.prompt, model: k.model, addedAt: k.addedAt, name: k.name }, bytes: readFileSync(this.file(id)) }
    } catch {
      return null
    }
  }

  /**
   * A picture from another device, under the id it has there. Only a
   * picture: something that does not open as one is not kept.
   */
  take(id: string, facts: PictureFacts, bytes: Buffer): boolean {
    if (!ID.test(id) || this.has(id) || this.goneIds().includes(id)) return false
    const img = nativeImage.createFromBuffer(bytes)
    if (img.isEmpty()) return false
    mkdirSync(this.dir, { recursive: true })
    /* A PNG stays a PNG under the .jpg name: every viewer reads it by its bytes. */
    writeFileSync(this.file(id), bytes)
    this.thumb(id, img)
    this.load().push({ id, prompt: facts.prompt, model: facts.model, addedAt: facts.addedAt, name: facts.name })
    this.save()
    this.changed()
    return true
  }

  /** Deleted on another device: deleted here too, and remembered. */
  forget(ids: string[]): number {
    const items = this.load()
    const drop = new Set(ids.filter((id) => ID.test(id)))
    const kept = items.filter((k) => !drop.has(k.id))
    const removed = items.length - kept.length
    if (removed) {
      for (const k of items) {
        if (!drop.has(k.id)) continue
        rmSync(this.file(k.id), { force: true })
        rmSync(this.thumbFile(k.id), { force: true })
      }
      this.items = kept
      this.save()
    }
    this.markGone([...drop])
    if (removed) this.changed()
    return removed
  }
}

/** Copy a picture into `folder` under `name`, never over a file already there. */
export function downloadTo(from: string, folder: string, name: string): string {
  mkdirSync(folder, { recursive: true })
  const to = join(folder, freeName(name, (n) => existsSync(join(folder, n))))
  copyFileSync(from, to)
  return to
}
