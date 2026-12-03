/**
 * Whether the screen changed between two looks: the check that a click did
 * something.
 *
 * Measured: told to click "Learn more" on example.com, the click landed ten
 * pixels under the words, the page stayed exactly as it was, and the model
 * looked at the screenshot after it and said "Done - the link was clicked".
 * The prompt already said a step is not done until the next look shows it
 * worked; a model reading two near-identical pictures does not notice that
 * they are the same. Code can. So each look keeps a small grey copy of the
 * screen, the look after a click is compared with the one before, and an
 * unchanged screen is said to the model in words it cannot read past.
 *
 * Pure: the grids are made from the screenshot in main/screen.ts.
 */

/** Screenshot pixels per side of one cell of the grey copy. */
export const CELL = 4
/** How far a cell's brightness must move, out of 255, to count as changed. */
export const CELL_DIFF = 12
/** Fewer changed cells than this, outside the pointer, is "nothing changed": a caret blinking is 1-3. */
export const UNCHANGED_CELLS = 5

export interface Grid {
  /** Cells across and down. */
  w: number
  h: number
  /** One brightness per cell, row by row. */
  lum: Uint8Array
}

/**
 * The grey copy, from a BGRA bitmap already shrunk to one pixel per cell
 * (nativeImage.resize, then toBitmap).
 */
export function gridFrom(bgra: Uint8Array, w: number, h: number): Grid {
  const lum = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const o = i * 4
    lum[i] = Math.round(0.114 * bgra[o] + 0.587 * bgra[o + 1] + 0.299 * bgra[o + 2])
  }
  return { w, h, lum }
}

/** A box of cells to leave out: where the pointer is drawn. */
export interface Skip {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * The pointer's sprite round a point, in cells. The arrow hangs down and
 * right of its tip, about 24 by 34 screen pixels at the most; `perCell` is
 * how many screen pixels one cell covers.
 */
export function pointerSkip(cx: number, cy: number, perCell: number): Skip {
  return {
    x0: Math.floor((cx - 4) / perCell),
    y0: Math.floor((cy - 4) / perCell),
    x1: Math.ceil((cx + 28) / perCell),
    y1: Math.ceil((cy + 38) / perCell)
  }
}

/**
 * How many cells changed between two grey copies, leaving out the skipped
 * boxes. Null when they cannot be compared (a different size: another
 * display, or a resolution change, which is itself a change).
 */
export function changedCells(before: Grid, after: Grid, skip: readonly Skip[] = []): number | null {
  if (before.w !== after.w || before.h !== after.h) return null
  let n = 0
  for (let y = 0; y < after.h; y++) {
    for (let x = 0; x < after.w; x++) {
      const i = y * after.w + x
      if (Math.abs(before.lum[i] - after.lum[i]) < CELL_DIFF) continue
      if (skip.some((s) => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1)) continue
      n++
    }
  }
  return n
}

/**
 * A look, kept small and grey with where the pointer was (main/screen.ts
 * captureScreen keeps the last one).
 */
export interface Look {
  grid: Grid
  /** Screen pixels one cell covers. */
  perCell: number
  /** The display's origin, so a screen point can be put in a cell. */
  displayX: number
  displayY: number
  /** Where the pointer was, in screen coordinates, when it was taken. */
  pointer: { x: number; y: number } | null
  /** Where Wumpy's panel was, if it was showing: it changes on its own. */
  panel: { x: number; y: number; width: number; height: number } | null
}

/**
 * True when nothing but the pointer (and Wumpy's own panel) differs between
 * two looks. False when it cannot be told - no earlier look, another display.
 */
export function unchanged(before: Look | null, after: Look | null): boolean {
  if (!before || !after || before.displayX !== after.displayX || before.displayY !== after.displayY) return false
  const skip: Skip[] = []
  for (const l of [before, after]) {
    if (l.pointer) skip.push(pointerSkip(l.pointer.x - l.displayX, l.pointer.y - l.displayY, l.perCell))
    if (l.panel)
      skip.push({
        x0: Math.floor((l.panel.x - l.displayX) / l.perCell) - 1,
        y0: Math.floor((l.panel.y - l.displayY) / l.perCell) - 1,
        x1: Math.ceil((l.panel.x + l.panel.width - l.displayX) / l.perCell) + 1,
        y1: Math.ceil((l.panel.y + l.panel.height - l.displayY) / l.perCell) + 1
      })
  }
  const n = changedCells(before.grid, after.grid, skip)
  return n !== null && n < UNCHANGED_CELLS
}

/** Whether a plan pressed or clicked anything: the steps that should change what is on screen. */
export function clicked(steps: readonly string[]): boolean {
  return steps.some((s) => /^\s*(click|double|right|press|tap)\b/i.test(s))
}

/**
 * What the model is told when a click left the screen as it was. Only said
 * for a plan that clicked: a key press or a scroll at the end of a page
 * changes nothing and that is not a miss.
 */
export const UNCHANGED_NOTE = [
  'NOTHING ON SCREEN CHANGED after this step: the screenshot is the same as the',
  'one before it, apart from the pointer, even after waiting a moment. So the',
  'click most likely MISSED, or hit something that does nothing. Do not say it',
  'worked. Find the target again in this screenshot and aim at the middle of it,',
  'or press it by name if it is listed. Only if what they asked for is meant to',
  'show nothing (a click on empty space) is this the expected result: then say so.'
].join('\n')
