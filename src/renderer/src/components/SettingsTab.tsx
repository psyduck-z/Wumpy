import { useCallback, useEffect, useRef, useState } from 'react'
import type { ApprovalMode, Dock, SyncInfo, VoiceprintState, WumpySettings } from '@shared/types'
import { IMAGE_STYLES, STYLE_MAX, cleanStyle } from '@shared/style'
import { MAX_CONTEXT_CHARS } from '@shared/memory'
import { DEFAULT_ENGINE, SEARCH_ENGINES, isSearchEngine } from '@shared/links'
import { APP_WINDOW, ON_LINUX } from '../appwindow'
import { DOCK_CYCLE } from './Header'
import { RANK_EVERY_CHOICES, everyMsOf, everyWords } from '@shared/ranking'
import { buildWords, isBehind, newestBuild } from '@shared/build'

/**
 * Settings, to click: "in settings you can see the devices you're paired
 * with, etc." The same things the commands change - each row's title says
 * which, for anybody who would rather type it - and sync first, because it
 * is the one that has things in it (devices) rather than a switch.
 */

/** Markdown out of a one-line note from main: these are shown as plain text here. */
const plain = (s: string): string => s.replace(/\*\*|`/g, '')

function ago(at?: number): string {
  if (!at) return 'not synced yet'
  const min = Math.round((Date.now() - at) / 60_000)
  if (min < 1) return 'synced just now'
  if (min < 60) return `synced ${min} min ago`
  const h = Math.round(min / 60)
  return h < 48 ? `synced ${h} h ago` : `synced ${Math.round(h / 24)} days ago`
}

function Toggle({ on, onChange, label }: { on: boolean; onChange(next: boolean): void; label: string }): React.JSX.Element {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'is-on' : ''}`} onClick={() => onChange(!on)}>
      <i aria-hidden="true" />
    </button>
  )
}

/**
 * Which browser links open in, and the sites that have their own.
 *
 * "Let me choose the specific browser, because some links only work in
 * those browsers." The sites list is the answer to the reason: each one was
 * chosen from a link card's browser picker, or with /browser.
 */
