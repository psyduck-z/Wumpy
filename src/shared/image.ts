/**
 * Making a picture: "i want to add wumpy image generation".
 *
 * Through NVIDIA, because that is the key Wumpy already has: the same
 * rotation and the same per-minute pacing as chat and speech, so a picture
 * spends the one allowance there is rather than needing a second account.
 *
 * Pure, for scripts/check-image.mjs. The transport is src/main/images.ts.
 */

/** The shape of the picture: worked out from the words, so it costs the prompt nothing. */
export type Shape = 'square' | 'wide' | 'tall'

export const SIZES: Record<Shape, { width: number; height: number }> = {
  square: { width: 1024, height: 1024 },
  /* 16:9-ish and inside FLUX 3's 1,062,400-pixel limit, in sixteens. */
  wide: { width: 1344, height: 768 },
  tall: { width: 768, height: 1344 }
}

/**
 * Wide for a wallpaper, a banner or a header; tall for a phone wallpaper, a
 * poster or a story. "make me a wallpaper" came out square and was cropped
 * to fill the screen before this.
 */
export function shapeOf(prompt: string): Shape {
  const p = prompt.toLowerCase()
  if (/\b(phone|mobile|iphone|android|lock ?screen) (wall ?paper|background)|\b(portrait orientation|vertical|tall|poster|story|stories|book cover|full[- ]length)\b/.test(p)) return 'tall'
  if (/\b(wall ?paper|desktop background|background for my (desktop|laptop|screen)|banner|header|cover photo|panorama|panoramic|landscape orientation|widescreen|wide shot|cinematic|16:9|thumbnail)\b/.test(p)) return 'wide'
  return 'square'
}

export interface ImageModel {
  id: string
  label: string
  url: string
  /**
   * The request body for a prompt. The endpoints refuse any field they do
   * not list - and not only the ones their own documentation leaves out:
   * a seed was refused, and so was FLUX.2's `mode`, which the documentation
   * lists (422 "Extra inputs are not permitted", measured). "Another" gets
   * a different picture only because these models do not repeat themselves.
   */
  body(prompt: string, shape: Shape): Record<string, unknown>
}

const GENAI = 'https://ai.api.nvidia.com/v1/genai/'

/**
 * Best first. Only what answered a real request is in here: see
 * `wumpy --image-check`, which tries each and says how long it took.
 *
 * Measured on 2026-11-30 through the free key: FLUX 3 klein at 28 steps
 * 3-13 s and the one that followed the words best (asked for a warm lamp and
 * a terminal, drew both); FLUX.2 klein 3-7 s and close behind. FLUX.1 dev
 * and schnell never answered inside three minutes, and Stable Diffusion and
 * Qwen-Image are not on the key at all.
 *
 * Editing ("how do we add kontext"), measured 2026-12-01: not possible on
 * the free key. FLUX.1 Kontext's sample did not answer in four minutes, and
 * a picture of ours - inline, as a list, raw base64 - is refused by Kontext,
 * FLUX 3 klein and FLUX.2 klein alike: 422 "Expected: example_id, got:
 * base64". The hosted preview edits only NVIDIA's three sample pictures,
 * and the NVCF asset upload that would take a real one answers 410.
 */
export const IMAGE_MODELS: readonly ImageModel[] = [
  {
    id: 'flux-3-image-klein',
    label: 'FLUX 3 klein',
    url: `${GENAI}black-forest-labs/flux-3-image-klein`,
    body: (prompt, shape) => ({ prompt, steps: 28, ...SIZES[shape] })
  },
  {
    id: 'flux.2-klein-4b',
    label: 'FLUX.2 klein',
    url: `${GENAI}black-forest-labs/flux.2-klein-4b`,
    body: (prompt, shape) => ({ prompt, steps: 4, ...SIZES[shape] })
  }
]

/** What a prompt may be: the endpoints take 10,000 characters, nobody needs a tenth of that. */
export const PROMPT_MAX = 2000

/**
 * The prompt out of a ```wumpy-image block or a /image line: `# why` lines
 * are the app's convention for a reason and are not part of the picture.
 */
export function readPrompt(raw: string): string {
  return raw
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PROMPT_MAX)
}

export interface Made {
  /** The JPEG, base64. */
  base64: string
}

/**
 * What came back, or why nothing did.
 *
 * The endpoint answers 200 with finishReason CONTENT_FILTERED and a black
 * square when it refuses a prompt, so the reason is read before the
 * picture is believed.
 */
