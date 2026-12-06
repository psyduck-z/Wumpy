import { app, safeStorage } from 'electron'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from './atomic'
import type { ProviderId } from '@shared/cloud'
import { PROVIDER_IDS, maskKey } from '@shared/cloud'
import { splitKeys } from '@shared/rotation'
import { marksFor, type KeyMark, type KeySet } from '@shared/keysync'

/** A key's name in key-marks.json and in sync: its hash, never the key. */
export function keyHash(key: string): string {
  return createHash('sha256').update(`wumpy key ${key}`).digest('hex')
}

/**
 * API keys, encrypted at rest and never handed back out.
 *
 * Settings live in a readable JSON file, which is right for a window width and
 * wrong for a credential: anything that can read the user's home folder could
 * lift it, and Wumpy already refuses to write files into .ssh for exactly that
 * reason. So keys go in their own file, encrypted with safeStorage - DPAPI on
 * Windows, scoped to this user account.
 *
 * Two rules hold everywhere below.
 *
 * A key is never returned to the renderer. Not masked, not partially, not on
 * request. The panel is a web page; whatever reaches it reaches anything that
 * manages to run script in it. The renderer may ask *whether* a key exists and
 * may ask to set or clear one, and that is the whole interface. The only code
 * that sees the plaintext is the fetch that sends it.
 *
 * A key is never logged. Errors carry a masked form, because a stack trace in a
 * support paste is a key in a support paste.
 */
/**
 * Whether something stored now is really encrypted.
 *
 * On Linux with no keyring running, Chromium does not fail: it encrypts
 * with a fixed key built into it ('basic_text'), which anyone who has the
 * file can undo. Wumpy forces gnome-libsecret (index.ts), but that only
 * says which keyring to ask, not that one is there. So nothing new is
 * stored then - what was stored before still reads (found by a review,
 * 2026-11).
 */
export function storesSecurely(): boolean {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false
    return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
  } catch {
    return false
  }
}

/** Why storesSecurely() said no, for whoever asked to store something. */
export const NOT_SECURE =
  process.platform === 'linux'
    ? 'No keyring is running (GNOME Keyring or KWallet), so Wumpy will not store it: it would be readable by anyone with the file.'
    : 'This PC cannot store it securely, so Wumpy will not store it.'

export class KeyStore {
  private readonly file = join(app.getPath('userData'), 'keys.bin')
  private cache: Partial<Record<ProviderId, string[]>> | null = null
  /**
   * Which keys were added and taken out by hand, and when, by hash: what
   * key sync between devices needs to tell "dropped" from "never had"
   * (@shared/keysync). Hashes only, so a plain file.
   */
  private readonly marksFile = join(app.getPath('userData'), 'key-marks.json')

