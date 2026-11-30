import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { nativeImage } from 'electron'
import { writeAtomic } from './atomic'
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
 */

interface Kept {
  id: string
  prompt: string
  model?: string
  addedAt: number
  name: string
}

const ID = /^[0-9a-f-]{36}$/

export class Gallery {
  private readonly dir: string
  private readonly index: string
  private items: Kept[] | null = null

  constructor(userData: string) {
    this.dir = join(userData, 'gallery')
    this.index = join(this.dir, 'gallery.json')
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
    const img = nativeImage.createFromPath(path)
    if (!img.isEmpty()) {
      const { width, height } = img.getSize()
      const side = 360
      const thumb = width >= height ? img.resize({ width: side, quality: 'good' }) : img.resize({ height: side, quality: 'good' })
      writeFileSync(this.thumbFile(id), thumb.toJPEG(82))
    }
    this.load().push({ id, prompt, model, addedAt: Date.now(), name })
    this.save()
    return id
  }

  /** Newest first, with thumbnails; one whose file has gone is left out. */
  list(): GalleryItem[] {
    const out: GalleryItem[] = []
    for (const k of [...this.load()].reverse()) {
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
    rmSync(this.file(id), { force: true })
    rmSync(this.thumbFile(id), { force: true })
    return true
  }
}

/** Copy a picture into `folder` under `name`, never over a file already there. */
export function downloadTo(from: string, folder: string, name: string): string {
  mkdirSync(folder, { recursive: true })
  const to = join(folder, freeName(name, (n) => existsSync(join(folder, n))))
  copyFileSync(from, to)
  return to
}
