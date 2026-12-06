/**
 * API keys between paired devices: "allow devices to sync keys, because for
 * some reason I lost 2 keys".
 *
 * Over Wi-Fi only (main/lansync.ts), never GitHub: a gist is readable by
 * anyone holding its address, and a pairing is a secret only the two devices
 * have, under AES-GCM. Each device still keeps them encrypted at rest
 * (main/keys.ts).
 *
 * The merge is a union - a key either device has, both have - except for a
 * key someone took out by hand (`/key x drop`, `clear`, `replace`): that is
 * remembered by its hash, never the key, with when, and the newest word on
 * each key wins. So a key dropped on one device goes from all of them, and
 * one added back later comes back everywhere. A key that only vanished - a
 * device that never had it - is filled in, which is the point.
 *
 * Pure, for scripts/check-keysync.mjs; the hash function is handed in.
 */

/** What is known of one key, by its hash: present or taken out, and when. */
export interface KeyMark {
  at: number
  gone: boolean
}

export interface KeySet {
  /** provider -> keys, in rotation order. */
  keys: Record<string, string[]>
  /** key hash -> the last word on it. */
  marks: Record<string, KeyMark>
}

/** Most keys taken from one provider in one sync, and the most marks kept. */
const MAX_KEYS = 64
const MAX_MARKS = 1000

/** Reads what the other device sent, keeping only well-formed entries. */
export function readKeySet(raw: unknown): KeySet {
  const out: KeySet = { keys: {}, marks: {} }
  const r = (raw && typeof raw === 'object' ? raw : {}) as { keys?: unknown; marks?: unknown }
  if (r.keys && typeof r.keys === 'object') {
    for (const [provider, list] of Object.entries(r.keys as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const keys = list.filter((k): k is string => typeof k === 'string' && k.length >= 8 && k.length <= 400 && !/\s/.test(k))
      if (keys.length) out.keys[provider] = [...new Set(keys)].slice(0, MAX_KEYS)
    }
  }
  if (r.marks && typeof r.marks === 'object') {
    for (const [hash, mark] of Object.entries(r.marks as Record<string, unknown>)) {
      const m = mark as { at?: unknown; gone?: unknown } | null
      if (/^[0-9a-f]{64}$/.test(hash) && m && Number.isFinite(m.at) && typeof m.gone === 'boolean') {
        out.marks[hash] = { at: Number(m.at), gone: m.gone }
      }
    }
  }
  return out
}

/**
 * The two merged. `valid` says whether a key belongs to a provider here (a
 * known provider that takes keys, a key of its shape); anything else that
 * arrives is ignored.
 */
export function mergeKeySets(
  mine: KeySet,
  theirs: KeySet,
  hash: (key: string) => string,
  valid: (provider: string, key: string) => boolean
): { set: KeySet; added: number; removed: number } {
  const marks: Record<string, KeyMark> = { ...mine.marks }
  for (const [h, m] of Object.entries(theirs.marks)) {
    if (!marks[h] || m.at > marks[h].at) marks[h] = m
  }
  const keys: Record<string, string[]> = {}
  let added = 0
  let removed = 0
  for (const provider of new Set([...Object.keys(mine.keys), ...Object.keys(theirs.keys)])) {
    const here = mine.keys[provider] ?? []
    const list: string[] = []
    for (const key of here) {
      if (marks[hash(key)]?.gone) removed++
      else list.push(key)
    }
    for (const key of theirs.keys[provider] ?? []) {
      if (list.includes(key) || here.includes(key) || marks[hash(key)]?.gone || !valid(provider, key)) continue
      list.push(key)
      added++
    }
    if (list.length) keys[provider] = list
  }
  /* The oldest marks go first when there are too many; a removal older
     than every device's last sync has done its work. */
  const kept = Object.entries(marks)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_MARKS)
  return { set: { keys, marks: Object.fromEntries(kept) }, added, removed }
}

/** What changed between two key lists, as marks to record now. */
export function marksFor(
  before: Record<string, string[]>,
  after: Record<string, string[]>,
  hash: (key: string) => string,
  now: number
): Record<string, KeyMark> {
  const was = new Set(Object.values(before).flat())
  const is = new Set(Object.values(after).flat())
  const out: Record<string, KeyMark> = {}
  for (const key of was) if (!is.has(key)) out[hash(key)] = { at: now, gone: true }
  for (const key of is) if (!was.has(key)) out[hash(key)] = { at: now, gone: false }
  return out
}

/** A fingerprint of the keys for a sync announcement: hashes of hashes, never a key. */
export function keysFingerprint(set: KeySet, hash: (key: string) => string): string {
  const keys = Object.entries(set.keys)
    .map(([p, list]) => `${p}=${list.map(hash).sort().join(',')}`)
    .sort()
    .join(';')
  const gone = Object.entries(set.marks)
    .filter(([, m]) => m.gone)
    .map(([h]) => h)
    .sort()
    .join(',')
  return hash(`${keys}|${gone}`)
}
