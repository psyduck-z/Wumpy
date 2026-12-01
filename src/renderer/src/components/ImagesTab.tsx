import { useCallback, useEffect, useRef, useState } from 'react'
import type { GalleryItem } from '@shared/image'

/**
 * The Images tab: every picture they pressed "Add to gallery" on.
 *
 * "in gallery i can download too to keep images safe". The gallery has its
 * own copy of each (main/gallery.ts), so a picture here stays when the chat
 * it came from is deleted; Download puts another copy in Downloads.
 *
 * A grid of thumbnails; one clicked opens it large with what it was drawn
 * from, and Download, Copy, Open and Delete. Delete asks first, in place,
 * as unpairing a device does. ← and → step through them; Draw again puts
 * its words back in Chat as `/image ...`, to make another or change them
 * ("...on a plain white background, but blue"). With more than a few, a
 * search box finds one by what it was drawn from.
 *
 * Pictures that come from a paired device (Settings → Share my gallery)
 * appear by themselves.
 */
export function ImagesTab({ onDraw }: { onDraw(prompt?: string): void }): React.JSX.Element {
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [open, setOpen] = useState<{ item: GalleryItem; src: string | null } | null>(null)
  const [said, setSaid] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [find, setFind] = useState('')
  const back = useRef<HTMLButtonElement>(null)

  const refresh = useCallback(() => {
    void window.wumpy.gallery
      .list()
      .then((list) => {
        setItems(list)
        /* Deleted on another device while it was open here. */
        setOpen((o) => (o && !list.some((it) => it.id === o.item.id) ? null : o))
      })
      .catch(() => setItems([]))
  }, [])
  useEffect(refresh, [refresh])
  useEffect(() => window.wumpy.gallery.onChanged(refresh), [refresh])

  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (items ?? []).filter((it) => words.every((w) => it.prompt.toLowerCase().includes(w)))

  const view = (item: GalleryItem): void => {
    setOpen({ item, src: null })
    setSaid('')
    setConfirming(false)
    void window.wumpy.gallery.full(item.id).then((src) => setOpen((o) => (o?.item.id === item.id ? { item, src } : o)))
  }
  useEffect(() => {
    if (open) back.current?.focus()
  }, [open?.item.id])

  const use = async (how: 'download' | 'open' | 'copy' | 'remove'): Promise<void> => {
    if (!open) return
    const r = await window.wumpy.gallery.use(open.item.id, how).catch((err) => ({ ok: false, message: String(err) }))
    setSaid(r.message)
    if (how === 'remove' && r.ok) {
      setOpen(null)
      refresh()
    }
  }

  if (open) {
    const { item, src } = open
    const at = shown.findIndex((it) => it.id === item.id)
    const step = (by: number): void => {
      const next = shown[at + by]
      if (at >= 0 && next) view(next)
    }
    return (
      <div
        className="tab-page gallery-view"
        role="tabpanel"
        onKeyDown={(e) => {
          /* Esc goes back to the grid, not all the way to Chat. */
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setOpen(null)
          } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault()
            step(e.key === 'ArrowLeft' ? -1 : 1)
          }
        }}
      >
        <div className="tab-actions">
          <button ref={back} type="button" className="btn" onClick={() => setOpen(null)}>
            ← All pictures
          </button>
          <span className="spacer" />
          {at >= 0 && shown.length > 1 && (
            <>
              <button type="button" className="btn btn-quiet" aria-label="The one before" title="The one before (←)" disabled={at === 0} onClick={() => step(-1)}>
                ‹
              </button>
              <span className="set-sub gallery-count">
                {at + 1} of {shown.length}
              </span>
              <button type="button" className="btn btn-quiet" aria-label="The next one" title="The next one (→)" disabled={at === shown.length - 1} onClick={() => step(1)}>
                ›
              </button>
            </>
          )}
        </div>
        <button type="button" className="gallery-big" title="Open it" onClick={() => void use('open')}>
          {src ? <img src={src} alt={item.prompt} /> : <img src={item.thumb} alt={item.prompt} />}
        </button>
        <p className="gallery-prompt">{item.prompt || 'No description.'}</p>
        <p className="set-sub">
          {[item.model, new Date(item.addedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}
        </p>
        <div className="tab-actions">
          <button type="button" className="btn btn-accent" onClick={() => void use('download')}>
            Download
          </button>
          <button type="button" className="btn" onClick={() => void use('copy')}>
            Copy
          </button>
          <button type="button" className="btn" onClick={() => void use('open')}>
            Open
          </button>
          <button type="button" className="btn" title="Puts its words in Chat as /image, to make another or change them" onClick={() => onDraw(item.prompt)}>
            Draw again
          </button>
          <span className="spacer" />
          {confirming ? (
            <span className="confirm">
              <span className="confirm-ask">Delete it from the gallery?</span>
              <button type="button" className="btn btn-danger" onClick={() => void use('remove')}>
                Delete
              </button>
              <button type="button" className="btn" autoFocus onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </span>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirming(true)}>
              Delete
            </button>
          )}
        </div>
        {said && <p className="set-sub gallery-said">{said}</p>}
      </div>
    )
  }

  return (
    <div className="tab-page" role="tabpanel">
      {items === null ? null : items.length === 0 ? (
        <section className="set-section gallery-empty">
          <h2>Images</h2>
          <p className="set-sub">
            No pictures kept yet. Ask for one in Chat (“draw me a fox in the snow”, or <code>/image</code>), then press{' '}
            <b>Add to gallery</b> under it.
          </p>
          <div className="tab-actions">
            <button type="button" className="btn btn-accent" onClick={() => onDraw()}>
              Make one
            </button>
          </div>
        </section>
      ) : (
        <section className="set-section">
          <div className="gallery-head">
            <h2>
              {words.length ? `${shown.length} of ${items.length}` : items.length} {items.length === 1 ? 'picture' : 'pictures'}
            </h2>
            {items.length > 6 && (
              <input
                type="search"
                className="field gallery-find"
                placeholder="Find one…"
                aria-label="Find a picture by what it was drawn from"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && find) {
                    e.preventDefault()
                    e.stopPropagation()
                    setFind('')
                  }
                }}
              />
            )}
          </div>
          {words.length > 0 && shown.length === 0 && <p className="set-sub">None drawn from “{find.trim()}”.</p>}
          <ul className="gallery-grid">
            {shown.map((it) => (
              <li key={it.id}>
                <button type="button" className="gallery-thumb" title={it.prompt} onClick={() => view(it)}>
                  <img src={it.thumb} alt={it.prompt} loading="lazy" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
