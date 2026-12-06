/**
 * Skills between their devices over Wi-Fi, with no account at all: "is there
 * a way to sync without having to sign into github" - "over wifi, auto sync".
 * GitHub (main/skillsync.ts) still works beside it, for devices that are
 * never on the same network.
 *
 * PAIRING, ONCE. `/sync pair` on one device shows a six-digit code; typed on
 * the other (`/sync pair 482913`), the two agree a secret only they know. The
 * code is never sent: it goes through SPAKE2, a password-authenticated key
 * exchange, so somebody on the same Wi-Fi who watches the whole exchange
 * learns nothing they could test guesses against offline, and somebody who
 * pretends to be one of the devices gets one guess in a million per try - and
 * three wrong tries end the code. That matters more here than for most sync:
 * a skill is instructions Wumpy follows, and Wumpy can run commands.
 *
 * THEN BY ITSELF. Each paired device says it is there on the local network
 * (a UDP broadcast) once a minute and the moment a skill changes, with a
 * fingerprint of its skills. A paired device that hears one whose skills
 * have changed since they last agreed connects (TCP), proves it holds the
 * secret, and the two merge exactly as GitHub sync does - @shared/skillsync's
 * plan(), against what these two last agreed - over an encrypted connection.
 *
 * FIREWALLS. Either side may block connections coming in (Omarchy's ufw does,
 * Windows does on a "public" network). A device that hears a broadcast
 * answers it directly, which a firewall lets back in as a reply; so as long
 * as one of the two accepts connections, both learn where the other is and
 * the one that can reach the other connects. Pairing opens the port in the
 * firewall first (main/firewall.ts), behind the system's password pop-up.
 *
 * ONE NETWORK. "Device 1 pairs to device 2; if device 3 pairs with device 2,
 * it becomes paired with 1 and 2." Every sync swaps the list of devices each
 * side is paired with (never their secrets). A device the other has not met
 * is introduced: this one makes up a fresh secret for the two of them and
 * hands it to each, over each one's own sealed connection, so they can sync
 * directly - with the device in the middle switched off. Names given to a
 * device ("Work laptop") and devices taken out of the network travel the same
 * way, and the newest word on each wins.
 *
 * PICTURES. The Images tab's gallery rides along ("keep images safe"): a
 * picture kept on one device is copied to the others, and one deleted is
 * deleted on all of them. A picture is too big for one line, so it goes in
 * pieces; and only with a Wumpy that says it knows how (`pics` in `ready`).
 *
 * Nothing here starts until they pair: no broadcasts, no port, no firewall
 * prompt for anyone who never uses it.
 *
 * No Electron here, so scripts/check-lansync.mjs runs two of these against
 * each other for real.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, getDiffieHellman, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { createSocket, type RemoteInfo, type Socket as Udp } from 'node:dgram'
import { readFileSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { writeAtomic } from './atomic'
import { parseSkill } from '@shared/skills'
import { NOTHING_NEW, plan, summary } from '@shared/skillsync'
import { newestBuild, readBuild, type Build } from '@shared/build'
import { keysFingerprint, mergeKeySets, readKeySet, type KeySet } from '@shared/keysync'

/**
 * Whether what came over the wire may be handed to the store at all.
 *
 * A skill must parse as the skill it says it is. A name starting with @ is
 * not a skill - no skill can be called that - but something else the store
 * carries alongside them (the voice calibration, "@voice"), which the store
 * checks itself in put().
 */
function fits(name: string, text: string): boolean {
  return name.startsWith('@') ? /^@[a-z]+$/.test(name) : parseSkill(name, text).name === name
}

/** TCP and UDP both. Opened in ufw by pairing, so it has to stay the same. */
export const LAN_PORT = 47820
const HELLO = 'wumpy-lan/1'
/** How long a code shown by `/sync pair` lasts. */
const CODE_MS = 5 * 60_000
/** How long `/sync pair <code>` looks for the device showing it. */
const LOOK_MS = 25_000
/** Wrong codes a shown code survives. */
const MAX_FAILS = 3
const MAX_LINE = 512 * 1024
/* A picture's piece: base64 inside the sealed line, base64 again, stays well under MAX_LINE. */
const PIECE = 128 * 1024
/** Bigger than any picture an image model makes; anything larger is not taken. */
const MAX_PICTURE = 30 * 1024 * 1024
const PICTURE_ID = /^[0-9a-f-]{36}$/

/* ================================================================ SPAKE2
 * In the 2048-bit MODP group of RFC 3526 (whose prime Node has built in): p
 * a safe prime, so its squares form a group of prime order q, which g = 2 -
 * a square, as p = 7 mod 8 - generates. M and N are hashes squared into it,
 * so nobody knows their logarithms, which is what the exchange rests on.
 */
const P = BigInt(`0x${getDiffieHellman('modp14').getPrime('hex')}`)
const Q = (P - 1n) / 2n
const G = 2n

function modpow(base: bigint, exp: bigint): bigint {
  let r = 1n
  let b = base % P
  let e = exp
  while (e > 0n) {
    if (e & 1n) r = (r * b) % P
    b = (b * b) % P
    e >>= 1n
  }
  return r
}

function inverse(a: bigint): bigint {
  let [r0, r1, s0, s1] = [a % P, P, 1n, 0n]
  while (r1) {
    const k = r0 / r1
    ;[r0, r1] = [r1, r0 - k * r1]
    ;[s0, s1] = [s1, s0 - k * s1]
  }
  return ((s0 % P) + P) % P
}

const big = (b: Buffer): bigint => BigInt(`0x${b.toString('hex') || '0'}`)
const hex = (n: bigint): string => n.toString(16).padStart(512, '0')

function element(label: string): bigint {
  let h = Buffer.alloc(0)
  for (let i = 0; h.length < 288; i++) h = Buffer.concat([h, createHash('sha256').update(`${label}:${i}`).digest()])
  return modpow(big(h) % P, 2n)
}
const M = element('wumpy spake2 M')
const N = element('wumpy spake2 N')

const inGroup = (v: bigint): boolean => v > 1n && v < P - 1n && modpow(v, Q) === 1n

export interface SpakeHalf {
  shows: boolean
  w: bigint
  x: bigint
  /** What is sent. */
  msg: bigint
}

/** One side's half: the device showing the code masks with M, the one typing it with N. */
export function spakeStart(code: string, shows: boolean): SpakeHalf {
  const w = big(createHash('sha256').update(`wumpy pair code ${code}`).digest())
  const x = big(randomBytes(32)) + 2n
  return { shows, w, x, msg: (modpow(G, x) * modpow(shows ? M : N, w)) % P }
}

/** The shared key, from the other side's half; null for one not in the group. */
export function spakeFinish(mine: SpakeHalf, theirs: bigint, ids: { shows: string; types: string }): Buffer | null {
  if (!inGroup(theirs)) return null
  const unmasked = (theirs * inverse(modpow(mine.shows ? N : M, mine.w))) % P
  const z = modpow(unmasked, mine.x)
  const [x, y] = mine.shows ? [mine.msg, theirs] : [theirs, mine.msg]
  return createHash('sha256')
    .update(['wumpy-spake2', ids.shows, ids.types, hex(x), hex(y), hex(z), mine.w.toString(16)].join('|'))
    .digest()
}

const mac = (key: Buffer | string, ...parts: string[]): string =>
  createHmac('sha256', typeof key === 'string' ? Buffer.from(key, 'base64') : key)
    .update(parts.join('|'))
    .digest('base64')

