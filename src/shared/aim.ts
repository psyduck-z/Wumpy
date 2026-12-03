/**
 * Clicking the same wrong pixel, over and over, which is what actually
 * happened.
 *
 * From Wumpy's own log, one attempt at "compose an email to Stanley", with
 * the timestamps left in because the shape is the point:
 *
 *   18:30:28  Click at 600, 380   Type "Stanley"   enter   Click 600, 480   paste
 *   18:30:42  Click at 650, 380   Type "Stanley"   enter   Click 650, 480   paste
 *   18:30:49  Click at 500, 310   Type "Stanley"   enter   Click 500, 390   paste
 *   18:30:56  Click at 620, 380   Type "Stanley"   enter   Click 620, 480   paste
 *   18:31:03  Click at 620, 230   Type "Stanley"   enter   Click 620, 290   paste
 *   ... five more, nudged twenty pixels at a time
 *
 * Nothing in the app noticed. Every one of those clicks returned "CLICK ok",
 * because the click did happen - it just happened somewhere that was not the
 * To field. The user's side of it was three empty draft windows and no
 * recipient anywhere.
 *
 * A coordinate is an estimate read off a screenshot that was scaled down, and
 * an estimate that is wrong is wrong identically every time the same picture
 * is looked at. UI Automation is the fix for that, and the model has it - but
 * when it falls back to pixels anyway, this is the thing that says so out
 * loud instead of letting the loop run.
 *
 * Pure, and about points and times only, so the whole rule can be checked
 * without a desktop.
 */

/** One click that was actually sent, in real screen coordinates. */
export interface Aim {
  x: number
  y: number
  at: number
}

/**
 * How close counts as the same place.
 *
 * Thirty pixels, from the log above: the retries moved by twenty and fifty,
 * so a tighter window would have called those different places and a much
 * wider one would start lumping a whole toolbar together.
 */
export const SAME_SPOT = 30

/** How long a click is remembered. A minute is a different conversation. */
export const AIM_WINDOW_MS = 5 * 60_000

/**
 * At what count it stops being a retry and starts being a loop.
 *
 * Three is a real attempt: click, it missed, look again, try the neighbour,
 * try once more. The fourth at the same spot has no new information in it -
 * the same picture is being read the same way - so that is where the step is
 * refused and the model is told to use a name.
 */
export const TOO_MANY = 4

/** How many of the remembered clicks were at this point, recently. */
export function repeats(history: readonly Aim[], x: number, y: number, now: number): number {
  return history.filter(
    (a) => now - a.at <= AIM_WINDOW_MS && Math.hypot(a.x - x, a.y - y) <= SAME_SPOT
  ).length
}

/** The remembered clicks, with this one added and the stale ones dropped. */
export function remember(history: readonly Aim[], aim: Aim, now: number): Aim[] {
  return [...history.filter((a) => now - a.at <= AIM_WINDOW_MS), aim].slice(-40)
}

/**
 * What to say about a click at a place that has been clicked before.
 *
 * Three answers rather than two: nothing at all for the first attempt, a
 * warning that the model can act on while the plan keeps running, and a
 * refusal once the count says the estimate is not improving. The refusal
 * names the alternative, because "stop doing that" without "do this instead"
 * is how a model ends up doing the same thing in a different order.
 */
export function aimNote(
  count: number
): { refuse: false; note: string | null } | { refuse: true; note: string } {
  if (count >= TOO_MANY) {
    return {
      refuse: true,
      note:
        `this exact point has been clicked ${count} times in the last few minutes and the ` +
        'plan is still asking for it, so the estimate is not getting better. Find the ' +
        'control in the list of names and use `press "<name>"`, `focus "<name>"` or ' +
        '`fill "<name>" <text>` instead - those are looked up, not guessed.'
    }
  }
  if (count >= 2) {
    return {
      refuse: false,
      note: `careful: that is the ${count + 1}${count === 2 ? 'rd' : 'nd'} click at this same point. If it did not work the first time, press the control by name instead of nudging the coordinate.`
    }
  }
  return { refuse: false, note: null }
}

/**
 * A click that just missed a control, moved onto it.
 *
 * "improve the clicking accuracy". A point read off a screenshot shrunk to
 * 1568 pixels is a few pixels out at best, and a small button - a checkbox,
 * Gmail's Send, a tab's close cross - is not much bigger than that. Every
 * click is a guess at a box the app already knows exactly: the accessibility
 * tree has each control's rectangle. So a point that lands outside every
 * control but within SNAP_PX of one is moved to that control's centre.
 *
 * Only near misses. A point already inside a control stays where it was
 * aimed (a text box clicked at a word means that word), and nothing farther
 * than SNAP_PX moves, because past that the model meant something else.
 * Panes and pages are not snapped to: anything bigger than a control is a
 * region, and its centre means nothing.
 */
