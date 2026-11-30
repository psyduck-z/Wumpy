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
 * as unpairing a device does.
 */
export function ImagesTab({ onChat }: { onChat(): void }): React.JSX.Element {
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [open, setOpen] = useState<{ item: GalleryItem; src: string | null } | null>(null)
  const [said, setSaid] = useState('')
  const [confirming, setConfirming] = useState(false)
  const back = useRef<HTMLButtonElement>(null)

  const refresh = useCallback(() => {
    void window.wumpy.gallery
      .list()
      .then(setItems)
      .catch(() => setItems([]))
  }, [])
  useEffect(refresh, [refresh])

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
          }
        }}
      >
        <div className="tab-actions">
          <button ref={back} type="button" className="btn" onClick={() => setOpen(null)}>
            ← All pictures
          </button>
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
            <button type="button" className="btn btn-accent" onClick={onChat}>
              Make one
            </button>
          </div>
        </section>
      ) : (
        <section className="set-section">
          <h2>
            {items.length} {items.length === 1 ? 'picture' : 'pictures'}
          </h2>
          <ul className="gallery-grid">
            {items.map((it) => (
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