function same(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** "482 913", "482-913" or "482913": the six digits, or null. */
export function pairCode(raw: string): string | null {
  const d = String(raw ?? '').replace(/[\s-]/g, '')
  return /^\d{6}$/.test(d) ? d : null
}

/* ================================================================ the wire
 * One JSON message a line; once both sides have proved the secret, each
 * line is AES-256-GCM sealed, with a key per direction and the line number
 * as the nonce - so nothing can be read, changed, replayed or reordered.
 */
type Msg = Record<string, unknown> & { t?: string }

class Wire {
  private buf = ''
  private queue: unknown[] = []
  private waiting: Array<(m: Msg | null) => void> = []
  private closed = false
  private keys: { send: Buffer; recv: Buffer; sent: bigint; got: bigint } | null = null

  constructor(readonly sock: Socket) {
    sock.setEncoding('utf8')
    sock.setTimeout(20_000, () => sock.destroy())
    sock.on('data', (d: string) => {
      this.buf += d
      if (this.buf.length > MAX_LINE) return void sock.destroy()
      let i: number
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i)
        this.buf = this.buf.slice(i + 1)
        try {
          this.push(JSON.parse(line))
        } catch {
          sock.destroy()
        }
      }
    })
    sock.on('close', () => {
      this.closed = true
      for (const w of this.waiting.splice(0)) w(null)
    })
    sock.on('error', () => undefined)
  }

  private push(raw: unknown): void {
    const w = this.waiting.shift()
    if (w) w(this.read(raw))
    else this.queue.push(raw)
  }

  /* Opened when taken, not when it arrives: the first sealed line can come in
     the same packet as the last plain one, before the keys are set. */
  private read(raw: unknown): Msg | null {
    if (!this.keys) return raw && typeof raw === 'object' ? (raw as Msg) : null
    try {
      const all = Buffer.from(String((raw as Msg).e ?? ''), 'base64')
      const d = createDecipheriv('aes-256-gcm', this.keys.recv, nonce(this.keys.got++))
      d.setAuthTag(all.subarray(all.length - 16))
      const plain = Buffer.concat([d.update(all.subarray(0, all.length - 16)), d.final()])
      return JSON.parse(plain.toString('utf8')) as Msg
    } catch {
      this.sock.destroy()
      return null
    }
  }

  next(): Promise<Msg | null> {
    if (this.queue.length) return Promise.resolve(this.read(this.queue.shift()))
    if (this.closed) return Promise.resolve(null)
    return new Promise((r) => this.waiting.push(r))
  }

  send(m: Msg): void {
    if (this.closed) return
    let out: unknown = m
    if (this.keys) {
      const c = createCipheriv('aes-256-gcm', this.keys.send, nonce(this.keys.sent++))
      const body = Buffer.concat([c.update(JSON.stringify(m), 'utf8'), c.final(), c.getAuthTag()])
      out = { e: body.toString('base64') }
    }
    this.sock.write(`${JSON.stringify(out)}\n`)
  }

  /** Asks, and waits for the answer. */
  async ask(m: Msg): Promise<Msg | null> {
    this.send(m)
    return this.next()
  }

  seal(send: Buffer, recv: Buffer): void {
    this.keys = { send, recv, sent: 0n, got: 0n }
  }

  close(): void {
    this.sock.end()
  }
}

/** A device's address from the connection it came in on, and the port it said it listens on. */
function where(wire: Wire, port: unknown, heard?: { address: string; port: number }): { addr?: string; port?: number } {
  const addr = (wire.sock.remoteAddress ?? heard?.address ?? '').replace(/^::ffff:/, '')
  const p = Number(port) || heard?.port || 0
  return addr && p ? { addr, port: p } : {}
}

function nonce(n: bigint): Buffer {
  const b = Buffer.alloc(12)
  b.writeBigUInt64BE(n, 4)
  return b
}

function dial(address: string, port: number, ms = 4000): Promise<Socket | null> {
  return new Promise((resolve) => {
    const s = connect({ host: address, port })
    const fail = (): void => {
      s.destroy()
      resolve(null)
    }
    const timer = setTimeout(fail, ms)
    s.once('connect', () => {
      clearTimeout(timer)
      resolve(s)
    })
    s.once('error', () => {
      clearTimeout(timer)
      fail()
    })
  })
}

/** The sync's line, and what pictures moved: "received /a; 2 pictures received, 1 sent". */
/** The API keys a sync brought, said after the rest: never which ones. */
function withKeys(line: string, got: number, sent = 0): string {
  if (!got && !sent) return line
  const n = (k: number): string => `${k} API ${k === 1 ? 'key' : 'keys'}`
  const what = [got ? `${n(got)} received` : '', sent ? `${got ? sent : n(sent)} sent` : ''].filter(Boolean).join(', ')
  return line === NOTHING_NEW ? what : `${line}; ${what}`
}

/**
 * The API keys, while this device shares them (@shared/keysync): both ways,
 * over the sealed connection only, between devices that proved the pairing.
 */
export interface LanKeys {
  set(): KeySet
  take(set: KeySet): void
  hash(key: string): string
  /** A key of the right shape for a provider here that takes keys. */
  valid(provider: string, key: string): boolean
}

function withPictures(line: string, moved: { got: number; sent: number } | null): string {
  if (!moved || (!moved.got && !moved.sent)) return line
  const n = (k: number): string => `${k} ${k === 1 ? 'picture' : 'pictures'}`
  const what = [moved.got ? `${n(moved.got)} received` : '', moved.sent ? `${moved.got ? moved.sent : n(moved.sent)} sent` : ''].filter(Boolean).join(', ')
  return line === NOTHING_NEW ? what : `${line}; ${what}`
}

/* ================================================================ the store */

/** What a picture says about itself: as main/gallery.ts keeps it. */
export interface PictureFacts {
  prompt: string
  model?: string
  addedAt: number
  name: string
}

/** The gallery, as the sync sees it (main/gallery.ts). */
export interface LanPictures {
  /** Every picture kept, and every one deleted. */
  syncList(): { ids: string[]; gone: string[] }
  read(id: string): { facts: PictureFacts; bytes: Buffer } | null
  take(id: string, facts: PictureFacts, bytes: Buffer): boolean
  forget(ids: string[]): number
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && PICTURE_ID.test(x)) : [])

/** What came over the wire about a picture, made safe to keep and to name a download after. */
export function readFacts(raw: unknown): PictureFacts | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const at = Number(o.addedAt)
  let name = (typeof o.name === 'string' ? o.name : '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/^\.+/, '').trim().slice(0, 120)
  if (!/\.(jpe?g|png|webp)$/i.test(name)) name = 'picture.jpg'
  return {
    prompt: typeof o.prompt === 'string' ? o.prompt.slice(0, 4000) : '',
    model: typeof o.model === 'string' && o.model ? o.model.slice(0, 200) : undefined,
    addedAt: Number.isFinite(at) && at > 0 ? at : Date.now(),
    name
  }
}

export interface LanStore {
  syncView(also?: ReadonlySet<string>): Record<string, { text: string; hash: string; at: number }>
  /** `from`: what this device calls the one it came from. */
  put(name: string, text: string, from?: string): boolean
  drop(name: string): boolean
}

/**
 * Things the store carries that are merged rather than replaced: the
 * settings, setting by setting (@shared/settingsync), and memory, line by
 * line (@shared/memorysync). Both sides end with the merge of the two, in
 * the same sync.
 */
const MERGED = new Set(['@settings', '@memory'])