  private marks(): Record<string, KeyMark> {
    try {
      const parsed = JSON.parse(readFileSync(this.marksFile, 'utf8')) as Record<string, KeyMark>
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  private writeMarks(marks: Record<string, KeyMark>): void {
    try {
      writeFileSync(this.marksFile, JSON.stringify(marks))
    } catch {
      /* Sync then treats a dropped key as one never had here: it may come back. */
    }
  }

  /** Records what a change by hand added and took out. */
  private mark(before: Partial<Record<ProviderId, string[]>>): void {
    const now = marksFor(before as Record<string, string[]>, (this.cache ?? {}) as Record<string, string[]>, keyHash, Date.now())
    if (Object.keys(now).length) this.writeMarks({ ...this.marks(), ...now })
  }

  /** Every key and every mark, for a paired device. Main process only. */
  syncSet(): KeySet {
    return { keys: { ...this.load() } as Record<string, string[]>, marks: this.marks() }
  }

  /** What a sync agreed: the keys and the marks, as they are now on both. */
  takeSync(set: KeySet): void {
    this.load()
    const next: Partial<Record<ProviderId, string[]>> = {}
    for (const id of PROVIDER_IDS) if (set.keys[id]?.length) next[id] = [...set.keys[id]]
    this.cache = next
    this.persist()
    this.writeMarks(set.marks)
  }

  /**
   * Whether encryption is actually available.
   *
   * On Windows it effectively always is. If it is not, Wumpy stores nothing
   * rather than quietly falling back to plaintext - a key the user believes is
   * encrypted and is not is worse than no key at all, because they would make
   * a different decision about which key to paste.
   */
  available(): boolean {
    try {
      return safeStorage.isEncryptionAvailable()
    } catch {
      return false
    }
  }

  /**
   * Several keys per provider, because the limit is per project.
   *
   * Measured: Gemini's free tier allows five requests a minute on
   * gemini-3.5-flash, and Google applies that per PROJECT rather than per
   * key - so three keys cut from one project share one allowance and buy
   * nothing, while five keys from five projects are five times the rate.
   * One Wumpy install is four requests, so a single project is spent most
   * of a minute by one interaction.
   *
   * Stored as a list. A file written by an older version holds a bare
   * string, which is read as a list of one so nobody has to re-paste
   * anything.
   */
  private load(): Partial<Record<ProviderId, string[]>> {
    if (this.cache) return this.cache
    this.cache = {}
    if (!this.available()) return this.cache
    try {
      const blob = readFileSync(this.file)
      const json = safeStorage.decryptString(blob)
      const parsed = JSON.parse(json) as Partial<Record<ProviderId, string | string[]>>
      // Only keep what we recognise, so a hand-edited file cannot inject a
      // provider name that later gets used to build a URL.
      for (const id of PROVIDER_IDS) {
        const value = parsed[id]
        const list = (typeof value === 'string' ? [value] : Array.isArray(value) ? value : [])
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim())
          .filter(Boolean)
        if (list.length) this.cache[id] = list
      }
    } catch {
      // Missing, or written by another user account, or corrupt. All three mean
      // the same thing here: there is no usable key.
    }
    return this.cache
  }

  private persist(): void {
    const data = this.cache ?? {}
    try {
      if (!Object.keys(data).length) {
        rmSync(this.file, { force: true })
        return
      }
      /*
       * Atomically, and this is the one where it matters most.
       *
       * `load` cannot tell a corrupt blob from an absent one - decrypting
       * half a ciphertext throws, and the catch says "there is no usable
       * key" either way. So a torn write here does not degrade anything:
       * it silently deletes every key the user has pasted in, and the
       * first sign of it is a turn that says no key is configured.
       */
      writeAtomic(this.file, safeStorage.encryptString(JSON.stringify(data)))
    } catch (err) {
      // The message is ours, not the exception's, in case the exception
      // helpfully quoted what it was trying to encrypt.
      console.error('[wumpy] could not save the API key:', (err as Error)?.name ?? 'unknown error')
    }
  }

  /** Every key for a provider. Main process only; never send over IPC. */
  secrets(provider: ProviderId): string[] {
    return this.load()[provider] ?? []
  }

  /** The first key, for the callers that only ever wanted one. */
  secret(provider: ProviderId): string | null {
    return this.secrets(provider)[0] ?? null
  }

  /** How many keys this provider has, which is how many rotate. */
  count(provider: ProviderId): number {
    return this.secrets(provider).length
  }

  has(provider: ProviderId): boolean {
    return this.count(provider) > 0
  }

  /** Which providers are configured. Safe to send to the renderer. */
  configured(): ProviderId[] {
    const data = this.load()
    return PROVIDER_IDS.filter((id) => (data[id]?.length ?? 0) > 0)
  }

  /**
   * Replaces every key for a provider.
   *
   * Accepts several at once separated by whitespace, commas or semicolons,
   * because pasting five of them one command at a time is a chore and the
   * likeliest way to end up with four.
   */
  set(provider: ProviderId, key: string): void {
    const before = { ...this.load() }
    const list = KeyStore.split(key)
    this.cache = { ...this.cache, [provider]: list }
    if (!list.length) delete this.cache[provider]
    this.persist()
    this.mark(before)
  }

  /** Adds one or more without disturbing what is already there. */
  add(provider: ProviderId, key: string): number {
    const before = { ...this.load() }
    const existing = this.secrets(provider)
    // A key pasted twice is one key with two chances to be rate limited at
    // the same moment, which is worse than useless.
    const merged = [...existing]
    for (const one of KeyStore.split(key)) {
      if (!merged.includes(one)) merged.push(one)
    }
    this.cache = { ...this.cache, [provider]: merged }
    this.persist()
    this.mark(before)
    return merged.length
  }

  /** Splits a pasted blob into keys. Lives in shared so a check can run it. */
  static split(blob: string): string[] {
    return splitKeys(blob)
  }

  clear(provider: ProviderId): void {
    const before = { ...this.load() }
    const next = { ...this.cache }
    delete next[provider]
    this.cache = next
    this.persist()
    this.mark(before)
  }

  /**
   * Removes keys by POSITION, which is the only handle anyone outside has.
   *
   * `/key google check` found three dead service accounts out of twenty and
   * could only say which numbers they were, because a key never leaves this
   * file. Replacing the whole list to drop three of them means re-pasting
   * seventeen working keys, which is how a working key gets lost.
   *
   * Positions are 1-based, like the report. Removing from the end backwards
   * so that earlier indexes still mean what they meant when they were
   * chosen - the obvious loop forwards deletes key 1 and then deletes what
   * used to be key 3 when asked for key 2.
   */
  drop(provider: ProviderId, numbers: number[]): { removed: number[]; total: number } {
    const list = [...this.secrets(provider)]
    const wanted = [...new Set(numbers)]
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= list.length)
      .sort((a, b) => b - a)
    for (const n of wanted) list.splice(n - 1, 1)
    const before = { ...this.load() }
    this.cache = { ...this.cache, [provider]: list }
    if (!list.length) delete this.cache[provider]
    this.persist()
    this.mark(before)
    return { removed: wanted.sort((a, b) => a - b), total: list.length }
  }

  /** For a log line that needs to identify a key without revealing it. */
  hint(provider: ProviderId, index = 0): string {
    const key = this.secrets(provider)[index]
    return key ? maskKey(key) : 'none'
  }
}
