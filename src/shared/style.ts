/**
 * Their own style, from Settings: "allow me to add image preference and
 * style of talking, so I can control the style, the way it talks to me, and
 * also the way it creates images."
 *
 * Both are their words, kept as they wrote them, and both cost nothing when
 * empty. Pure, for scripts/check-style.mjs.
 */

/** Long enough for a sentence or two; a style is not an essay. */
export const STYLE_MAX = 300

export function cleanStyle(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, STYLE_MAX) : ''
}

/** Ready-made picture styles, for one click in Settings. */
export const IMAGE_STYLES: ReadonlyArray<{ name: string; style: string }> = [
  { name: 'Simple', style: 'simple, minimal, flat colours, clean shapes, plain white background' },
  { name: 'Photo', style: 'realistic photo, natural light' },
  { name: 'Line drawing', style: 'simple black line drawing on white, no shading' },
  { name: 'Watercolour', style: 'soft watercolour painting' },
  { name: 'Pixel art', style: '16-bit pixel art, limited palette' }
]

/** Lines for the facts block. Nothing when neither is set. */
export function styleFacts(talk: unknown, image: unknown): string[] {
  const t = cleanStyle(talk)
  const i = cleanStyle(image)
  return [
    ...(t ? [`- How they want you to talk, set in Settings in their words (this wins over the tone above): "${t}"`] : []),
    ...(i
      ? [`- Their picture style, set in Settings: "${i}". Put it in every wumpy-image line, unless they ask for another style for this picture.`]
      : [])
  ]
}

/**
 * `/image <words>` goes to the model as typed, with no model in between to
 * add their style - so it is added here, unless the words already say it.
 */
export function withImageStyle(prompt: string, style: unknown): string {
  const s = cleanStyle(style)
  if (!s || !prompt || prompt.toLowerCase().includes(s.toLowerCase())) return prompt
  return `${prompt}, ${s}`
}
