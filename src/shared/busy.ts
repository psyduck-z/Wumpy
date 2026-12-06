/**
 * Whether Wumpy is in the middle of something, for anything that would
 * restart it: "make sure it never updates in between sessions while it's
 * crunching".
 *
 * The updater only asked whether an answer or an agent was running at that
 * instant. That missed a command still running (a long build, an install),
 * clicks on the screen, a picture being made, an answer being spoken - and
 * the gap between two steps of one task, when a command has finished and
 * its output is on its way back to the model: nothing is "running" for a
 * second or two, and a restart then cuts the task in half. So work is
 * counted while it runs, and for SETTLE_MS after the last of it ends.
 *
 * Pure, for scripts/check-busy.mjs; main/index.ts holds the one tracker.
 */

/** How long after the last piece of work it still counts as working. */
export const SETTLE_MS = 2 * 60_000

export interface Busy {
  /** Marks work as started; call what it returns when it ends (twice is harmless). */
  begin(what: string): () => void
  /**
   * What is going on, or null when nothing is and nothing just was.
   * `settle` false counts only what is running this moment.
   */
  now(at?: number, settle?: boolean): string | null
}

export function makeBusy(clock: () => number = Date.now): Busy {
  const running = new Map<number, string>()
  let next = 0
  let lastEnded = 0
  return {
    begin(what) {
      const id = ++next
      running.set(id, what)
      return () => {
        if (running.delete(id)) lastEnded = clock()
      }
    },
    now(at = clock(), settle = true) {
      const first = running.values().next()
      if (!first.done) return first.value
      if (settle && lastEnded && at - lastEnded < SETTLE_MS) return 'just finished a step'
      return null
    }
  }
}

/** A handler that counts as work while it runs. */
export function workingWith(
  busy: Busy
): <A extends unknown[], R>(what: string, fn: (...args: A) => R | Promise<R>) => (...args: A) => Promise<R> {
  return (what, fn) =>
    async (...args) => {
      const end = busy.begin(what)
      try {
        return await fn(...args)
      } finally {
        end()
      }
    }
}
