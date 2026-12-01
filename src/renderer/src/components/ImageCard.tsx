import { useEffect, useRef, useState } from 'react'
import { SIZES, readPrompt, shapeOf, type ImageResult } from '@shared/image'
import { arrowNavigate } from '../keyboard'
import { claimOnce } from '../once'
import { KIND_FAMILY } from '../kinds'
import { KindMark } from './KindMark'

/**
 * A picture Wumpy makes from words: a ```wumpy-image block from the model,
 * or `/image <words>` typed.
 *
 * It makes itself. They asked for a picture, nothing on the machine changes
 * (it waits in Wumpy's own data), and a "Make" button after "draw me a fox"
 * is one more thing to press for what they already said.
 *
 * What happens to it then is theirs: "i can choose to download or put into
 * gallery or both". Download copies it into Downloads; Add to gallery keeps
 * a copy in the Images tab; Both does both.
 *
 * Except in a chat reopened later: a card that never got its picture then
 * waits for a click, so going back through old chats does not spend a
 * request on each of them.
 */
const FRESH_MS = 10 * 60_000

/** "✓ In gallery" pressed: App switches to the Images tab. */
export const OPEN_IMAGES = 'wumpy:open-images'

/** Short and stable, so the same words in the same message are the same picture. */
function hashOf(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export function ImageCard({
  body,
  complete = true,
  messageId = '',
  madeAt
}: {
  body: string
  complete?: boolean
  messageId?: string
  /** When the message was written; an old one does not make its picture by itself. */
  madeAt?: number
}): React.JSX.Element {
  const prompt = readPrompt(body)
  const key = `${messageId || 'note'}-${hashOf(prompt)}`
  const [state, setState] = useState<'idle' | 'making' | 'done' | 'failed'>('idle')
  const [result, setResult] = useState<ImageResult | null>(null)
  const [said, setSaid] = useState('')
  const started = useRef(false)

  const make = async (again: boolean): Promise<void> => {
    setState('making')
    setSaid('')
    const r = await window.wumpy.image.make(prompt, key, again).catch((err): ImageResult => ({ ok: false, error: String(err) }))
    setResult(r)
    setState(r.ok ? 'done' : 'failed')
  }

  useEffect(() => {
    if (!complete || !prompt || started.current) return
    started.current = true
    void (async () => {
      const before = await window.wumpy.image.shown(key).catch(() => null)
      if (before) {
        setResult(before)
        setState(before.ok ? 'done' : 'failed')
        return
      }
      const fresh = madeAt === undefined || Date.now() - madeAt < FRESH_MS
      if (fresh && claimOnce(`image:${key}`)) void make(false)
    })()
  }, [complete, prompt, key])

  const use = async (how: 'open' | 'folder' | 'copy' | 'download' | 'gallery'): Promise<boolean> => {
    const r = await window.wumpy.image.use(key, how).catch((err) => ({ ok: false, message: String(err), path: undefined }))
    setSaid(r.message)
    if (!r.ok) return false
    if (how === 'download') setResult((prev) => (prev ? { ...prev, downloaded: r.path } : prev))
    if (how === 'gallery') setResult((prev) => (prev ? { ...prev, inGallery: true } : prev))
    return true
  }
  const both = async (): Promise<void> => {
    if ((await use('download')) && (await use('gallery'))) setSaid('Downloaded, and in the gallery.')
  }

  const cardRef = useRef<HTMLDivElement>(null)
  const file = result?.path?.split(/[\\/]/).pop()

  return (
    <div
      ref={cardRef}
      onKeyDown={(e) => {
        if (arrowNavigate(e, cardRef.current)) e.preventDefault()
      }}
      data-family={KIND_FAMILY.image}
      className={`cmd image-card ${state === 'failed' ? 'is-failed' : ''}`}
    >
      <div className="cmd-head">
        <KindMark kind="image" />
        <span className="cmd-shell">Picture</span>
        {state === 'done' && result?.model && (
          <span className="cmd-status">
            {result.model}
            {result.ms ? `, ${(result.ms / 1000).toFixed(0)}s` : ''}
          </span>
        )}
        <span className="spacer" />
        {!complete && <span className="cmd-status">still writing…</span>}
        {state === 'making' && <span className="cmd-status">drawing and checking… a few seconds</span>}
        {complete && state === 'idle' && prompt && (
          <button type="button" className="cmd-run" onClick={() => void make(false)}>
            Make it
          </button>
        )}
      </div>
      <p className="cmd-reason image-prompt">{prompt || 'No description yet.'}</p>
      {state === 'making' && (
        <div className="image-wait" aria-label="Drawing" style={{ aspectRatio: `${SIZES[shapeOf(prompt)].width} / ${SIZES[shapeOf(prompt)].height}` }} />
      )}
      {state === 'done' && result?.src && (
        <>
          <button type="button" className="image-shot" title="Open it" onClick={() => void use('open')}>
            <img src={result.src} alt={prompt} />
          </button>
          {result.review && (
            <p className={`image-review is-${result.review.verdict}`}>
              {result.review.verdict === 'ok'
                ? '✓ Checked: it shows what was asked for'
                : result.review.verdict === 'redrawn'
                  ? `✓ Drawn again and checked. The first was off: ${lower(result.review.note)}`
                  : `Not quite: ${lower(result.review.note)}. Try Another, or change the words.`}
            </p>
          )}
          <div className="image-actions image-keep">
            {result.downloaded ? (
              <button type="button" className="btn is-done" title="Show it in Downloads" onClick={() => void use('folder')}>
                ✓ Downloaded
              </button>
            ) : (
              <button type="button" className="btn btn-accent" title="Save a copy in Downloads" onClick={() => void use('download')}>
                Download
              </button>
            )}
            {result.inGallery ? (
              <button type="button" className="btn is-done" title="Open the Images tab" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_IMAGES))}>
                ✓ In gallery
              </button>
            ) : (
              <button type="button" className="btn btn-accent" title="Keep it in the Images tab" onClick={() => void use('gallery')}>
                Add to gallery
              </button>
            )}
            {!result.downloaded && !result.inGallery && (
              <button type="button" className="btn" title="Download it and keep it in the gallery" onClick={() => void both()}>
                Both
              </button>
            )}
          </div>
          <div className="image-actions">
            <button type="button" className="btn" onClick={() => void use('open')}>
              Open
            </button>
            <button type="button" className="btn" onClick={() => void use('copy')}>
              Copy
            </button>
            <button type="button" className="btn" onClick={() => void make(true)}>
              Another
            </button>
            <span className="image-file" title={result.downloaded ?? file}>
              {said || file}
            </span>
          </div>
        </>
      )}
      {state === 'failed' && (
        <div className="image-actions">
          <span className="search-error">{result?.error ?? 'It did not work.'}</span>
          <span className="spacer" />
          <button type="button" className="cmd-run" onClick={() => void make(true)}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

/** "Has a barn in the background" -> "has a barn in the background", for the middle of a sentence. */
function lower(note: string): string {
  return note ? note.charAt(0).toLowerCase() + note.slice(1) : 'was not what was asked for'
}
