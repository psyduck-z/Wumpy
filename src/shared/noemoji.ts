/**
 * No emoji in what Wumpy writes: "make sure wumpy never uses emojis to
 * write... unless it has to of course".
 *
 * Asked in the prompt alone, a model still opens with a party popper now and
 * then, so the reply is also cleaned as it streams, in the main process, so
 * the panel, the saved chat, the voice and anything typed into another app
 * all get the same text.
 *
 * "Unless it has to": nothing is taken out when their message is about emoji
 * (asks for one, or has one in it), and nothing inside code or a file Wumpy
 * writes - a fence other than the ones that only steer Wumpy - where an emoji
 * can be the point (a game drawing its chicken as one, a string a test
 * matches). Text typed into another app (wumpy-do) is cleaned: that is
 * writing in their name.
 *
 * Pure, for scripts/check-noemoji.mjs.
 */

/*
 * What counts: characters shown as emoji by default (😀 ✅ ⭐ 🇬🇧's halves),
 * and any pictograph followed by the emoji selector (❤️ ✔️ ☀️), with skin
 * tones, joiners and keycaps that hold a sequence together. Not ✓ → © ™ or
 * other text symbols, which are not emoji unless asked to be.
 */
const PICTURE = String.raw`(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}️|\p{Regional_Indicator})`
const TAIL = String.raw`(?:\p{Emoji_Modifier}|️|⃣|[\u{E0020}-\u{E007F}])*`
const ONE = `${PICTURE}${TAIL}(?:\\u200D(?:\\p{Extended_Pictographic}|\\p{Emoji_Presentation})${TAIL})*`
/* A run of them, with the spaces either side, so "Done ✅" is "Done", not "Done ". */
const RUN = new RegExp(`([ \\t]*)(?:${ONE})(?:[ \\t]*(?:${ONE}))*([ \\t]*)`, 'gu')
/* A keycap: "1️⃣" is the digit, kept. */
const KEYCAP = /([0-9#*])️?⃣/gu

/** Whether text has an emoji in it. */
export function hasEmoji(text: string): boolean {
  return new RegExp(ONE, 'u').test(text)
}

/**
 * The text with its emoji taken out, and the space they left tidied.
 * `startsLine` / `endsLine` say whether the text's ends are a line's ends:
 * a streamed piece usually starts and stops mid-line.
 */
export function stripEmoji(text: string, startsLine = true, endsLine = true): string {
  return text.replace(KEYCAP, '$1').replace(RUN, (m: string, before: string, after: string, at: number, all: string) => {
    const prev = all[at - 1]
    const next = all[at + m.length]
    /* At the start or end of a line, or before punctuation: no space left. */
    if ((prev === undefined && startsLine) || prev === '\n') return ''
    if ((next === undefined && endsLine) || next === '\n' || /[.,!?;:)]/.test(next ?? '')) return ''
    /* Between two words: one. */
    return before || after ? ' ' : ''
  })
}

/** Their message is about emoji: asks for one, or has one in it. */
export function wantsEmoji(said: string): boolean {
  return hasEmoji(said) || /\b(?:emojis?|emoticons?|emotes?|smileys?|emoji-?like|kaomoji)\b/i.test(said)
}

/*
 * The fences that only steer Wumpy, where an emoji is never needed: what it
 * types into another app, what it searches for, what it asks. Code, commands
 * and files (wumpy-run, wumpy-write, ```js) are left as written.
 */
const STEERING = /^wumpy-(?:do|ask|search|open|screen|look|agent|monitor|image)\b/

/**
 * A filter for one streamed reply. Deltas go in as they come; each comes out
 * without its emoji, knowing whether it is inside a code fence from what
 * came before. A fence marker split across two deltas is put back together
 * by holding back trailing backticks until the next one.
 */
export function emojiFilter(allow: boolean): (delta: string) => string {
  if (allow) return (d) => d
  let held = ''
  /* null outside a fence; the fence's tag inside one. */
  let fence: string | null = null
  let lineStart = true
  /* A space owed to the next piece, if it starts with a word. */
  let gap = false
  return (delta: string): string => {
    let text = held + delta
    held = ''
    /* Hold back a line that might be a fence marker not yet finished. */
    const lastNl = text.lastIndexOf('\n')
    const tailLine = text.slice(lastNl + 1)
    if ((lastNl >= 0 || lineStart) && /^\s*`{1,3}[\w-]*$/.test(tailLine) && delta !== '') {
      held = tailLine
      text = text.slice(0, lastNl + 1)
    }
    if (!text) return ''
    let out = ''
    const owed = gap
    gap = false
    const lines = text.split('\n')
    lines.forEach((line, i) => {
      const whole = i < lines.length - 1
      const atStart = i > 0 || lineStart
      const marker = atStart ? /^\s*```\s*([\w-]*)/.exec(line) : null
      if (marker) {
        fence = fence === null ? marker[1] || 'code' : null
        out += line
      } else {
        const clean = fence === null || STEERING.test(fence)
        if (!clean) out += line
        else {
          /* Emoji at the very end of a piece: whether a space belongs there
             depends on what comes next ("you 👋" then "." wants none), so
             it is taken out as if the line ended, and the space put back
             only if a word follows. */
          const ended = stripEmoji(line, atStart, true)
          if (!whole && ended !== stripEmoji(line, atStart, false)) gap = true
          out += ended
        }
      }
      if (whole) out += '\n'
    })
    lineStart = text.endsWith('\n')
    if (owed) {
      if (out === '' && !gap) gap = true
      else if (/^[\p{L}\p{N}(\["'`*_]/u.test(out)) out = ` ${out}`
    }
    return out
  }
}

/** For the end of a reply: anything still held back. */
export function flushEmojiFilter(filter: (delta: string) => string): string {
  return filter('')
}