export function readImageReply(status: number, body: unknown): Made | { error: string } {
  if (status === 401 || status === 403) return { error: 'NVIDIA would not take the key for pictures.' }
  if (status === 429) return { error: 'Too many requests a minute. Try again shortly.' }
  if (status === 422) {
    const detail = (body as { detail?: Array<{ msg?: string }> } | null)?.detail
    return { error: `NVIDIA refused the request: ${detail?.[0]?.msg ?? 'it did not say why'}.` }
  }
  if (status !== 200) {
    const said = (body as { detail?: unknown; title?: unknown } | null)
    const why = typeof said?.detail === 'string' ? said.detail : typeof said?.title === 'string' ? said.title : ''
    return { error: `NVIDIA answered ${status}${why ? `: ${why.slice(0, 160)}` : ''}.` }
  }
  const art = (body as { artifacts?: Array<{ base64?: unknown; finishReason?: unknown }> } | null)?.artifacts?.[0]
  if (!art) return { error: 'NVIDIA answered without a picture.' }
  if (art.finishReason === 'CONTENT_FILTERED') return { error: 'NVIDIA would not draw that: its safety filter stopped it.' }
  if (art.finishReason && art.finishReason !== 'SUCCESS') return { error: 'NVIDIA could not make the picture.' }
  if (typeof art.base64 !== 'string' || art.base64.length < 100) return { error: 'NVIDIA answered without a picture.' }
  return { base64: art.base64 }
}

/** "A red fox in snow, watercolour" -> "a-red-fox-in-snow-watercolour", for the file. */
export function imageFileName(prompt: string, at: Date): string {
  const words = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 8)
    .join('-')
    .slice(0, 60)
    .replace(/-+$/, '')
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  return `${words || 'picture'} ${stamp}.jpg`
}

/** What a card or a /image shows once it is made. */
export interface ImageResult {
  ok: boolean
  path?: string
  /** data:image/jpeg;base64,... for the panel, which cannot read the disk. */
  src?: string
  model?: string
  ms?: number
  error?: string
  /** Where Download put a copy, once it has. */
  downloaded?: string
  /** Kept in the Images tab's gallery. */
  inGallery?: boolean
  /** What looking at it afterwards found: see PictureReview. */
  review?: PictureReview
}

/**
 * Self-reflection for pictures ("also add self reflect for image creation"):
 * once one is drawn, a model that can see looks at it beside what it was
 * asked for. Right, and the card says it was checked. Wrong - a barn nobody
 * asked for, three pigs for one - and it is drawn once more from a prompt
 * the checker wrote to get it right, and that one is looked at too.
 *
 *   ok       the first picture was right
 *   redrawn  the first was not (`note` says why); this is the second, and it was right
 *   off      still not right after the redraw, or no redraw could be made (`note`)
 */
export interface PictureReview {
  verdict: 'ok' | 'redrawn' | 'off'
  note: string
}

/** What the checker is asked, about a picture drawn from `prompt`. */
export function pictureCheckPrompt(prompt: string): string {
  return [
    'You check a picture an image model drew against what it was asked for.',
    `Asked for: "${prompt.replace(/\s+/g, ' ').slice(0, 600)}"`,
    '',
    'Is everything asked for there - the right things, how many, colours, style, background -',
    'and NOTHING added that was not asked for: extra objects, scenery, sky, ground, text, a frame?',
    'Small differences in pose or shade are fine. Judge what is visible, not what might be meant.',
    '',
    'Answer on the first line with exactly OK, or WRONG: <what is wrong, under 15 words>.',
    'If WRONG, a second line: PROMPT: <one line for the image model that gets it right - only what',
    'was asked for, said plainly; "plain white background" when no background was asked for>.'
  ].join(String.fromCharCode(10))
}

/** The checker's answer; null when it did not say either. */
export function readPictureCheck(text: string): { ok: true } | { ok: false; wrong: string; prompt: string } | null {
  const lines = String(text ?? '')
    .replace(/[*_`]/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const first = lines[0] ?? ''
  if (/^ok\b[.!]?$/i.test(first) || /^ok\b[\s.,:-]/i.test(first)) return { ok: true }
  const wrong = /^wrong\s*[:\-–]\s*(.+)$/i.exec(first)
  if (!wrong) return null
  const line = lines.find((l) => /^prompt\s*:/i.test(l))
  const prompt = line ? line.replace(/^prompt\s*:\s*/i, '').replace(/^["“]|["”]$/g, '').trim().slice(0, 500) : ''
  return { ok: false, wrong: wrong[1].replace(/[.\s]+$/, '').slice(0, 160), prompt }
}

/**
 * A picture kept in the gallery (main/gallery.ts). The gallery holds its own
 * copy, so a picture kept there stays when the chat, the card's holding copy
 * or the downloaded file goes.
 */
export interface GalleryItem {
  id: string
  prompt: string
  model?: string
  addedAt: number
  /** The file name it downloads as. */
  name: string
  /** A small data:image/jpeg for the grid; the full one is asked for when opened. */
  thumb: string
}

/** "fox.jpg" taken -> "fox (2).jpg": a download never writes over a file already there. */
export function freeName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; i < 1000; i++) {
    const next = `${stem} (${i})${ext}`
    if (!taken(next)) return next
  }
  return `${stem} ${Date.now()}${ext}`
}
