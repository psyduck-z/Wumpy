/**
 * Which build each device runs, and which of them is behind.
 *
 * "Also allow us to sync versions." Paired devices already meet over Wi-Fi
 * to swap skills and settings; now each also says which build it is, so
 * Settings can show them side by side, and a device that is behind can be
 * asked - by any device in the network - to update itself.
 *
 * Compared by when the build's commit was MADE, not by the version number:
 * a Windows install says 0.1.92 (the release counter) and a Linux one built
 * from the same source says 0.1.0 (package.json), and neither number says
 * which code is newer. The commit time does, and it is the same on both.
 *
 * Pure, for scripts/check-lansync.mjs.
 */

export interface Build {
  /** What the app calls itself: 0.1.92 on a Windows release, 0.1.0 from source. */
  version: string
  /** Short commit hash; '' when not built from git. */
  commit: string
  /** ISO time the commit was made; '' when unknown. */
  committed: string
  platform: string
}

const SHORT = /^[0-9a-f]{4,40}$/

/** One from the wire, checked: another device's word, so nothing is trusted unread. */
export function readBuild(x: unknown): Build | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const s = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
  const commit = s(o.commit, 40)
  const committed = s(o.committed, 40)
  const b: Build = {
    version: s(o.version, 32),
    commit: SHORT.test(commit) ? commit : '',
    committed: committed && Number.isFinite(Date.parse(committed)) ? committed : '',
    platform: s(o.platform, 16)
  }
  return b.version || b.commit ? b : null
}

/** Positive when `a` is newer than `b`; 0 for the same code or when it cannot be told. */
export function compareBuilds(a: Build | null | undefined, b: Build | null | undefined): number {
  if (!a || !b) return 0
  if (a.commit && a.commit === b.commit) return 0
  const ta = Date.parse(a.committed)
  const tb = Date.parse(b.committed)
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 0
  return ta - tb
}

/** The newest build among them, or null if none can be dated. */
export function newestBuild(builds: ReadonlyArray<Build | null | undefined>): Build | null {
  let best: Build | null = null
  for (const b of builds) {
    if (!b || !Number.isFinite(Date.parse(b.committed))) continue
    if (!best || compareBuilds(b, best) > 0) best = b
  }
  return best
}

/** Is this one behind the newest of them? Unknown is not behind - it is unknown. */
export function isBehind(b: Build | null | undefined, newest: Build | null): boolean {
  return Boolean(b && newest && compareBuilds(newest, b) > 0)
}

/** "0.1.92 · 81255bd, 29 Nov" - what the device row says. */
export function buildWords(b: Build | null | undefined): string {
  if (!b) return 'version unknown'
  const day = b.committed ? new Date(b.committed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''
  return [b.version, b.commit ? `${b.commit}${day ? `, ${day}` : ''}` : day].filter(Boolean).join(' · ')
}