/** How many devices one network holds: an introduction past it is ignored. */
const MAX_PEERS = 32
const ID = /^[0-9a-f]{32}$/
/** A name they give a device: one line, short. */
export function deviceName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f*`<>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

interface Peer {
  id: string
  name: string
  /** The pair secret, sealed by the system keychain where there is one. */
  secret: string
  /** Each skill's hash when these two last agreed; null, agreed deleted. */
  base: Record<string, string | null>
  /** Each side's fingerprint then: a change on either means a sync is due. */
  agreed?: { mine: string; theirs: string }
  addr?: string
  port?: number
  /** ms: the last sync that went through. */
  synced?: number
  /** ms: when this pairing was made, by a code or an introduction. Of two, the newer stands. */
  at?: number
  /** The device that introduced it, by id (its name then, for one since forgotten); none for a pairing with a code. */
  via?: string
  viaId?: string
  /** Which build it said it runs, at the last sync (@shared/build). */
  build?: Build
}

/**
 * An introduction this device is making: the two devices and the secret
 * they will share. Kept until each of them has been handed it.
 */
interface Intro {
  a: string
  b: string
  /** Sealed, like a peer's. */
  secret: string
  at: number
  told: string[]
}

interface State {
  id: string
  peers: Peer[]
  /** Devices taken out of the network, by id: when. A pairing older than that goes, everywhere. */
  gone: Record<string, number>
  /** What they call each device, this one included, by id. The newest rename wins everywhere. */
  names: Record<string, { text: string; at: number }>
  intros: Intro[]
}

/** What one device tells another about its network: never a secret. */
interface Roster {
  peers: Array<{ id: string; name: string; at: number }>
  gone: Record<string, number>
  names: Record<string, { text: string; at: number }>
}

/** One introduction as it is handed over, on the sealed connection. */
interface Meet {
  id: string
  name: string
  at: number
  secret: string
  addr?: string
  port?: number
}

export interface LanOptions {
  /** Where lan-sync.json is kept. */
  dir: string
  store: LanStore
  /** What the other device calls this one: its host name. */
  name: string
  log: (line: string) => void
  /** Skills here changed because of another device. */
  changed: () => void
  /** Something worth showing them that they did not just ask for: "Paired with X." */
  note?: (text: string) => void
  /** The pair secret, for the disk; null when it cannot be protected. */
  seal?: (secret: string) => string | null
  open?: (sealed: string) => string | null
  port?: number
  udpPort?: number
  /** Where announcements go; the local broadcast addresses by default. */
  targets?: () => Array<{ address: string; port: number }>
  /** Shorter waits, for the check. */
  quick?: boolean
  /** Which build this device runs, told to each device it syncs with. */
  build?: () => Build | null
  /**
   * Another device asked this one to update itself ("also allow us to sync
   * versions"). Run after the sync it came in on has finished, because an
   * update can take minutes and ends in a restart.
   */
  update?: (from: string, want: Build | null) => void
  /** The gallery, while sharing it is on; null when it is off. */
  pictures?: () => LanPictures | null
  /** The API keys, while sharing them is on; null when it is off. */
  keys?: () => LanKeys | null
  /**
   * The end of this device's log, for a paired device that asks (`wumpy
   * --peer-log=<name>`): so a problem on one device can be looked at from
   * another. Only over a proved, sealed connection - never broadcast.
   */
  diagnostics?: () => string
}

/** The most of a log sent in one answer: well under MAX_LINE once sealed. */
const MAX_LOG = 200_000

export interface LanResult {
  ok: boolean
  message: string
  changed: boolean
  /** Which device, for a sync. */
  peer?: string
  /** Pictures that came here, and went there. */
  pictures?: { got: number; sent: number }
}

interface Heard {
  id: string
  name: string
  address: string
  port: number
  rev: string
  pairing: boolean
  looking: boolean
  at: number
}

export class LanSync {
  private st: State
  private tcp: Server | null = null
  private udp: Udp | null = null
  private tcpPort = 0
  private beat: ReturnType<typeof setInterval> | null = null
  private fast: ReturnType<typeof setInterval> | null = null
  private busy = false
  private pairing = false
  private showing: { code: string; until: number; fails: number } | null = null
  private looking: { code: string; until: number; done: (r: LanResult) => void } | null = null
  private heard = new Map<string, Heard>()
  private replied = new Map<string, number>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private tried = new Map<string, number>()
  private revCache: { at: number; rev: string } | null = null
  /** The last paired device that reached this one: proof the firewall lets them in. */
  private lastIn: { at: number; from: string } | null = null

  constructor(private readonly o: LanOptions) {
    this.st = this.load()
  }

  private get file(): string {
    return join(this.o.dir, 'lan-sync.json')
  }

  private load(): State {
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<State>
      const obj = <T>(v: unknown): T => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as T
      if (typeof s.id === 'string' && ID.test(s.id)) {
        return {
          id: s.id,
          peers: Array.isArray(s.peers) ? s.peers : [],
          gone: obj(s.gone),
          names: obj(s.names),
          intros: Array.isArray(s.intros) ? s.intros : []
        }
      }
    } catch {
      /* None yet. */
    }
    return { id: randomBytes(16).toString('hex'), peers: [], gone: {}, names: {}, intros: [] }
  }

  private save(): void {
    try {
      writeAtomic(this.file, JSON.stringify(this.st, null, 2))
    } catch (err) {
      this.o.log(`[skills] wifi: could not save the paired devices: ${(err as Error)?.message}`)
    }
  }

  private secretOf(p: Peer): string | null {
    return this.o.open ? this.o.open(p.secret) : p.secret
  }

  /** When a paired device last connected in to this one, from another machine. */
  reached(): { at: number; from: string } | null {
    return this.lastIn
  }

  get id(): string {
    return this.st.id
  }

  peers(): Array<{ id: string; name: string; host: string; synced?: number; here: boolean; via?: string; build?: Build }> {
    return this.st.peers.map((p) => ({
      id: p.id,
      name: this.nameOf(p.id, p.name),
      host: p.name,
      synced: p.synced,
      here: this.heardRecently(p.id),
      via: p.viaId ? this.nameOf(p.viaId, this.st.peers.find((v) => v.id === p.viaId)?.name ?? p.via ?? '') || undefined : p.via,
      ...(p.build ? { build: p.build } : {})
    }))
  }

  /** This device, as the network calls it. */
  me(): { id: string; name: string; host: string } {
    return { id: this.st.id, name: this.nameOf(this.st.id, this.o.name), host: this.o.name }
  }

  /** The name they gave a device, or the one it calls itself. */
  private nameOf(id: string, own: string): string {
    return this.st.names[id]?.text || own
  }

  /** A paired device by its id, or by what it is called; this device for "this". */
  private find(raw: string): { id: string; peer?: Peer } | null {
    const n = raw.trim().toLowerCase()
    if (!n) return null
    if (['this', 'me', 'this device', this.st.id].includes(n) || this.nameOf(this.st.id, this.o.name).toLowerCase() === n) return { id: this.st.id }
    const peer =
      this.st.peers.find((p) => p.id === n) ??
      this.st.peers.find((p) => this.nameOf(p.id, p.name).toLowerCase() === n) ??
      this.st.peers.find((p) => p.name.toLowerCase() === n)
    return peer ? { id: peer.id, peer } : null
  }

  /**
   * Gives a device a name of theirs - "Work laptop" - on every device in the
   * network, this one included. An empty name goes back to its own.
   */
  rename(which: string, to: string): { ok: boolean; name?: string; was?: string } {
    const hit = this.find(which)
    if (!hit) return { ok: false }
    const own = hit.peer?.name ?? this.o.name
    const was = this.nameOf(hit.id, own)
    const text = deviceName(to)
    this.st.names[hit.id] = { text, at: Date.now() }
    this.save()
    this.nudge()
    return { ok: true, name: text || own, was }
  }

  private heardRecently(id: string): boolean {
    const h = this.heard.get(id)
    return Boolean(h && Date.now() - h.at < 3 * 60_000)
  }

  /**
   * Takes one device out of the network, by name - on every device, not just
   * this one, or the others would only introduce it again - or, with no
   * name, takes this device out (forgets every pairing here). How many went.
   */
  unpair(name?: string): number {
    const before = this.st.peers.length
    if ((name ?? '').trim()) {
      const hit = this.find(name ?? '')
      if (!hit?.peer) return 0
      this.st.gone[hit.id] = Date.now()
      this.drop(hit.id)
    } else {
      this.st.peers = []
      this.st.intros = []
    }
    this.save()
    if (!this.st.peers.length) this.stop()
    else this.nudge()
    return before - this.st.peers.length
  }

  /** Forgets one device here, and every introduction it is part of. */
  private drop(id: string): void {
    this.st.peers = this.st.peers.filter((p) => p.id !== id)
    this.st.intros = this.st.intros.filter((i) => i.a !== id && i.b !== id)
    this.heard.delete(id)
  }

  /* -------------------------------------------------------- one network */

  private roster(): Roster {
    return {
      peers: this.st.peers.map((p) => ({ id: p.id, name: p.name, at: p.at ?? 0 })),
      gone: this.st.gone,
      names: this.st.names
    }
  }

  /**
   * What another device said about its network, taken in: the newer name for
   * each device, and the devices taken out - unless the pairing here is newer
   * than that, which is somebody pairing it again.
   */
  private hear(r: Msg): void {
    const now = Date.now()
    const fresh = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0 && at < now + 86_400_000
    let changed = false
    const names = (r.names && typeof r.names === 'object' ? r.names : {}) as Record<string, { text?: unknown; at?: unknown }>
    for (const [id, n] of Object.entries(names).slice(0, 2 * MAX_PEERS)) {
      if (!ID.test(id) || !n || !fresh(n.at)) continue
      const mine = this.st.names[id]
      if (mine && (mine.at > n.at || (mine.at === n.at && mine.text >= deviceName(n.text)))) continue
      this.st.names[id] = { text: deviceName(n.text), at: n.at }
      changed = true
    }
    const theirPeers = Array.isArray(r.peers) ? (r.peers as Array<{ id?: unknown; at?: unknown }>) : []
    const gone = (r.gone && typeof r.gone === 'object' ? r.gone : {}) as Record<string, unknown>
    for (const [id, at] of Object.entries(gone).slice(0, 8 * MAX_PEERS)) {
      if (!ID.test(id) || id === this.st.id || !fresh(at) || (this.st.gone[id] ?? 0) >= at) continue
      this.st.gone[id] = at
      changed = true
    }
    /* Paired again since it was taken out: it is back. */
    for (const p of theirPeers) {
      if (typeof p?.id === 'string' && fresh(p.at) && (this.st.gone[p.id] ?? Infinity) < p.at) {
        delete this.st.gone[p.id]
        changed = true
      }
    }
    for (const p of [...this.st.peers]) {
      const out = this.st.gone[p.id]
      if (out !== undefined && (p.at ?? 0) < out) {
        this.o.log(`[skills] wifi: ${this.nameOf(p.id, p.name)} was taken out of the network on another device`)
        this.drop(p.id)
        changed = true
      }
    }
    if (changed) {
      this.revCache = null
      this.save()
    }
  }

  /** The devices this one is paired with that `other` has not met, each with a secret for the two of them. */
  private meetsFor(other: Peer, theirs: Msg): { meets: Meet[]; intros: Intro[] } {
    const known = new Set((Array.isArray(theirs.peers) ? theirs.peers : []).map((p: { id?: unknown }) => String(p?.id)))
    const meets: Meet[] = []
    const intros: Intro[] = []
    let dirty = false
    /* Introductions it no longer needs - it met that device some other way - or that never finished in a month. */
    for (const i of this.st.intros) {
      const partner = i.a === other.id ? i.b : i.b === other.id ? i.a : null
      if (partner && known.has(partner) && !i.told.includes(other.id)) {
        i.told.push(other.id)
        dirty = true
      }
    }
    const month = Date.now() - 30 * 86_400_000
    const kept = this.st.intros.filter((i) => i.told.length < 2 && i.at > month)
    if (kept.length !== this.st.intros.length) {
      this.st.intros = kept
      dirty = true
    }
    for (const x of this.st.peers) {
      if (x.id === other.id || known.has(x.id) || known.size + meets.length >= MAX_PEERS) continue
      const [a, b] = [x.id, other.id].sort()
      let intro = this.st.intros.find((i) => i.a === a && i.b === b)
      if (!intro) {
        const raw = randomBytes(32).toString('base64')
        const sealed = this.o.seal ? this.o.seal(raw) : raw
        if (!sealed) continue
        intro = { a, b, secret: sealed, at: Date.now(), told: [] }
        this.st.intros.push(intro)
      }
      const secret = this.o.open ? this.o.open(intro.secret) : intro.secret
      if (!secret) continue
      meets.push({ id: x.id, name: x.name, at: intro.at, secret, ...(x.addr && x.port ? { addr: x.addr, port: x.port } : {}) })
      intros.push(intro)
      dirty = true
    }
    if (dirty) {
      this.revCache = null
      this.save()
    }
    return { meets, intros }
  }

  /** `other` has the introductions: once both sides have theirs, it is done with. */
  private told(other: Peer, intros: Intro[]): void {
    if (!intros.length) return
    for (const i of intros) if (!i.told.includes(other.id)) i.told.push(other.id)
    this.st.intros = this.st.intros.filter((i) => i.told.length < 2)
    this.revCache = null
    this.save()
  }

  /** Introductions from a paired device: now paired with those too. */
  private meet(list: unknown, via: Peer): void {
    const met: string[] = []
    let changed = false
    for (const raw of (Array.isArray(list) ? list : []).slice(0, MAX_PEERS) as Meet[]) {
      if (!raw || typeof raw.id !== 'string' || !ID.test(raw.id) || raw.id === this.st.id || raw.id === via.id) continue
      if (typeof raw.secret !== 'string' || raw.secret.length < 40 || typeof raw.at !== 'number' || !Number.isFinite(raw.at)) continue
      if ((this.st.gone[raw.id] ?? 0) >= raw.at) continue
      const have = this.st.peers.find((p) => p.id === raw.id)
      if (have && (have.at ?? 0) >= raw.at) continue
      if (!have && this.st.peers.length >= MAX_PEERS) continue
      const sealed = this.o.seal ? this.o.seal(raw.secret) : raw.secret
      if (!sealed) continue
      const name = String(raw.name ?? 'another device').slice(0, 60)
      const at = typeof raw.addr === 'string' && /^[\d.:a-f]{3,45}$/i.test(raw.addr) && Number(raw.port) > 0 ? { addr: raw.addr, port: Number(raw.port) } : {}
      const viaName = this.nameOf(via.id, via.name)
      changed = true
      if (have) Object.assign(have, { secret: sealed, at: raw.at, via: viaName, viaId: via.id, agreed: undefined }, have.addr ? {} : at)
      else {
        this.st.peers.push({ id: raw.id, name, secret: sealed, base: {}, at: raw.at, via: viaName, viaId: via.id, ...at })
        met.push(this.nameOf(raw.id, name))
      }
    }
    if (!changed) return
    this.revCache = null
    this.save()
    if (met.length) {
      const who = met.map((n) => `**${n}**`).join(', ')
      this.o.log(`[skills] wifi: introduced to ${met.join(', ')} by ${this.nameOf(via.id, via.name)}`)
      this.o.note?.(`Now paired with ${who} too, through **${this.nameOf(via.id, via.name)}**.`)
      /* Straight away, rather than at the next minute's announcement. */
      setTimeout(() => this.nudge(), this.o.quick ? 50 : 1500).unref?.()
    }
  }

  /* ------------------------------------------------------------ the network */

  get running(): boolean {
    return Boolean(this.udp)
  }

  async start(): Promise<void> {
    if (this.udp) return
    this.tcp = createServer((s) => void this.serve(new Wire(s)))
    this.tcpPort = await new Promise<number>((resolve) => {
      const server = this.tcp as Server
      const at = (port: number): void => {
        server.once('error', () => (port ? at(0) : resolve(0)))
        server.listen(port, () => {
          const a = server.address()
          resolve(typeof a === 'object' && a ? a.port : 0)
        })
      }
      at(this.o.port ?? LAN_PORT)
    })
    const udp = createSocket({ type: 'udp4', reuseAddr: true })
    udp.on('message', (buf, rinfo) => this.onAnnounce(buf, rinfo))
    udp.on('error', (err) => this.o.log(`[skills] wifi: ${err.message}`))
    await new Promise<void>((resolve) => {
      udp.once('error', () => resolve())
      udp.bind(this.o.udpPort ?? LAN_PORT, () => {
        try {
          udp.setBroadcast(true)
        } catch {
          /* Unicast still works. */
        }
        resolve()
      })
    })
    this.udp = udp
    this.beat = setInterval(() => this.announce(), this.o.quick ? 1000 : 60_000)
    this.beat.unref?.()
    this.announce()
    this.o.log(`[skills] wifi: listening on ${this.tcpPort}`)
  }

  stop(): void {
    if (this.beat) clearInterval(this.beat)
    if (this.fast) clearInterval(this.fast)
    this.beat = this.fast = null
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.tcp?.close()
    this.tcp = null
    try {
      this.udp?.close()
    } catch {
      /* Already closed. */
    }
    this.udp = null
  }

  /** The broadcast address of every network this device is on. */
  private targets(): Array<{ address: string; port: number }> {
    if (this.o.targets) return this.o.targets()
    const port = this.o.udpPort ?? LAN_PORT
    const out = new Set<string>(['255.255.255.255'])
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family !== 'IPv4' || a.internal) continue
        const ip = a.address.split('.').map(Number)
        const mask = a.netmask.split('.').map(Number)
        out.add(ip.map((b, i) => (b | (~mask[i] & 255)) & 255).join('.'))
      }
    }
    return [...out].map((address) => ({ address, port }))
  }

  /** A fingerprint of every skill here: it changes when any of them does. */
  rev(): string {
    const now = Date.now()
    if (this.revCache && now - this.revCache.at < 1500) return this.revCache.rev
    const view = this.o.store.syncView()
    /* The network too: a device paired, renamed or taken out is a reason for the others to come. */
    const net = JSON.stringify([
      this.st.peers.map((p) => `${p.id}:${p.at ?? 0}`).sort(),
      Object.entries(this.st.gone).sort(),
      Object.entries(this.st.names).sort(),
      this.st.intros.map((i) => `${i.a}${i.b}${i.told.join('')}`).sort()
    ])
    /* The gallery too, while it is shared: a picture kept or deleted is a reason to come. */
    const pics = this.o.pictures?.()?.syncList()
    const gallery = pics ? `${pics.ids.sort().join(',')}/${pics.gone.length}:${pics.gone.slice(-4).join(',')}` : ''
    /* The keys too: one added or dropped by hand is a reason to come. Hashes of hashes. */
    const k = this.o.keys?.()
    const keys = k ? keysFingerprint(k.set(), k.hash) : ''
    const line = `${Object.keys(view)
      .sort()
      .map((n) => `${n}:${view[n].hash}`)
      .join(',')}|${net}|${gallery}${keys ? `|${keys}` : ''}`
    const rev = createHash('sha256').update(line).digest('hex').slice(0, 16)
    this.revCache = { at: now, rev }
    return rev
  }

  private hello(extra: Record<string, unknown> = {}): Buffer {
    return Buffer.from(
      JSON.stringify({
        w: HELLO,
        id: this.st.id,
        name: this.me().name.slice(0, 60),
        port: this.tcpPort,
        rev: this.rev(),
        ...(this.showing && Date.now() < this.showing.until ? { pairing: true } : {}),
        ...(this.looking ? { looking: true } : {}),
        ...extra
      })
    )
  }

  /** Says it is here: to every network, and straight to each paired device's last address. */
  announce(): void {
    if (!this.udp) return
    const msg = this.hello()
    const to = this.targets()
    for (const p of this.st.peers) if (p.addr) to.push({ address: p.addr, port: this.o.udpPort ?? LAN_PORT })
    for (const t of to) this.udp.send(msg, t.port, t.address, () => undefined)
  }

  private onAnnounce(buf: Buffer, rinfo: RemoteInfo): void {
    let m: Record<string, unknown>
    try {
      m = JSON.parse(buf.toString('utf8')) as Record<string, unknown>
    } catch {
      return
    }
    if (m.w !== HELLO || typeof m.id !== 'string' || m.id === this.st.id || !ID.test(m.id)) return
    const h: Heard = {
      id: m.id,
      name: String(m.name ?? 'another device').slice(0, 60),
      address: rinfo.address,
      port: Number(m.port) || 0,
      rev: String(m.rev ?? ''),
      pairing: m.pairing === true,
      looking: m.looking === true,
      at: Date.now()
    }
    this.heard.set(h.id, h)
    /* Answered straight back, which a firewall lets in as a reply: so a device
       that blocks broadcasts still learns this one is here. */
    if (m.reply !== true && this.udp) {
      const last = this.replied.get(rinfo.address) ?? 0
      if (Date.now() - last > 1500) {
        this.replied.set(rinfo.address, Date.now())
        this.udp.send(this.hello({ reply: true }), rinfo.port, rinfo.address, () => undefined)
      }
    }
    const peer = this.st.peers.find((p) => p.id === h.id)
    if (peer) {
      if (peer.addr !== h.address || peer.port !== h.port) {
        peer.addr = h.address
        peer.port = h.port
        this.save()
      }
      if (h.port && (h.rev !== peer.agreed?.theirs || this.rev() !== peer.agreed?.mine)) this.soon(peer)
    }
    if (this.looking && h.pairing && h.port) void this.tryPair(h)
    /* The other way round, for when the one typing cannot be reached: the one
       showing the code calls it - but only after giving it time to call first. */
    if (this.showing && h.looking && h.port) {
      const first = this.tried.get(`seen:${h.id}`) ?? Date.now()
      this.tried.set(`seen:${h.id}`, first)
      if (Date.now() - first > (this.o.quick ? 300 : 4000)) void this.tryPair(h)
    }
  }

  /* -------------------------------------------------------------- pairing */

  /** Shows a code for the other device to type. */
  show(): { code: string; until: number } {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    this.showing = { code, until: Date.now() + CODE_MS, fails: 0 }
    this.quicken()
    return { code, until: this.showing.until }
  }

  /** Announces every two seconds while pairing, so the other device finds this one at once. */
  private quicken(): void {
    if (this.fast) clearInterval(this.fast)
    this.announce()
    this.fast = setInterval(
      () => {
        const live = (this.showing && Date.now() < this.showing.until) || this.looking
        if (!live) {
          if (this.fast) clearInterval(this.fast)
          this.fast = null
          this.showing = null
          return
        }
        this.announce()
      },
      this.o.quick ? 200 : 2000
    )
    this.fast.unref?.()
  }

  /** Finds the device showing `code` and pairs with it. */
  join(code: string): Promise<LanResult> {
    if (this.looking) this.looking.done({ ok: false, changed: false, message: 'Stopped: a new code was typed.' })
    return new Promise<LanResult>((resolve) => {
      const timer = setTimeout(
        () => finish({ ok: false, changed: false, message: 'No device showing that code on this Wi-Fi.' }),
        this.o.quick ? 6000 : LOOK_MS
      )
      const finish = (r: LanResult): void => {
        clearTimeout(timer)
        if (this.looking?.done === finish) this.looking = null
        resolve(r)
      }
      this.looking = { code, until: Date.now() + LOOK_MS, done: finish }
      this.quicken()
      /* Devices already heard showing a code: no need to wait for the next announcement. */
      for (const h of this.heard.values()) if (h.pairing && h.port && Date.now() - h.at < 10_000) void this.tryPair(h)
    })
  }

  private async tryPair(h: Heard): Promise<void> {
    const key = `pair:${h.id}`
    if (this.pairing || Date.now() - (this.tried.get(key) ?? 0) < (this.o.quick ? 500 : 3000)) return
    this.tried.set(key, Date.now())
    const sock = await dial(h.address, h.port)
    if (!sock) return
    await this.pairOver(new Wire(sock), true)
  }

  /**
   * One pairing exchange, from whichever end opened the connection. Only one
   * at a time: two at once could each finish with a different secret.
   */
  private async pairOver(wire: Wire, opened: boolean, first?: Msg): Promise<void> {
    if (this.pairing) {
      wire.send({ t: 'busy' })
      return wire.close()
    }
    const shows = Boolean(this.showing && Date.now() < this.showing.until)
    const code = shows ? this.showing?.code : this.looking?.code
    if (!code) {
      wire.send({ t: 'no' })
      return wire.close()
    }
    this.pairing = true
    try {
      const half = spakeStart(code, shows)
      const hello: Msg = { t: 'pair', id: this.st.id, name: this.me().name, port: this.tcpPort, shows, msg: hex(half.msg) }
      const theirs = opened ? await wire.ask(hello) : (first ?? null)
      if (!theirs || theirs.t !== 'pair' || typeof theirs.id !== 'string' || !/^[0-9a-f]{32}$/.test(theirs.id)) return
      /* One shows and one types: two showing (or two typing) is not a pair. */
      if (Boolean(theirs.shows) === shows) {
        if (!opened) wire.send({ t: 'no' })
        return
      }
      const ids = shows ? { shows: this.st.id, types: theirs.id } : { shows: theirs.id, types: this.st.id }
      let other: bigint
      try {
        other = BigInt(`0x${String(theirs.msg ?? '').slice(0, 600)}`)
      } catch {
        return
      }
      const k = spakeFinish(half, other, ids)
      if (!k) return
      const me = shows ? 'shows' : 'types'
      const them = shows ? 'types' : 'shows'
      const name = String(theirs.name ?? 'another device').slice(0, 60)
      /*
       * The answering side sends its half and its proof together; the opener
       * checks it, then sends its own; the answer keeps the pairing and says
       * so, and only then does the opener keep it.
       */
      if (opened) {
        if (!same(theirs.conf, mac(k, 'confirm', them))) return this.wrongCode(shows, wire)
        const done = await wire.ask({ t: 'conf', conf: mac(k, 'confirm', me) })
        if (done?.t !== 'ok') return
      } else {
        const back = await wire.ask({ ...hello, conf: mac(k, 'confirm', me) })
        if (!back || back.t !== 'conf' || !same(back.conf, mac(k, 'confirm', them))) return this.wrongCode(shows, wire)
      }
      const secret = mac(k, 'pair secret')
      const sealed = this.o.seal ? this.o.seal(secret) : secret
      if (!sealed) {
        this.o.log('[skills] wifi: paired, but the secret could not be protected, so it was not kept')
        return
      }
      const before = this.st.peers.find((p) => p.id === theirs.id)
      this.st.peers = this.st.peers.filter((p) => p.id !== theirs.id)
      /* Paired with a code: back in the network, if it had been taken out. */
      delete this.st.gone[theirs.id]
      /* Where it is, from this very connection: no waiting for its next announcement. */
      this.st.peers.push({ id: theirs.id, name, secret: sealed, base: before?.base ?? {}, at: Date.now(), ...where(wire, theirs.port, this.heard.get(theirs.id)) })
      this.revCache = null
      this.save()
      if (!opened) wire.send({ t: 'ok' })
      this.o.log(`[skills] wifi: paired with ${name}`)
      this.showing = null
      const looking = this.looking
      this.looking = null
      this.pairing = false
      wire.close()
      if (looking) {
        const peer = this.st.peers.find((p) => p.id === theirs.id) as Peer
        const r = await this.syncWith(peer)
        looking.done({ ok: true, changed: r.changed, message: `Paired with **${name}**${r.ok ? `: ${r.message}` : ''}.` })
      } else this.o.note?.(`Paired with **${name}**. Skills sync over Wi-Fi now.`)
    } finally {
      this.pairing = false
      wire.close()
    }
  }

  private wrongCode(shows: boolean, wire: Wire): void {
    wire.close()
    if (shows && this.showing) {
      this.showing.fails++
      this.o.log(`[skills] wifi: a wrong pairing code (${this.showing.fails} of ${MAX_FAILS})`)
      if (this.showing.fails >= MAX_FAILS) {
        this.showing = null
        this.o.note?.('Pairing code cancelled after 3 wrong tries. `/sync pair` for a new one.')
      }
    }
    if (!shows && this.looking) this.looking.done({ ok: false, changed: false, message: 'That code did not match.' })
  }

  /* -------------------------------------------------------------- syncing */

  /** Shortly: at once from the device with the lower id, a few seconds later from the other. */
  private soon(peer: Peer): void {
    if (this.timers.has(peer.id)) return
    const quick = this.o.quick
    const ms = this.st.id < peer.id ? (quick ? 50 : 500) : (quick ? 400 : 6000) + randomInt(0, quick ? 100 : 3000)
    const t = setTimeout(() => {
      this.timers.delete(peer.id)
      const h = this.heard.get(peer.id)
      if (h && h.rev === peer.agreed?.theirs && this.rev() === peer.agreed?.mine) return
      void this.syncWith(peer)
    }, ms)
    t.unref?.()
    this.timers.set(peer.id, t)
  }

  /** A skill here changed: say so now, so the others come for it. */
  nudge(): void {
    this.revCache = null
    if (!this.udp) return
    this.announce()
    for (const p of this.st.peers) if (p.addr && p.port) this.soon(p)
  }

  /** Whether `p` is still one of the paired devices (a sync may have taken it out). */
  private still(p: Peer): boolean {
    return this.st.peers.includes(p)
  }

  /** Every paired device that can be reached, now. */
  /**
   * Asks a paired device to update itself, in the course of a sync with it.
   * Only a device new enough to understand the request is asked; an older
   * one has to be updated by hand once, and the answer says so.
   */
  /** The end of a paired device's log (LanOptions.diagnostics), by its name. */
  async fetchLog(which: string): Promise<LanResult & { text?: string }> {
    const peer = this.st.peers.find((p) => p.id === which || this.nameOf(p.id, p.name).toLowerCase() === which.toLowerCase())
    if (!peer) return { ok: false, changed: false, message: `No paired device called “${which}”.` }
    for (let attempt = 0; ; attempt++) {
      for (let waited = 0; this.busy && waited < 20_000; waited += 250) await new Promise((r) => setTimeout(r, 250))
      this.fetched = null
      const r = await this.syncWith(peer, false, true)
      if (r.ok || !/busy/.test(r.message) || attempt >= 4) return { ...r, ...(this.fetched !== null ? { text: this.fetched } : {}) }
      await new Promise((res) => setTimeout(res, 1500 + attempt * 1000))
    }
  }
  private fetched: string | null = null

  async askUpdate(which: string): Promise<LanResult> {
    const peer = this.st.peers.find((p) => p.id === which || this.nameOf(p.id, p.name).toLowerCase() === which.toLowerCase())
    if (!peer) return { ok: false, changed: false, message: `No paired device called “${which}”.` }
    /*
     * "When I'm syncing and then I try to update the other device, sometimes
     * it doesn't work": a sync already running here, or there, answered
     * "busy, try again" and that was the end of it. A sync takes a second or
     * two, so this waits for it instead - up to 20 seconds - and tries again.
     */
    for (let attempt = 0; ; attempt++) {
      for (let waited = 0; this.busy && waited < 20_000; waited += 250) await new Promise((r) => setTimeout(r, 250))
      const r = await this.syncWith(peer, true)
      if (r.ok || !/busy/.test(r.message) || attempt >= 4) return r
      await new Promise((res) => setTimeout(res, 1500 + attempt * 1000))
    }
  }

  /** The newest build among this device and the ones it has heard from. */
  private newest(): Build | null {
    return newestBuild([this.o.build?.() ?? null, ...this.st.peers.map((p) => p.build)])
  }

  async syncAll(): Promise<LanResult[]> {
    const out: LanResult[] = []
    for (const p of [...this.st.peers]) if (this.still(p)) out.push(await this.syncWith(p))
    return out
  }

  private async syncWith(peer: Peer, askUpdate = false, wantLog = false): Promise<LanResult> {
    const fail = (why: string): LanResult => ({ ok: false, changed: false, message: why, peer: this.nameOf(peer.id, peer.name) })
    const h = this.heard.get(peer.id)
    const address = h?.address ?? peer.addr
    const port = h?.port ?? peer.port
    if (!address || !port) return fail('not found on this Wi-Fi')
    const secret = this.secretOf(peer)
    if (!secret) return fail('its pairing could not be read; pair again')
    if (this.busy) return fail('busy, try again')
    this.busy = true
    let wire: Wire | null = null
    try {
      const sock = await dial(address, port)
      if (!sock) return fail('not found on this Wi-Fi')
      wire = new Wire(sock)
      const n1 = randomBytes(16).toString('base64')
      const back = await wire.ask({ t: 'hello', id: this.st.id, port: this.tcpPort, n: n1 })
      if (!back || back.t !== 'hello' || back.id !== peer.id) return fail(back?.t === 'unknown' ? 'it no longer knows this device; pair again' : 'did not answer')
      const n2 = String(back.n ?? '')
      if (!same(back.proof, mac(secret, 'answer', n1, n2, peer.id, this.st.id))) return fail('could not prove it is the same device; pair again')
      wire.send({ t: 'proof', proof: mac(secret, 'open', n1, n2, this.st.id, peer.id) })
      wire.seal(Buffer.from(mac(secret, 'key', 'out', n1, n2), 'base64'), Buffer.from(mac(secret, 'key', 'back', n1, n2), 'base64'))
      const ready = await wire.next()
      if (ready?.t !== 'ready') return fail(ready?.t === 'busy' ? 'busy, try again' : 'did not answer')
      /* The network, first (a Wumpy from before there was one does not say `mesh`). */
      if (ready.mesh === 1) {
        const back = await wire.ask({ t: 'roster', ...this.roster() })
        if (back?.t !== 'roster') return fail('stopped answering')
        this.hear(back)
        if (!this.still(peer)) return fail('taken out of the network')
        this.meet(back.meet, peer)
        const mine = this.meetsFor(peer, back)
        if ((await wire.ask({ t: 'meet', meet: mine.meets }))?.ok === true) this.told(peer, mine.intros)
      }
      /* Which build each runs - only with a Wumpy that says it knows the
         word, since an older one ends the session at a message it has not
         heard of. And, when asked for, the request to update. */
      let updateAsked: boolean | null = null
      if (ready.ver === 1) {
        const back = await wire.ask({ t: 'build', build: this.o.build?.() ?? null })
        if (back?.t !== 'build') return fail('stopped answering')
        const theirs = readBuild(back.build)
        if (theirs) peer.build = theirs
        /* With the build to reach: the newest this device knows of, so the other
           one keeps at it until it has that, not until one check says no. */
        if (askUpdate) updateAsked = (await wire.ask({ t: 'update', want: this.newest() }))?.ok === true
      }
      /* Its log, when asked for - only from a Wumpy that says it knows the word. */
      if (wantLog) {
        if (ready.diag !== 1) return fail('it runs a Wumpy too old to send its log; update it first')
        const back = await wire.ask({ t: 'diag' })
        if (back?.t !== 'diag') return fail('stopped answering')
        this.fetched = typeof back.text === 'string' ? back.text : ''
      }
      if (askUpdate && updateAsked !== true) {
        return fail(
          updateAsked === null
            ? 'it runs a Wumpy too old to be asked; update it once on the device itself'
            : 'it would not take the request'
        )
      }

      const base = { ...peer.base }
      const first = this.o.store.syncView(new Set(Object.keys(base)))
      const theirs = await wire.ask({ t: 'view', also: [...new Set([...Object.keys(first), ...Object.keys(base)])] })
      const remote = (theirs?.view ?? {}) as Record<string, { hash: string; at: number }>
      if (theirs?.t !== 'view') return fail('stopped answering')
      const view = this.o.store.syncView(new Set([...Object.keys(base), ...Object.keys(remote)]))
      const local = Object.fromEntries(Object.entries(view).map(([n, v]) => [n, { hash: v.hash, at: v.at }]))
      const steps = plan(local, remote, base)
      let changed = false
      for (const [name, step] of Object.entries(steps)) {
        if (MERGED.has(name) && step !== 'same') {
          /* Both ways in one go: theirs merged into this one, then the merge back to them. */
          if (remote[name]) {
            const got = await wire.ask({ t: 'get', name })
            const text = typeof got?.text === 'string' ? got.text : ''
            if (text && fits(name, text) && this.o.store.put(name, text, this.nameOf(peer.id, peer.name))) {
              changed ||= this.o.store.syncView(new Set([name]))[name]?.hash !== local[name]?.hash
            }
          }
          const merged = this.o.store.syncView(new Set([name]))[name]
          if (merged && merged.hash !== remote[name]?.hash) await wire.ask({ t: 'put', name, text: merged.text })
          base[name] = merged?.hash ?? null
          continue
        }
        if (step === 'same') base[name] = local[name]?.hash ?? null
        else if (step === 'upload') {
          if ((await wire.ask({ t: 'put', name, text: view[name].text }))?.ok === true) base[name] = local[name].hash
        } else if (step === 'deleteRemote') {
          if ((await wire.ask({ t: 'drop', name }))?.ok === true) base[name] = null
        } else if (step === 'download') {
          const got = await wire.ask({ t: 'get', name })
          const text = typeof got?.text === 'string' ? got.text : ''
          if (text && fits(name, text) && this.o.store.put(name, text, this.nameOf(peer.id, peer.name))) {
            base[name] = remote[name].hash
            changed = true
          }
        } else if (step === 'deleteLocal') {
          if (this.o.store.drop(name)) {
            base[name] = null
            changed = true
          }
        }
      }
      /* The pictures, with a Wumpy that knows the word. */
      const pics = ready.pics === 1 ? (this.o.pictures?.() ?? null) : null
      const moved = pics ? await this.swapPictures(wire, pics) : null
      if (pics && !moved) return fail('stopped answering')
      /* The keys, with a Wumpy that knows the word and while both share them. */
      const k = ready.keys === 1 ? (this.o.keys?.() ?? null) : null
      let keysIn = 0
      let keysOut = 0
      if (k) {
        const mine = k.set()
        const back = await wire.ask({ t: 'keys', set: mine })
        if (back?.t !== 'keys') return fail('stopped answering')
        const theirs = readKeySet(back.set)
        /* How many it took from this one, as it counted them. */
        keysOut = Math.max(0, Math.min(999, Math.floor(Number(back.got) || 0)))
        const merged = mergeKeySets(mine, theirs, k.hash, k.valid)
        if (merged.added || merged.removed || JSON.stringify(merged.set.marks) !== JSON.stringify(k.set().marks)) k.take(merged.set)
        keysIn = merged.added
        if (merged.added || merged.removed) {
          this.o.log(`[skills] wifi sync with ${this.nameOf(peer.id, peer.name)}: keys ${merged.added} in, ${merged.removed} removed (dropped there)`)
        }
      }
      this.revCache = null
      const mine = this.rev()
      const done = await wire.ask({ t: 'done', base, rev: mine })
      if (done?.t !== 'done') return fail('stopped before the end; it will finish next time')
      peer.base = base
      peer.agreed = { mine, theirs: String(done.rev ?? '') }
      peer.synced = Date.now()
      peer.addr = address
      peer.port = port
      this.save()
      if (changed) this.o.changed()
      const line = withKeys(withPictures(summary(steps).line, moved), keysIn, keysOut)
      this.o.log(`[skills] wifi sync with ${this.nameOf(peer.id, peer.name)}: ${line}${askUpdate ? '; asked it to update' : ''}`)
      return {
        ok: true,
        changed,
        pictures: moved ?? undefined,
        message: askUpdate ? `Asked **${this.nameOf(peer.id, peer.name)}** to update itself. It restarts on its own once it has the newest build, waiting for it if it is not out yet.` : line,
        peer: this.nameOf(peer.id, peer.name)
      }
    } catch (err) {
      return fail(String((err as Error)?.message ?? err).slice(0, 120))
    } finally {
      wire?.close()
      this.busy = false
    }
  }

  /**
   * The gallery, both ways: each side's deletions first, then every picture
   * one has that the other neither has nor deleted. Null when it stopped
   * answering part way; what had arrived by then is kept.
   */
  private async swapPictures(wire: Wire, pics: LanPictures): Promise<{ got: number; sent: number } | null> {
    const mine = pics.syncList()
    const back = await wire.ask({ t: 'pics', ids: mine.ids, gone: mine.gone })
    if (back?.t !== 'pics') return null
    const theirIds = strings(back.ids)
    const theirGone = strings(back.gone)
    pics.forget(theirGone)
    const now = pics.syncList()
    const here = new Set([...now.ids, ...now.gone])
    let got = 0
    let sent = 0
    for (const id of theirIds) {
      if (here.has(id)) continue
      const p = await this.fetchPicture(wire, id)
      if (p === undefined) return null
      if (p && pics.take(id, p.facts, p.bytes)) got++
    }
    const there = new Set([...theirIds, ...theirGone])
    for (const id of now.ids) {
      if (there.has(id)) continue
      const p = pics.read(id)
      if (!p || p.bytes.length > MAX_PICTURE) continue
      for (let at = 0; at < p.bytes.length; at += PIECE) {
        const r = await wire.ask({
          t: 'picput',
          id,
          at,
          size: p.bytes.length,
          ...(at === 0 ? { facts: p.facts } : {}),
          data: p.bytes.subarray(at, at + PIECE).toString('base64')
        })
        if (!r) return null
        if (r.ok !== true) break
        if (r.done === true) sent++
      }
    }
    return { got, sent }
  }

  /** One picture, piece by piece. Undefined: the other device stopped answering. Null: it was not one to keep. */
  private async fetchPicture(wire: Wire, id: string): Promise<{ facts: PictureFacts; bytes: Buffer } | null | undefined> {
    const parts: Buffer[] = []
    let size = 0
    let facts: PictureFacts | null = null
    for (let at = 0; ; ) {
      const r = await wire.ask({ t: 'pic', id, at })
      if (r?.t !== 'piece') return undefined
      if (at === 0) {
        size = Number(r.size)
        facts = readFacts(r.facts)
        if (!facts || !(size > 0 && size <= MAX_PICTURE)) return null
      }
      const b = Buffer.from(typeof r.data === 'string' ? r.data : '', 'base64')
      if (!b.length || Number(r.size) !== size) return null
      parts.push(b)
      at += b.length
      if (at >= size) return at === size && facts ? { facts, bytes: Buffer.concat(parts) } : null
    }
  }

  /** A connection from another device: a pairing, or a paired device come to sync. */
  private async serve(wire: Wire): Promise<void> {
    const first = await wire.next()
    if (!first) return wire.close()
    if (first.t === 'pair') return this.pairOver(wire, false, first)
    if (first.t !== 'hello') return wire.close()
    const peer = this.st.peers.find((p) => p.id === first.id)
    const secret = peer ? this.secretOf(peer) : null
    if (!peer || !secret) {
      wire.send({ t: 'unknown' })
      return wire.close()
    }
    const n1 = String(first.n ?? '')
    const n2 = randomBytes(16).toString('base64')
    const proof = await wire.ask({ t: 'hello', id: this.st.id, n: n2, proof: mac(secret, 'answer', n1, n2, this.st.id, peer.id) })
    if (!proof || !same(proof.proof, mac(secret, 'open', n1, n2, peer.id, this.st.id))) return wire.close()
    /* Proved: so this is where it is now - and that it could get here at all. */
    Object.assign(peer, where(wire, first.port, this.heard.get(peer.id)))
    if (!/^(127\.|::1$|::ffff:127\.)/.test(wire.sock.remoteAddress ?? '')) this.lastIn = { at: Date.now(), from: this.nameOf(peer.id, peer.name) }
    wire.seal(Buffer.from(mac(secret, 'key', 'back', n1, n2), 'base64'), Buffer.from(mac(secret, 'key', 'out', n1, n2), 'base64'))
    if (this.busy) {
      wire.send({ t: 'busy' })
      return wire.close()
    }
    this.busy = true
    let changed = false
    let sent: Intro[] = []
    let updateFor: string | null = null
    let updateWant: Build | null = null
    const pics = this.o.pictures?.() ?? null
    const keys = this.o.keys?.() ?? null
    let keysIn = 0
    /* The picture being sent in pieces, read once; and the one coming in. */
    let sending = null as { id: string; facts: PictureFacts; bytes: Buffer } | null
    let coming = null as { id: string; facts: PictureFacts; size: number; parts: Buffer[]; got: number } | null
    let picsIn = 0
    try {
      /* ver: 1 - this one knows `build` and `update`. pics: 1 - and pictures.
         (Not ver: 2: a Wumpy that knows only 1 checks for exactly 1.) */
      /* keys: 1 - and API keys, while this one shares them. */
      /* diag: 1 - and its log, to a paired device that asks (LanOptions.diagnostics). */
      wire.send({ t: 'ready', mesh: 1, ver: 1, ...(pics ? { pics: 1 } : {}), ...(keys ? { keys: 1 } : {}), ...(this.o.diagnostics ? { diag: 1 } : {}) })
      for (;;) {
        const m = await wire.next()
        if (!m) return
        const name = typeof m.name === 'string' ? m.name : ''
        if (m.t === 'roster') {
          const mine = this.roster()
          this.hear(m)
          if (!this.still(peer)) return
          const out = this.meetsFor(peer, m)
          sent = out.intros
          wire.send({ t: 'roster', ...mine, meet: out.meets })
        } else if (m.t === 'meet') {
          /* Its answer to this one's roster: so it has those introductions. */
          this.told(peer, sent)
          this.meet(m.meet, peer)
          wire.send({ t: 'ok', ok: true })
        } else if (m.t === 'diag' && this.o.diagnostics) {
          let text = ''
          try {
            text = this.o.diagnostics().slice(-MAX_LOG)
          } catch {
            /* Unreadable: said as empty, the session goes on. */
          }
          this.o.log(`[skills] sent this device's log to ${this.nameOf(peer.id, peer.name)}, which asked for it`)
          wire.send({ t: 'diag', text })
        } else if (m.t === 'build') {
          const theirs = readBuild(m.build)
          if (theirs) peer.build = theirs
          wire.send({ t: 'build', build: this.o.build?.() ?? null })
        } else if (m.t === 'update') {
          /* Taken, and done once this session is over: see LanOptions.update. */
          updateFor = this.o.update ? this.nameOf(peer.id, peer.name) : null
          updateWant = readBuild(m.want)
          wire.send({ t: 'ok', ok: updateFor !== null })
        } else if (m.t === 'view') {
          const also = new Set(Array.isArray(m.also) ? m.also.map(String) : [])
          const v = this.o.store.syncView(also)
          wire.send({ t: 'view', view: Object.fromEntries(Object.entries(v).map(([n, x]) => [n, { hash: x.hash, at: x.at }])) })
        } else if (m.t === 'get') {
          wire.send({ t: 'text', text: this.o.store.syncView(new Set([name]))[name]?.text ?? '' })
        } else if (m.t === 'put') {
          const text = typeof m.text === 'string' ? m.text : ''
          const ok = Boolean(text && fits(name, text) && this.o.store.put(name, text, this.nameOf(peer.id, peer.name)))
          changed ||= ok
          wire.send({ t: 'ok', ok })
        } else if (m.t === 'drop') {
          const ok = this.o.store.drop(name)
          changed ||= ok
          wire.send({ t: 'ok', ok })
        } else if (m.t === 'keys' && keys) {
          /* Both merged here, kept, and the result sent back for it to keep too. */
          const mine = keys.set()
          const merged = mergeKeySets(mine, readKeySet(m.set), keys.hash, keys.valid)
          if (merged.added || merged.removed || JSON.stringify(merged.set.marks) !== JSON.stringify(mine.marks)) keys.take(merged.set)
          keysIn = merged.added
          wire.send({ t: 'keys', set: merged.set, got: merged.added })
        } else if (m.t === 'pics' && pics) {
          /* What it has and has deleted: its deletions first, then what is here now. */
          pics.forget(strings(m.gone))
          const mine = pics.syncList()
          wire.send({ t: 'pics', ids: mine.ids, gone: mine.gone })
        } else if (m.t === 'pic' && pics) {
          const id = String(m.id ?? '')
          if (sending?.id !== id) {
            const r = PICTURE_ID.test(id) ? pics.read(id) : null
            sending = r ? { id, ...r } : null
          }
          const at = Math.max(0, Math.floor(Number(m.at) || 0))
          if (!sending) wire.send({ t: 'piece', size: 0 })
          else
            wire.send({
              t: 'piece',
              size: sending.bytes.length,
              ...(at === 0 ? { facts: sending.facts } : {}),
              data: sending.bytes.subarray(at, at + PIECE).toString('base64')
            })
        } else if (m.t === 'picput' && pics) {
          const id = String(m.id ?? '')
          const at = Number(m.at)
          const size = Number(m.size)
          const data = Buffer.from(typeof m.data === 'string' ? m.data : '', 'base64')
          if (at === 0) {
            const facts = readFacts(m.facts)
            coming = PICTURE_ID.test(id) && facts && size > 0 && size <= MAX_PICTURE ? { id, facts, size, parts: [], got: 0 } : null
          }
          if (!coming || coming.id !== id || at !== coming.got || !data.length || coming.got + data.length > coming.size) {
            coming = null
            wire.send({ t: 'ok', ok: false })
            continue
          }
          coming.parts.push(data)
          coming.got += data.length
          if (coming.got < coming.size) {
            wire.send({ t: 'ok', ok: true })
            continue
          }
          const took = pics.take(coming.id, coming.facts, Buffer.concat(coming.parts))
          if (took) picsIn++
          coming = null
          wire.send({ t: 'ok', ok: true, done: took })
        } else if (m.t === 'done') {
          const base = (m.base && typeof m.base === 'object' ? m.base : {}) as Record<string, string | null>
          this.revCache = null
          const mine = this.rev()
          peer.base = base
          peer.agreed = { mine, theirs: String(m.rev ?? '') }
          peer.synced = Date.now()
          this.save()
          wire.send({ t: 'done', rev: mine })
          this.o.log(`[skills] wifi sync from ${this.nameOf(peer.id, peer.name)}${changed ? ': skills changed' : ''}${picsIn ? `; ${picsIn} ${picsIn === 1 ? 'picture' : 'pictures'} came` : ''}${keysIn ? `; ${keysIn} API ${keysIn === 1 ? 'key' : 'keys'} came` : ''}`)
          return
        } else return
      }
    } finally {
      this.busy = false
      wire.close()
      if (changed) this.o.changed()
      if (updateFor !== null) {
        this.o.log(`[skills] ${updateFor} asked this device to update`)
        const from = updateFor
        const want = updateWant
        setTimeout(() => this.o.update?.(from, want), 300)
      }
    }
  }
}