function LinkBrowsers({ settings, onPatch }: { settings: WumpySettings; onPatch(p: Partial<WumpySettings>): unknown }): React.JSX.Element {
  const [list, setList] = useState<Array<{ id: string; name: string }>>([])
  useEffect(() => {
    let live = true
    void window.wumpy.links.browsers(true).then((l) => live && setList(l)).catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const nameOf = (id: string): string => (id === 'system' ? 'the default browser' : (list.find((b) => b.id === id)?.name ?? `${id} (not on this computer)`))
  const sites = Object.entries(settings.siteBrowsers ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const chosen = settings.linkBrowser ?? ''
  return (
    <>
      <Row
        what="Links open in"
        sub={chosen && !list.some((b) => b.id === chosen) && list.length ? `${chosen} is not on this computer: the default browser opens them here` : undefined}
        cmd="/browser"
      >
        <select className="field" value={chosen} onChange={(e) => void onPatch({ linkBrowser: e.target.value })}>
          <option value="">Default browser</option>
          {list.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
          {chosen && !list.some((b) => b.id === chosen) && <option value={chosen}>{chosen}</option>}
        </select>
      </Row>
      {sites.map(([site, id]) => (
        <Row key={site} what={site} sub={`opens in ${nameOf(id)}`}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const next = { ...(settings.siteBrowsers ?? {}) }
              delete next[site]
              void onPatch({ siteBrowsers: next })
            }}
          >
            Forget
          </button>
        </Row>
      ))}
    </>
  )
}

function Row({
  what,
  sub,
  cmd,
  children
}: {
  what: string
  sub?: string
  /** The command that does the same, shown on hover. */
  cmd?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="set-row" title={cmd ? `Also: ${cmd}` : undefined}>
      <div className="set-label">
        <span>{what}</span>
        {sub && <span className="set-sub">{sub}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

const APPROVALS: Array<{ id: ApprovalMode; label: string; sub: string }> = [
  { id: 'manual', label: 'Ask', sub: 'every command waits for you' },
  { id: 'auto', label: 'Auto', sub: 'read-only runs itself, changes ask' },
  { id: 'all', label: 'Accept all', sub: 'everything runs, nothing asks' }
]

export function SettingsTab({
  settings,
  model,
  pool,
  pinned,
  syncTick,
  onPatch,
  onApproval,
  onPin,
  onDock,
  onModel,
  onCommand,
  onCalibrate,
  onSkillsChanged
}: {
  settings: WumpySettings
  model: string
  pool: { keys: number; ready: number } | null
  pinned: boolean
  /** Bumped when main says something changed about sync ("Paired with ..."). */
  syncTick: number
  onPatch(p: Partial<WumpySettings>): Promise<unknown>
  onApproval(mode: ApprovalMode): void
  onPin(next: boolean): void
  onDock(d: Dock): void
  onModel(): void
  /** Runs a command on the Chat tab, for the few that are a conversation (keys). */
  onCommand(cmd: string): void
  onCalibrate(): void
  onSkillsChanged(): void
}): React.JSX.Element {
  const [sync, setSync] = useState<SyncInfo | null>(null)
  const [print, setPrint] = useState<VoiceprintState | null>(null)
  const [code, setCode] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  /** The device being renamed (this one's id for this device), and the name being typed. */
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null)
  /*
   * "Add an "Are you sure" button when removing paired devices." Unpairing
   * takes a device out of the network on every device at once, and was one
   * click on a quiet button next to Rename. Now that click asks, in the row
   * itself - not a window.confirm, which would freeze the panel - and only
   * the second, red button does it.
   */
  const [confirming, setConfirming] = useState<string | null>(null)

  const refresh = useCallback(() => {
    void window.wumpy.skills.syncInfo().then(setSync).catch(() => undefined)
  }, [])
  useEffect(() => {
    refresh()
    void window.wumpy.voice.print().then(setPrint).catch(() => undefined)
    /* "Here" and "synced 2 min ago" go stale; so does a code once it is used. */
    const timer = setInterval(refresh, 10_000)
    return () => clearInterval(timer)
  }, [refresh])
  useEffect(() => {
    if (syncTick) {
      setShown(null)
      refresh()
    }
  }, [syncTick, refresh])

  /* Which build is newest across the network, and what the Sync row says. */
  const newest = newestBuild([sync?.me.build, ...(sync?.peers ?? []).map((p) => p.build)])
  const behind = (sync?.peers ?? []).filter((p) => isBehind(p.build, newest)).map((p) => p.name)
  if (isBehind(sync?.me.build, newest)) behind.unshift('this device')
  const unknown = (sync?.peers ?? []).filter((p) => !p.build).map((p) => p.name)
  const syncSub = [
    `both ways, newest change winning: sends what changed here and gets what changed there - skills${settings.shareSettings ?? true ? ', settings' : ''}${settings.shareGallery ?? true ? ', pictures' : ''}${settings.shareKeys ?? true ? ', API keys' : ''}${settings.shareMemory ?? true ? ', memory' : ''}${settings.shareVoice ? ' and your voice' : ''}, with every device above${sync?.github.on && sync.github.token ? ' and GitHub' : ''}`,
    behind.length
      ? `${behind.join(', ')} ${behind.length === 1 ? 'is' : 'are'} behind - Update brings ${behind.length === 1 ? 'it' : 'them'} to ${buildWords(newest)}`
      : sync?.peers.length && !unknown.length
        ? 'all on the same version'
        : '',
    unknown.length ? `${unknown.join(', ')} ${unknown.length === 1 ? 'needs' : 'need'} one update by hand before ${unknown.length === 1 ? 'it says' : 'they say'} its version` : ''
  ]
    .filter(Boolean)
    .join('. ')

  const run = async (what: string, req: Parameters<typeof window.wumpy.skills.sync>[0]): Promise<string | null> => {
    setWorking(what)
    try {
      const r = await window.wumpy.skills.sync(req)
      setSaid({ text: plain(r.message), bad: !r.ok })
      if (r.changed) onSkillsChanged()
      return r.ok ? r.message : null
    } catch {
      setSaid({ text: 'That did not work.', bad: true })
      return null
    } finally {
      setWorking(null)
      refresh()
    }
  }

  /* "Make sure that you allow Wumpy through the firewall": checked now, or opened. */
  const checkWall = async (allow: boolean): Promise<void> => {
    setWorking(allow ? 'allow' : 'check')
    try {
      const v = await window.wumpy.skills.firewall({ allow })
      setSync((prev) => (prev ? { ...prev, firewall: { ...v, reached: prev.firewall.reached } } : prev))
      if (allow) setSaid({ text: v.why, bad: !(v.state === 'open' || v.state === 'off') })
    } finally {
      setWorking(null)
    }
  }

  const showCode = async (): Promise<void> => {
    setSaid(null)
    const m = await run('show', { action: 'pair' })
    const digits = m ? /(\d{6})/.exec(m)?.[1] : undefined
    if (digits) {
      setShown(`${digits.slice(0, 3)} ${digits.slice(3)}`)
      /* The code itself is the message; the line under it would repeat it. */
      setSaid(/Firewall/.test(m ?? '') ? { text: 'Firewall left closed: the other device may not find this one.', bad: true } : null)
    }
  }

  /* "Rename the devices I'm paired with ... my work laptop, my personal laptop." */
  const saveName = async (): Promise<void> => {
    if (!naming) return
    const { id, text } = naming
    setNaming(null)
    await run('rename', { action: 'rename', arg: id, to: text })
  }
  const nameField = (id: string, label: string): React.JSX.Element => (
    <>
      <input
        className="field"
        autoFocus
        aria-label={`New name for ${label}`}
        placeholder={label}
        maxLength={40}
        value={naming?.text ?? ''}
        onChange={(e) => setNaming({ id, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void saveName()
          if (e.key === 'Escape') setNaming(null)
        }}
      />
      <button type="button" className="btn btn-accent" disabled={working !== null} onClick={() => void saveName()}>
        Save
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => setNaming(null)}>
        Cancel
      </button>
    </>
  )

  const engine = isSearchEngine(settings.searchEngine) ? settings.searchEngine : DEFAULT_ENGINE
  const rankEvery = everyMsOf(settings.rankEveryMin) / 60_000
  const toggle = (key: keyof WumpySettings) => (next: boolean) => void onPatch({ [key]: next } as Partial<WumpySettings>)

  return (
    <div className="tab-page" role="tabpanel">
      <section className="set-section">
        <h2>Your devices</h2>
        <Row what="Over Wi-Fi" sub="skills sync with devices you have paired, no account" cmd="/sync pair">
          <Toggle on={sync?.wifi ?? settings.lanSync} label="Sync over Wi-Fi" onChange={toggle('lanSync')} />
        </Row>
        {(sync?.wifi ?? settings.lanSync) && sync?.firewall && (
          <Row
            what="Firewall"
            sub={
              sync.firewall.reached && (sync.firewall.state === 'open' || sync.firewall.state === 'off')
                ? `${sync.firewall.why} Confirmed: ${sync.firewall.reached.from} reached this device ${ago(sync.firewall.reached.at).replace('synced ', '')}.`
                : sync.firewall.why
            }
          >
            <i className={`device-dot fw-${sync.firewall.state}`} aria-hidden="true" />
            {(sync.firewall.state === 'closed' || sync.firewall.state === 'blocked') && (
              <button
                type="button"
                className="btn btn-accent"
                disabled={working !== null}
                title="Asks for your password (the system's own pop-up)"
                onClick={() => void checkWall(true)}
              >
                {working === 'allow' ? 'Waiting…' : 'Allow'}
              </button>
            )}
            <button type="button" className="btn btn-quiet" disabled={working !== null} onClick={() => void checkWall(false)}>
              {working === 'check' ? 'Checking…' : 'Check'}
            </button>
          </Row>
        )}
        {sync?.peers.length ? (
          <ul className="device-list">
            {sync.me && (
              <li key={sync.me.id} title="Every device in your network calls this one by this name">
                <i className="device-dot is-here" aria-hidden="true" />
                {naming?.id === sync.me.id ? (
                  nameField(sync.me.id, sync.me.host)
                ) : (
                  <>
                    <span className="device-name">{sync.me.name}</span>
                    <span className="set-sub">
                      this device{sync.me.name !== sync.me.host ? ` (${sync.me.host})` : ''} · {buildWords(sync.me.build)}
                    </span>
                    {isBehind(sync.me.build, newest) && (
                      <button
                        type="button"
                        className="btn btn-accent"
                        disabled={working !== null}
                        title={`Another device runs a newer build (${buildWords(newest)})`}
                        onClick={() => void run('update', { action: 'update', arg: sync.me.id })}
                      >
                        {working === 'update' ? 'Updating…' : 'Update'}
                      </button>
                    )}
                    <button type="button" className="btn btn-quiet" disabled={working !== null} onClick={() => setNaming({ id: sync.me.id, text: sync.me.name })}>
                      Rename
                    </button>
                  </>
                )}
              </li>
            )}
            {sync.peers.map((p) => (
              <li key={p.id}>
                <i className={`device-dot ${p.here ? 'is-here' : ''}`} title={p.here ? 'On this Wi-Fi now' : 'Not heard from lately'} />
                {naming?.id === p.id ? (
                  nameField(p.id, p.host)
                ) : (
                  <>
                    <span className="device-name" title={p.name !== p.host ? `It calls itself ${p.host}` : undefined}>
                      {p.name}
                    </span>
                    <span className="set-sub" title={p.build ? undefined : 'It runs a Wumpy from before devices said their version. Update it once on the device itself.'}>
                      {ago(p.synced)}
                      {p.via ? ` · met through ${p.via}` : ''} · {buildWords(p.build)}
                    </span>
                    {isBehind(p.build, newest) && (
                      <button
                        type="button"
                        className="btn btn-accent"
                        disabled={working !== null}
                        title={`Asks ${p.name} to update itself to the newest build (${buildWords(newest)}); it restarts when it is done`}
                        onClick={() => void run(`update:${p.id}`, { action: 'update', arg: p.id })}
                      >
                        {working === `update:${p.id}` ? 'Asking…' : 'Update'}
                      </button>
                    )}
                    <button type="button" className="btn btn-quiet" disabled={working !== null} onClick={() => setNaming({ id: p.id, text: p.name })}>
                      Rename
                    </button>
                    {confirming === p.id ? (
                      <span
                        className="confirm"
                        role="group"
                        aria-label={`Unpair ${p.name}?`}
                        onKeyDown={(e) => {
                          /* Escape backs out of the question, not out of the panel. */
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setConfirming(null)
                          }
                        }}
                      >
                        <span className="confirm-ask">Unpair {p.name} from all your devices?</span>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={working !== null}
                          onClick={() => {
                            setConfirming(null)
                            void run('unpair', { action: 'unpair', arg: p.id })
                          }}
                        >
                          Yes, unpair
                        </button>
                        {/* The keyboard lands on the safe answer: Enter straight after the first click cancels. */}
                        <button type="button" className="btn btn-quiet" autoFocus onClick={() => setConfirming(null)}>
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-quiet"
                        disabled={working !== null}
                        title="Takes it out of your network, on all your devices"
                        onClick={() => setConfirming(p.id)}
                      >
                        Unpair
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-sub set-note">No devices paired yet. Pair one, and it brings the rest of your devices with it.</p>
        )}
        {/*
         * Up here, under the devices it syncs with. It was at the bottom of
         * the section, under "Through GitHub", and read as GitHub's own:
         * "I can't sync settings, I can't see the button."
         */}
        <Row what="Sync" sub={syncSub}>
          <button
            type="button"
            className="btn btn-accent"
            disabled={working !== null || !((sync?.wifi && sync.peers.length) || (sync?.github.on && sync.github.token))}
            onClick={() => void run('now', { action: 'now' })}
          >
            {working === 'now' ? 'Syncing…' : 'Sync now'}
          </button>
        </Row>
        {said && <p className={`set-said set-note ${said.bad ? 'is-bad' : ''}`}>{said.text}</p>}
        <Row what="Share my settings" sub="model, voice, thinking, search and the like, newest change wins — not the window, hotkeys or approvals">
          <Toggle on={settings.shareSettings ?? true} label="Share my settings with my devices" onChange={toggle('shareSettings')} />
        </Row>
        <Row what="Share my gallery" sub="every picture in Images is copied to your paired devices, so losing one loses none; deleting one deletes it on all. Wi-Fi only">
          <Toggle on={settings.shareGallery ?? true} label="Share my gallery with my devices" onChange={toggle('shareGallery')} />
        </Row>
        <Row what="Share my API keys" sub="a key on any paired device is on all of them; one you remove goes from all. Wi-Fi only, encrypted, never GitHub">
          <Toggle on={settings.shareKeys ?? true} label="Share my API keys with my devices" onChange={toggle('shareKeys')} />
        </Row>
        <Row what="Share my memory" sub="what you asked Wumpy to remember, on every paired device; a fact forgotten on one is forgotten on all. Wi-Fi only, never GitHub">
          <Toggle on={settings.shareMemory ?? true} label="Share my memory with my devices" onChange={toggle('shareMemory')} />
        </Row>
        {shown ? (
          <div className="pair-code" role="status">
            <span className="set-sub">On the other device, type this in Settings → Pair (lasts 5 min):</span>
            <strong>{shown}</strong>
            <button type="button" className="btn btn-quiet" onClick={() => setShown(null)}>
              Done
            </button>
          </div>
        ) : (
          <div className="pair-row">
            <button type="button" className="btn" disabled={working !== null} onClick={() => void showCode()}>
              {working === 'show' ? 'Opening…' : 'Show a code'}
            </button>
            <span className="set-sub">or</span>
            <input
              className="field"
              inputMode="numeric"
              placeholder="code from the other device"
              value={code}
              maxLength={7}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && code.replace(/\s/g, '').length === 6) void run('pair', { action: 'pair', arg: code }).then(() => setCode(''))
              }}
            />
            <button
              type="button"
              className="btn btn-accent"
              disabled={working !== null || code.replace(/\s/g, '').length !== 6}
              onClick={() => void run('pair', { action: 'pair', arg: code }).then(() => setCode(''))}
            >
              {working === 'pair' ? 'Looking…' : 'Pair'}
            </button>
          </div>
        )}
        <Row
          what="Through GitHub"
          sub={
            sync?.github.on
              ? sync.github.token
                ? `as ${sync.github.account ?? 'your account'} — an unlisted gist`
                : 'needs a token with the gist scope'
              : 'for devices that are never on the same Wi-Fi'
          }
          cmd="/sync on"
        >
          <Toggle on={sync?.github.on ?? settings.skillSync} label="Sync through GitHub" onChange={(next) => void onPatch({ skillSync: next }).then(refresh)} />
        </Row>
        {sync?.github.on && !sync.github.token && (
          <div className="pair-row">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => void window.wumpy.links.open('https://github.com/settings/tokens/new?scopes=gist&description=Wumpy%20skills')}
            >
              Make a token
            </button>
            <input className="field" type="password" placeholder="paste it here" value={token} onChange={(e) => setToken(e.target.value.trim())} />
            <button
              type="button"
              className="btn btn-accent"
              disabled={!token || working !== null}
              onClick={() => void run('key', { action: 'key', token }).then(() => setToken(''))}
            >
              Save
            </button>
          </div>
        )}
      </section>

      <section className="set-section">
        <h2>Answers</h2>
        <Row what="Model" sub={model} cmd="/model">
          <button type="button" className="btn" onClick={onModel}>
            Change
          </button>
        </Row>
        <Row what="Keys" sub={pool ? `${pool.ready} of ${pool.keys} ready for this model` : 'none for this model'} cmd="/key">
          <button type="button" className="btn" onClick={() => onCommand('/key')}>
            Keys
          </button>
        </Row>
        <Row what="Think first" sub="better answers, slower first word" cmd="/think">
          <Toggle on={settings.thinking} label="Think first" onChange={toggle('thinking')} />
        </Row>
        <Row what="Show reasoning" cmd="/reasoning">
          <Toggle on={settings.showReasoning} label="Show reasoning" onChange={toggle('showReasoning')} />
        </Row>
        <Row what="Self-review" sub={`up to ${settings.reflectRounds} reviews per task`} cmd="/reflect">
          <Toggle on={settings.reflect} label="Self-review" onChange={toggle('reflect')} />
        </Row>
        <Row what="Short instructions" sub={ON_LINUX ? 'Windows only — on Linux each turn already gets only the rules it needs' : 'about 2,500 fewer tokens a turn'} cmd="/lean">
          <Toggle on={settings.leanPrompt} label="Short instructions" onChange={toggle('leanPrompt')} />
        </Row>
        <Row
          what="Use Ollama"
          sub="off: Wumpy leaves Ollama alone - it does not check on it, load or keep a model in it, or start or restart it, so other apps have it to themselves. Its models leave the list until it is on again"
        >
          <Toggle on={settings.ollamaEnabled ?? true} label="Use Ollama" onChange={toggle('ollamaEnabled')} />
        </Row>
        <Row what="Quick replies on local models" sub="a model on this computer reads a few hundred words before answering, not thousands: replies in seconds. Commands and search still work; screen, apps and files need this off">
          <Toggle on={settings.localQuick ?? true} label="Quick replies on local models" onChange={toggle('localQuick')} />
        </Row>
        {!ON_LINUX && settings.ollamaEnabled !== false && (
          <Row what="Use graphics for local models" sub="Ollama uses this computer's built-in graphics as well as the processor (writing went from 9 to 9.6-12 words a second on an E14). Turning it off or on restarts Ollama">
            <Toggle on={settings.localGpu ?? true} label="Use graphics for local models" onChange={toggle('localGpu')} />
          </Row>
        )}
        <Row what="Re-rank models" sub="measures their speed on your spare key" cmd="/rank">
          <Toggle on={settings.autoRank} label="Re-rank models" onChange={(next) => void window.wumpy.rank.set({ on: next }).then(() => onPatch({}))} />
        </Row>
        {settings.autoRank && (
          /* "allow me to change how often it reranks". A period typed with
             `/rank every 45m` that is not one of these is offered too, so
             the list never shows something it is not set to. */
          <Row what="How often" cmd="/rank every 2h">
            <select
              className="field"
              aria-label="How often to re-rank"
              value={rankEvery}
              onChange={(e) => void window.wumpy.rank.set({ everyMin: Number(e.target.value) }).then(() => onPatch({}))}
            >
              {[...new Set<number>([...RANK_EVERY_CHOICES, rankEvery])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    every {everyWords(m * 60_000)}
                  </option>
                ))}
            </select>
          </Row>
        )}
      </section>

      {/* "allow me to add image preference and style of talking". */}
      <section className="set-section">
        <h2>Style</h2>
        <StyleField
          what="How Wumpy talks to you"
          placeholder="e.g. short and direct, no jokes"
          value={settings.talkStyle ?? ''}
          onSave={(talkStyle) => void onPatch({ talkStyle })}
        />
        <StyleField
          what="Picture style"
          placeholder="e.g. simple, minimal, flat colours"
          value={settings.imageStyle ?? ''}
          onSave={(imageStyle) => void onPatch({ imageStyle })}
          choices={IMAGE_STYLES}
        />
        <Row what="Check each picture" sub="a model that can see compares it with what was asked, and draws it once more if it is off - about a second more">
          <Toggle on={settings.imageReflect ?? true} label="Check each picture" onChange={toggle('imageReflect')} />
        </Row>
      </section>

      {/* "memory ... a markdown file that Claude reads": Wumpy's, to read and change. */}
      <section className="set-section">
        <h2>Memory</h2>
        <MemoryField />
      </section>

      <section className="set-section">
        <h2>Commands and the web</h2>
        <Row what="Commands" sub={APPROVALS.find((a) => a.id === settings.approvalMode)?.sub} cmd="Shift+Tab">
          <div className="seg" role="radiogroup" aria-label="Commands">
            {APPROVALS.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={settings.approvalMode === a.id} className={settings.approvalMode === a.id ? 'is-on' : ''} onClick={() => onApproval(a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        </Row>
        <LinkBrowsers settings={settings} onPatch={onPatch} />
        <Row what="Searches open in" cmd="/engine">
          <select className="field" value={engine} onChange={(e) => void onPatch({ searchEngine: e.target.value })}>
            {Object.entries(SEARCH_ENGINES).map(([id, e]) => (
              <option key={id} value={id}>
                {e.label}
              </option>
            ))}
          </select>
        </Row>
      </section>

      <section className="set-section">
        <h2>Voice</h2>
        <Row what="Voice" sub="hold the spacebar and talk" cmd="/voice">
          <Toggle on={settings.voiceEnabled} label="Voice" onChange={toggle('voiceEnabled')} />
        </Row>
        <Row
          what="Only my voice"
          sub={
            !print
              ? undefined
              : !print.on
                ? 'off: anyone can talk to it'
                : print.known
                  ? print.calibrated
                    ? 'on, calibrated'
                    : 'on'
                  : `learning: ${print.clips} of ${print.needed}`
          }
          cmd="/voice me"
        >
          <button type="button" className="btn btn-quiet" onClick={onCalibrate}>
            Calibrate
          </button>
          <Toggle on={print?.on ?? false} label="Only my voice" onChange={(next) => void window.wumpy.voice.setPrint({ on: next }).then(setPrint)} />
        </Row>
        <Row what="Share my voice with my devices" sub="calibrate once: it goes to the devices paired over Wi-Fi, never to GitHub">
          <Toggle on={settings.shareVoice ?? true} label="Share my voice with my devices" onChange={toggle('shareVoice')} />
        </Row>
        <Row what="Tidy up dictation" cmd="/polish">
          <Toggle on={settings.voicePolish} label="Tidy up dictation" onChange={toggle('voicePolish')} />
        </Row>
        <Row what="Stop at a pause" cmd="/autostop">
          <Toggle on={settings.voiceAutoStop} label="Stop at a pause" onChange={toggle('voiceAutoStop')} />
        </Row>
        <Row what="Pause music while talking" cmd="/music">
          <Toggle on={settings.pauseMusic ?? true} label="Pause music while talking" onChange={toggle('pauseMusic')} />
        </Row>
        <Row what="Dino game above the status bar" cmd="/dino">
          <Toggle on={settings.dinoGame ?? true} label="Dino game above the status bar" onChange={toggle('dinoGame')} />
        </Row>
      </section>

      <section className="set-section">
        <h2>Panel</h2>
        {!APP_WINDOW && (
          <>
            <Row what="Stay on top" sub="otherwise it hides when you click away" cmd="/pin">
              <Toggle on={pinned} label="Stay on top" onChange={onPin} />
            </Row>
            <Row what="Position" cmd="/dock">
              <select className="field" value={settings.dock} onChange={(e) => onDock(e.target.value as Dock)}>
                {DOCK_CYCLE.map((d) => (
                  <option key={d} value={d}>
                    {d.replace('-', ' ')}
                  </option>
                ))}
              </select>
            </Row>
          </>
        )}
        <Row what="Start at login" sub="in the background" cmd="/startup">
          <Toggle on={settings.launchAtLogin} label="Start at login" onChange={toggle('launchAtLogin')} />
        </Row>
      </section>
    </div>
  )
}

/**
 * One style, in their words: saved when they stop typing or leave the box,
 * so there is no Save button to forget. The picture style has one-click
 * starting points.
 */
/**
 * Their memory (main/context.ts): what Wumpy keeps from one chat to the
 * next, one line a fact. Wumpy adds to it when they ask it to remember
 * something, state a preference or correct it ("don't mention the
 * weather"), and says so in the chat each time; here they can read all of
 * it, change any line, or empty it. Saved as they stop typing.
 */
function MemoryField(): React.JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const [path, setPath] = useState('')
  const [said, setSaid] = useState('')
  const [confirming, setConfirming] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const last = useRef('')
  useEffect(() => {
    void window.wumpy.context.get().then((r) => {
      last.current = r.text
      setText(r.text)
      setPath(r.path)
    })
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])
  const save = (next: string): void => {
    if (timer.current) clearTimeout(timer.current)
    if (next.trim() === last.current.trim()) return
    void window.wumpy.context.set(next).then((r) => {
      if (!r.ok) return setSaid(r.why || 'It could not be saved.')
      last.current = r.text
      setSaid('Saved')
      setTimeout(() => setSaid(''), 1500)
    })
  }
  if (text === null) return <p className="set-sub">…</p>
  const over = text.trim().length > MAX_CONTEXT_CHARS
  return (
    <div className="style-field memory-field">
      <label className="style-label">
        <span>What Wumpy remembers about you</span>
        {said && <span className="set-sub">{said}</span>}
      </label>
      <textarea
        className="field style-text memory-text"
        rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
        placeholder={'Nothing yet. Tell Wumpy "remember that I prefer celsius", or "don\'t mention the weather", and it lands here - or write lines yourself:\n- They prefer celsius.'}
        aria-label="What Wumpy remembers about you"
        spellCheck={false}
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(() => save(next), 900)
        }}
        onBlur={() => save(text)}
      />
      <p className={`set-sub ${over ? 'is-warn' : ''}`}>
        {over
          ? `${text.trim().length} characters: only the first ${MAX_CONTEXT_CHARS} go with each chat. Trim it.`
          : `Sent with every chat except incognito ones · ${text.trim().length} of ${MAX_CONTEXT_CHARS} characters`}
        {path && (
          <>
            {' · '}
            <code title={path}>{path.split(/[\\/]/).pop()}</code>
          </>
        )}
      </p>
      {text.trim() && (
        <div className="style-choices">
          {confirming ? (
            <span className="confirm">
              <span className="confirm-ask">Forget everything here?</span>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirming(false)
                  setText('')
                  save('')
                }}
              >
                Forget all
              </button>
              <button type="button" className="btn" autoFocus onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={() => setConfirming(true)}>
              Forget all
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function StyleField({
  what,
  placeholder,
  value,
  onSave,
  choices
}: {
  what: string
  placeholder: string
  value: string
  onSave(next: string): void
  choices?: ReadonlyArray<{ name: string; style: string }>
}): React.JSX.Element {
  const [text, setText] = useState(value)
  const [saved, setSaved] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => setText(value), [value])
  const save = (next: string): void => {
    if (timer.current) clearTimeout(timer.current)
    const clean = cleanStyle(next)
    if (clean === value) return
    onSave(clean)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }
  return (
    <div className="style-field">
      <label className="style-label">
        <span>{what}</span>
        {saved && <span className="set-sub">Saved</span>}
      </label>
      <textarea
        className="field style-text"
        rows={2}
        maxLength={STYLE_MAX}
        placeholder={placeholder}
        aria-label={what}
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(() => save(next), 800)
        }}
        onBlur={() => save(text)}
      />
      {choices && (
        <div className="style-choices">
          {choices.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`btn btn-quiet ${cleanStyle(text) === c.style ? 'is-on' : ''}`}
              title={c.style}
              onClick={() => {
                setText(c.style)
                save(c.style)
              }}
            >
              {c.name}
            </button>
          ))}
          {text && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setText('')
                save('')
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  )
}