export const SNAP_PX = 18

/** Bigger than this is a region, not a control. */
const CONTROL_MAX = { w: 640, h: 240 }

export interface Snapped {
  x: number
  y: number
  /** The control it was moved onto, when it was. */
  onto?: string
}

export function snapClick(
  elements: ReadonlyArray<{ name: string; x: number; y: number; w?: number; h?: number }>,
  x: number,
  y: number
): Snapped {
  /* Controls only: every point is inside the page, which says nothing. */
  const boxes = elements.filter((e) => (e.w ?? 0) > 0 && (e.h ?? 0) > 0 && (e.w ?? 0) <= CONTROL_MAX.w && (e.h ?? 0) <= CONTROL_MAX.h)
  const inside = boxes.some((e) => Math.abs(x - e.x) <= (e.w ?? 0) / 2 && Math.abs(y - e.y) <= (e.h ?? 0) / 2)
  if (inside) return { x, y }
  let best: { e: (typeof boxes)[number]; d: number } | null = null
  for (const e of boxes) {
    const w = e.w ?? 0
    const h = e.h ?? 0
    /* How far outside the box: zero along an axis the point is level with. */
    const dx = Math.max(0, Math.abs(x - e.x) - w / 2)
    const dy = Math.max(0, Math.abs(y - e.y) - h / 2)
    const d = Math.hypot(dx, dy)
    if (d <= SNAP_PX && (!best || d < best.d)) best = { e, d }
  }
  return best ? { x: Math.round(best.e.x), y: Math.round(best.e.y), onto: best.e.name } : { x, y }
}

/**
 * THE AIM CHECK: a close-up of where a pixel click is about to land, shown
 * to a vision model with a cross on the spot, before the click is sent.
 *
 * Measured on a page of 22-pixel buttons: the model aimed at button 37 from
 * the whole-screen picture and landed two pixels under it, in the gap
 * between rows, and then said it had clicked it. A whole screen shrunk to
 * 1568 pixels is too coarse for a control that size; the same model looking
 * at the 240x160 points round the target, three times larger, can see the
 * cross is off and say where the target is. One short call, only for clicks
 * that are pixels - a named press needs none - and only when nothing in the
 * accessibility tree already put the click on a control (snapClick).
 */
export function aimCheckPrompt(why: string, width: number, height: number, cx: number, cy: number, grid = false, centre = false): string {
  /* On a grid, everything is said on it: the cross too. */
  const gx = Math.round((cx / width) * 1000)
  const gy = Math.round((cy / height) * 1000)
  return [
    grid
      ? 'This is a close-up of part of a screen. Give positions in it as x,y on a 0 to 1000 grid: 0,0 is the top-left corner and 1000,1000 the bottom-right, whatever its size.'
      : `This is a close-up of part of a screen, ${width}x${height} pixels.`,
    `A click is about to land at the centre of the red cross, at ${grid ? `${gx},${gy}` : `${cx},${cy}`}. What the click is for: ${why.replace(/\s+/g, ' ').slice(0, 300) || 'not given'}.`,
    '',
    'Answer with one line only:',
    ...(centre
      ? []
      : ['ON - if the centre of the cross is on the thing that click is meant to hit.']),
    centre
      ? `AT x,y - the centre of that thing, ${grid ? 'on the 0 to 1000 grid' : "in this picture's pixels"}: for a link, the middle of its words. Give it even if the cross looks close.`
      : `AT x,y - if that thing is elsewhere in this picture: its centre, ${grid ? 'on the 0 to 1000 grid' : "in this picture's pixels"}.`,
    'NOTHERE - if that thing is not in this picture at all, or you cannot tell.'
  ].join('\n')
}

/**
 * The answer read: stay, move to a point in the close-up (in its pixels,
 * whichever way it was asked), or no opinion.
 */
export function readAimCheck(
  reply: string,
  width: number,
  height: number,
  grid = false
): { kind: 'on' } | { kind: 'at'; x: number; y: number } | { kind: 'none' } {
  const text = (reply ?? '').trim()
  const at = /\bAT\s*\(?\s*(\d{1,4})\s*[, ]\s*(\d{1,4})\s*\)?/i.exec(text)
  if (at) {
    const x = grid ? Math.round((Number(at[1]) / 1000) * width) : Number(at[1])
    const y = grid ? Math.round((Number(at[2]) / 1000) * height) : Number(at[2])
    if (x < width && y < height && (!grid || (Number(at[1]) <= 1000 && Number(at[2]) <= 1000))) return { kind: 'at', x, y }
    return { kind: 'none' }
  }
  if (/^\W*ON\b/i.test(text)) return { kind: 'on' }
  return { kind: 'none' }
}
