/**
 * Reminders, kept and fired by the main process.
 *
 * Here and not in the panel because the panel is a window that may be hidden
 * for hours: one set for tonight has to fire whether or not anybody opens it.
 * Saved to reminders.json at once, so one set before a reboot still comes,
 * and one whose time passed while Wumpy was not running fires when it next
 * starts, marked as late.
 *
 * One timer, for the soonest. Re-armed on every change, and capped at a day
 * because setTimeout cannot wait longer than about 24.8 days and a laptop
 * that sleeps through one comes back with its timers late anyway.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { MAX_AHEAD_MS, MAX_REMINDERS, type Reminder } from '@shared/reminders'

export interface DueReminder extends Reminder {
  /** It fired late, because Wumpy was not running at the time. */
  late: boolean
}

const DAY_MS = 24 * 3600 * 1000
/** Later than this and it says so: "(due at 3:00 pm)". */
const LATE_MS = 90 * 1000

export class Reminders {
  private readonly file: string
  private list: Reminder[] = []
  private timer: NodeJS.Timeout | null = null

  constructor(
    userData: string,
    private readonly fire: (r: DueReminder) => void,
    private readonly changed: () => void = () => undefined
  ) {
    this.file = join(userData, 'reminders.json')
    this.list = this.load()
  }

  /** Starts the clock; anything already due fires now. */
  start(): void {
    this.arm()
  }

  all(): Reminder[] {
    return [...this.list].sort((a, b) => a.at - b.at)
  }

  add(at: number, text: string): Reminder | { error: string } {
    const now = Date.now()
    const what = text.replace(/\s+/g, ' ').trim().slice(0, 300)
    if (!what) return { error: 'Nothing to remind you of.' }
    if (!Number.isFinite(at) || at <= now) return { error: 'That time has already gone.' }
    if (at - now > MAX_AHEAD_MS) return { error: 'That is more than a year away.' }
    if (this.list.length >= MAX_REMINDERS) return { error: `You already have ${MAX_REMINDERS} reminders.` }
    const r: Reminder = { id: randomUUID(), at, text: what, createdAt: now }
    this.list.push(r)
    this.save()
    this.arm()
    return r
  }

  /** By id, or 'all'. How many went. */
  cancel(id: string): number {
    const before = this.list.length
    this.list = id === 'all' ? [] : this.list.filter((r) => r.id !== id)
    const gone = before - this.list.length
    if (gone) {
      this.save()
      this.arm()
    }
    return gone
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private arm(): void {
    this.stop()
    const now = Date.now()
    const due = this.list.filter((r) => r.at <= now)
    if (due.length) {
      this.list = this.list.filter((r) => r.at > now)
      this.save()
      for (const r of due.sort((a, b) => a.at - b.at)) {
        try {
          this.fire({ ...r, late: now - r.at > LATE_MS })
        } catch (err) {
          console.warn('[wumpy] reminder failed to fire:', err)
        }
      }
    }
    if (due.length) this.changed()
    const next = this.list.reduce((soonest, r) => Math.min(soonest, r.at), Infinity)
    if (!Number.isFinite(next)) return
    this.timer = setTimeout(() => this.arm(), Math.max(250, Math.min(next - Date.now(), DAY_MS)))
    this.timer.unref?.()
  }

  private load(): Reminder[] {
    try {
      if (!existsSync(this.file)) return []
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      if (!Array.isArray(raw)) return []
      return raw
        .filter(
          (r): r is Reminder =>
            !!r &&
            typeof r === 'object' &&
            typeof (r as Reminder).id === 'string' &&
            typeof (r as Reminder).text === 'string' &&
            Number.isFinite((r as Reminder).at)
        )
        .slice(0, MAX_REMINDERS)
        .map((r) => ({ id: r.id, at: r.at, text: r.text.slice(0, 300), createdAt: Number(r.createdAt) || r.at }))
    } catch {
      return []
    }
  }

  private save(): void {
    try {
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.list, null, 1))
      renameSync(tmp, this.file)
    } catch (err) {
      console.warn('[wumpy] could not save reminders:', err)
    }
  }
}
