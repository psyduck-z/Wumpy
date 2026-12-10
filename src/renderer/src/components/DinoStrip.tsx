import { useRef } from 'react'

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
 */
export function DinoStrip() {
  const frame = useRef<HTMLIFrameElement>(null)
  const before = useRef<HTMLElement | null>(null)
  return (
    <div className="dino-strip">
      <iframe
        ref={frame}
        src="./dino.html"
        title="Dino game: hover, then Space or click to jump"
        tabIndex={-1}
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
