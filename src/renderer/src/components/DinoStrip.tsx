import { useEffect, useRef } from 'react'

/**
 * The T-rex game, in a strip above the status bar. "Above that bar, I want
 * you to add the Dino game ... remove all sounds, and compact it a little
 * bit so that it fits, yet you can still kind of see clearly, and it
 * actually works - maybe you have to put your cursor over it."
 *
 * The game is public/dino.html (silent, drawn at 0.45 of its size, no
 * network: its own CSP), in a frame of its own. Space is how you type a
 * space in the chat, so the frame gets the keyboard only while the pointer
 * is over it: in, and Space or a click jumps; out, and the game pauses
 * (told so: losing focus alone does not always reach it in the panel) and
 * the typing goes back where it was. Back over it, it carries on.
 *
 * The best score lives in the settings (dinoHigh), so it outlasts a restart
 * and the sync carries it: the highest on any device wins. The game says
 * when it beats it; it is told the best whenever that changes.
 */
export function DinoStrip({ high, onHigh }: { high: number; onHigh: (score: number) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const before = useRef<HTMLElement | null>(null)
  const best = useRef(high)
  best.current = Math.max(best.current, high)
  const tell = (): void => frame.current?.contentWindow?.postMessage({ dinoHigh: best.current }, '*')

  useEffect(tell, [high])
  useEffect(() => {
    const heard = (e: MessageEvent): void => {
      if (e.source !== frame.current?.contentWindow) return
      const score = (e.data as { dinoHigh?: unknown } | null)?.dinoHigh
      if (typeof score !== 'number' || !Number.isInteger(score) || score <= best.current || score > 99_999) return
      best.current = score
      onHigh(score)
    }
    window.addEventListener('message', heard)
    return () => window.removeEventListener('message', heard)
  }, [onHigh])

  return (
    <div className="dino-strip">
      <iframe
        ref={frame}
        src="./dino.html"
        title="Dino game: hover, then Space or click to jump"
        tabIndex={-1}
        onLoad={tell}
        onMouseEnter={() => {
          const active = document.activeElement
          before.current = active instanceof HTMLElement && active !== frame.current ? active : null
          frame.current?.contentWindow?.focus()
          frame.current?.contentWindow?.postMessage('dino:resume', '*')
        }}
        onMouseLeave={() => {
          frame.current?.contentWindow?.postMessage('dino:pause', '*')
          frame.current?.blur()
          if (before.current?.isConnected) before.current.focus()
          else window.focus()
          before.current = null
        }}
      />
    </div>
  )
}
