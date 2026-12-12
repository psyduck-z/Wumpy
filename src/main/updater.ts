import { app } from 'electron'
import type { AppUpdater } from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { compareBuilds, type Build } from '@shared/build'
import { checkSource, installFromSource, whatsNew, type SourceCheck } from './sourceupdate'

/**
 * Keeps an installed Wumpy on Windows up to date with what is built here.
 *
 * Asked for: "I'm not going to be developing it on the other device. It's
 * going to be updating on the device as we develop it on this device." Every
 * push to main builds the installer on GitHub's Windows machine and publishes
 * it as a numbered release (see .github/workflows/windows.yml). This looks
 * for a newer one at startup and every hour and downloads it quietly.
 *
 * Then, asked for "an auto updater like directly in Wumpy": it used to wait
 * for Wumpy to quit, which a tray app almost never does, and said nothing
 * anywhere but the log. Now the panel shows it - a pill in the header while it
 * downloads and once it is ready, which restarts into it - and it installs
 * itself when nobody is using Wumpy: the same idle the key tester waits for
 * (no answer, no agent, the panel away, ten quiet minutes). Never in the
 * middle of an answer.
 *
 * Downloads are Windows only, and only an installed build. The Linux build is
 * installed from the source by scripts/install-linux.mjs, so on Linux the
 * same 30-minute check looks at the source folder instead (sourceupdate.ts),
 * and `/update` builds and installs from it. A dev run has nothing to update.
 *
 * Every 30 minutes, not every hour: "make the auto and model check happen
 * every 30 minutes".
 */

export const EVERY_MS = 30 * 60 * 1000
const LOOK_EVERY_MS = 60 * 1000

export interface UpdateDeps {
  log(line: string): void
  /** The panel is told each time this changes. */
  changed(state: UpdateState): void
  /** Nobody is using Wumpy, and has not for a while. */
  idle(): boolean
  /**
   * A restart that saves the chat first, and then lands in restartIntoUpdate
   * - once nothing is running: never in the middle of a task. `typed` is an
   * /update they typed here, which waits only for work actually running.
   * Returns what it is waiting for, or null when it restarts now.
   */
  restart(why: string, typed?: boolean): string | null | void
  /** An answer or an agent is running right now: not the moment to restart. */
  answering?(): boolean
  /** The build this is, to tell whether an asked-for one is newer. */
  build?(): Build
}

let deps: UpdateDeps | null = null
let state: UpdateState = { stage: 'off', current: app.getVersion() }

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  deps?.changed(state)
}

export function updateState(): UpdateState {
  return state
}

/**
 * electron-updater, loaded the first time it is used: only a Windows build
 * downloads updates, and loading it costs ~15 MB that a Linux Wumpy, which
 * updates from its source folder, would carry for nothing. "make it not
 * take up as much RAM".
 */
let loadedUpdater: AppUpdater | null = null
const updater = (): AppUpdater =>
  (loadedUpdater ??= (require('electron-updater') as typeof import('electron-updater')).autoUpdater)

const failed = (err: unknown): string => String((err as Error)?.message ?? err).slice(0, 200)

/** Looks now: on start, every 30 minutes, and from the panel. */
export function checkForUpdate(): void {
  if (linux) {
    void checkLinux()
    return
  }
  if (!deps || state.stage === 'downloading' || state.stage === 'checking') return
  /* With one downloaded and waiting, still looked: a newer one replaces it (stillNewest). */
  if (state.stage !== 'ready') set({ stage: 'checking' })
  updater().checkForUpdates().catch((err) => {
    deps?.log(`[update] could not check: ${failed(err)}`)
    if (state.stage !== 'ready') set({ stage: 'failed', checkedAt: Date.now() })
  })
}

/** On Linux the check is of the source folder, and nothing downloads. */
let linux = false

/** The last look at the source, for the background build to act on. */
let lastLinux: SourceCheck | null = null
/** A background build that failed is not retried until something new arrives, or /update. */
let failedFor = ''
const stateOf = (c: SourceCheck): string => `${c.behind}:${c.installedAt}:${c.edited}`

async function checkLinux(): Promise<void> {
  if (!deps || state.stage === 'installing' || state.stage === 'checking' || state.stage === 'ready') return
  set({ stage: 'checking' })
  try {
    const c = await checkSource()
    if (!c.source) {
      set({ stage: 'failed', about: 'the source folder could not be found', checkedAt: Date.now() })
      return
    }
    const about = whatsNew(c)
    if (about) deps.log(`[update] an update is available: ${about}${c.dirty ? ' (uncommitted changes: not building it by itself)' : ''}`)
    lastLinux = c
    set({ stage: about ? 'available' : 'current', about: about || undefined, checkedAt: Date.now() })
  } catch (err) {
    deps.log(`[update] could not check: ${failed(err)}`)
    set({ stage: 'failed', checkedAt: Date.now() })
  }
}

/**
 * UPDATES IN THE BACKGROUND, on Linux too: "allow Wumpy to update in the
 * background and not pop up every time it updates". An update found by the
 * 30-minute check is built and installed while nobody is using Wumpy, and
 * Wumpy restarts into it the same way - quietly, staying in the tray if it
 * was in the tray.
 *
 * Except from a source folder with uncommitted changes: that is work in
 * progress, and installing it by itself is how a half-made change ends up
 * running. Those wait for /update, and the header says one is there.
 */
async function buildInBackground(d: UpdateDeps): Promise<void> {
  const c = lastLinux
  if (state.stage !== 'available' || !c?.source || c.dirty || !d.idle() || failedFor === stateOf(c)) return
  const about = whatsNew(c)
  d.log(`[update] building ${about} in the background`)
  set({ stage: 'installing', about })
  const result = await installFromSource(c, d.log)
  if (!result.ok) {
    failedFor = stateOf(c)
    d.log(`[update] background build failed; left as it was until /update: ${result.message.slice(0, 300)}`)
    set({ stage: 'available', about, checkedAt: Date.now() })
    return
  }
  /* 'ready', as a Windows download is: restarted into once nobody is using Wumpy. */
  set({ stage: 'ready', next: 'the new build', about, checkedAt: Date.now() })
}

function startLinuxUpdates(d: UpdateDeps): void {
  deps = d
  linux = true
  set({ stage: 'current' })
  setTimeout(() => void checkLinux(), 60_000).unref?.()
  setInterval(() => void checkLinux(), EVERY_MS).unref?.()
  setInterval(() => {
    if (state.stage === 'available') void buildInBackground(d)
    else if (state.stage === 'ready' && d.idle()) d.restart('to start the updated Wumpy while nobody is using it')
  }, LOOK_EVERY_MS).unref?.()
}

/**
 * `/update`: update now, if there is anything to update to.
 *
 * Windows: restart into a downloaded update, or look for one. Linux: pull,
 * build and install from the source folder, then restart into it. `force`
 * rebuilds on Linux even when nothing looks new.
 */
export async function updateNow(force = false, typed = true): Promise<{ ok: boolean; message: string }> {
  /* Restarts now, or says what it is waiting for first. */
  const restart = (why: string, now: string, later: string): string => {
    const waits = deps?.restart(why, typed)
    return waits ? `${later} once it has finished: ${waits}.` : now
  }
  if (!app.isPackaged) {
    return {
      ok: false,
      message: 'Running from source — **/restart** picks up a fresh build.'
    }
  }
  if (!deps) return { ok: false, message: 'Updating is not set up on this system.' }
  if (!linux) {
    if (state.stage === 'ready') {
      const had = state.next
      if (!(await stillNewest())) {
        restartWhenReady = typed ? 'typed' : 'auto'
        return { ok: true, message: `A newer Wumpy came out while ${had} was waiting: downloading ${state.next ?? 'it'} instead, then restarting into it.` }
      }
      return {
        ok: true,
        message: restart(`to install Wumpy ${state.next}`, `Restarting into Wumpy ${state.next}.`, `Restarting into Wumpy ${state.next}`)
      }
    }
    if (state.stage === 'downloading') {
      return {
        ok: true,
        message: `Downloading ${state.next} (${state.percent ?? 0}%).`
      }
    }
    checkForUpdate()
    return {
      ok: true,
      message: `Checking for a newer version than ${state.current}.`
    }
  }
  if (state.stage === 'installing') return { ok: false, message: 'Already updating.' }
  if (state.stage === 'ready') {
    return { ok: true, message: restart('to start the updated Wumpy', 'Restarting into the update.', 'Restarting into the update') }
  }
  failedFor = ''
  set({ stage: 'checking' })
  const c = await checkSource().catch(() => null)
  if (!c?.source) {
    set({ stage: 'failed', checkedAt: Date.now() })
    return {
      ok: false,
      message: 'Source folder not found — run `npm run install:linux` in it once.'
    }
  }
  const about = whatsNew(c)
  if (!about && !force) {
    set({ stage: 'current', about: undefined, checkedAt: Date.now() })
    return { ok: true, message: 'Up to date.' }
  }
  set({ stage: 'installing', about: about || 'a rebuild', checkedAt: Date.now() })
  const result = await installFromSource(c, deps.log)
  if (!result.ok) {
    set({ stage: 'failed', checkedAt: Date.now() })
    return result
  }
  set({ stage: 'current', about: undefined })
  return { ok: true, message: restart('to start the updated Wumpy', 'Updated. Restarting.', 'Updated. Restarting') }
}

export function startUpdates(d: UpdateDeps): void {
  if (deps || !app.isPackaged) return
  if (process.platform === 'linux') {
    startLinuxUpdates(d)
    return
  }
  if (process.platform !== 'win32') return
  deps = d
  updater().autoDownload = true
  updater().autoInstallOnAppQuit = true
  /* Its own logger would write a second log nobody reads; this one is
     wumpy.log, which is where anyone looks. */
  updater().logger = null
  updater().on('update-available', (info) => {
    /* The one already downloaded and waiting, found again by a look for a newer one: nothing to do. */
    if (state.stage === 'ready' && info.version === state.next) return
    d.log(`[update] ${info.version} is out; downloading it`)
    set({ stage: 'downloading', next: info.version, percent: 0, checkedAt: Date.now() })
  })
  updater().on('download-progress', (p) => {
    const percent = Math.floor(p.percent)
    if (percent !== state.percent) set({ percent })
  })
  updater().on('update-downloaded', (info) => {
    d.log(`[update] ${info.version} downloaded; it installs at the next restart, or once Wumpy is idle`)
    set({ stage: 'ready', next: info.version, percent: 100 })
    /* Update pressed while a newer one was found to download first: restarted into now. */
    if (restartWhenReady) {
      const typed = restartWhenReady === 'typed'
      restartWhenReady = null
      d.restart(`to install Wumpy ${info.version}`, typed)
      return
    }
    /* Asked for from another device: restarted into now, not after ten quiet minutes. */
    if (asked) void tryAsked()
  })
  updater().on('update-not-available', (info) => {
    d.log(`[update] up to date (${info.version})`)
    set({ stage: 'current', next: undefined, checkedAt: Date.now() })
    if (asked) notOutYet()
  })
  updater().on('error', (err) => {
    d.log(`[update] could not check: ${failed(err)}`)
    /* A download that failed is looked for again at the next check. */
    if (state.stage !== 'ready') set({ stage: 'failed', checkedAt: Date.now() })
  })
  set({ stage: 'current' })
  /* A minute in, not at once: startup is busy enough. */
  setTimeout(checkForUpdate, 60_000).unref?.()
  setInterval(checkForUpdate, EVERY_MS).unref?.()
  setInterval(() => {
    if (state.stage !== 'ready' || !d.idle()) return
    void stillNewest().then((newest) => {
      if (newest && state.stage === 'ready' && d.idle()) d.restart(`to install Wumpy ${state.next} while nobody is using it`)
    })
  }, LOOK_EVERY_MS).unref?.()
}

/**
 * Straight to the newest: "when you update, always update to the latest
 * version, don't just update step by step". A downloaded update used to wait
 * as it was, nothing newer looked for, so pressing Update installed 0.1.135
 * while 0.1.136 was already out - and then it was Update again. Before
 * restarting into one, one more look: a newer one is downloaded instead, and
 * that is what gets installed. True when the one waiting is the newest (or
 * nothing could be asked).
 */
async function stillNewest(): Promise<boolean> {
  if (linux || state.stage !== 'ready') return true
  const had = state.next
  try {
    const found = (await updater().checkForUpdates())?.updateInfo?.version
    if (found && had && newerVersion(found, had)) {
      deps?.log(`[update] ${found} came out while ${had} was waiting; installing ${found} instead`)
      return false
    }
  } catch {
    /* No answer: the one waiting is still an update. */
  }
  return true
}

/** Whether version a (0.1.136) is newer than b (0.1.135). */
export function newerVersion(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  return false
}

/** Update pressed, or typed, while a newer one was found: restart once that has downloaded. */
let restartWhenReady: 'typed' | 'auto' | null = null

/**
 * A restart with an update waiting: the installer runs silently and starts
 * the new version itself. True when it has taken over the restart.
 *
 * Not app.relaunch: that starts the old copy while the installer is
 * replacing its files.
 */
export function restartIntoUpdate(log: (line: string) => void): boolean {
  if (linux || state.stage !== 'ready') return false
  log(`[update] restarting into ${state.next}`)
  updater().quitAndInstall(true, true)
  return true
}

/*
 * Asked to update by another device: "when I'm syncing and then I try to
 * update the other device, sometimes it doesn't work".
 *
 * It did one check and stopped. Three ways that went wrong:
 *   - Windows was asked minutes after a push, before GitHub had finished
 *     making that release (10-15 minutes): "up to date", and nothing more.
 *   - The release downloaded, then waited for ten quiet minutes and the
 *     panel to be away before restarting - so it looked as if nothing had
 *     happened.
 *   - On Linux, the source had not reached GitHub yet: "Up to date."
 * So the request now says which build the asking device has, and this
 * keeps at it - every two minutes for up to 45 - until it runs that build
 * or newer, and restarts as soon as it has it (after an answer that is
 * being written, never in the middle of one).
 */
const ASKED_FOR_MS = 45 * 60_000
const ASKED_AGAIN_MS = 2 * 60_000
let asked: { want: Build | null; until: number; say(line: string): void; waiting: boolean } | null = null
let askedTimer: ReturnType<typeof setTimeout> | null = null

/** Has this device got `want` (or newer)? Unknown counts as not yet, until one check says up to date. */
function hasIt(want: Build | null): boolean {
  const mine = deps?.build?.()
  return Boolean(want && mine && compareBuilds(want, mine) <= 0)
}

function again(ms = ASKED_AGAIN_MS): void {
  if (askedTimer) clearTimeout(askedTimer)
  askedTimer = setTimeout(() => void tryAsked(), ms)
  askedTimer.unref?.()
}

/** Nothing newer to be had yet: say so once, and look again shortly. */
function notOutYet(): void {
  if (!asked) return
  if (!asked.want || hasIt(asked.want)) {
    asked.say('Already up to date.')
    asked = null
    return
  }
  if (!asked.waiting) {
    asked.waiting = true
    asked.say(
      linux
        ? 'The newest code is not on GitHub yet. Checking every 2 minutes; it updates as soon as it is there.'
        : 'The Windows build of the newest version is not out yet (GitHub makes it after each change, about 15 minutes). Checking every 2 minutes; it updates as soon as it is.'
    )
  }
  again()
}

async function tryAsked(): Promise<void> {
  const a = asked
  if (!a || !deps) return
  if (Date.now() > a.until) {
    a.say('Stopped waiting for the update after 45 minutes. Ask again later, or use /update on this device.')
    asked = null
    return
  }
  if (a.want && hasIt(a.want)) {
    a.say('Already up to date.')
    asked = null
    return
  }
  if (state.stage === 'ready') {
    if (deps.answering?.()) return again(30_000)
    /* A newer one than the one waiting: downloaded first, and update-downloaded comes back here. */
    if (!(await stillNewest())) return again(5 * 60_000)
    if (asked !== a) return
    asked = null
    deps.restart(state.next ? `to install Wumpy ${state.next}, which another device asked for` : 'to start the update another device asked for')
    return
  }
  if (state.stage === 'downloading' || state.stage === 'installing' || state.stage === 'checking') return again(30_000)
  if (!linux) {
    /* The answer arrives as update-downloaded or update-not-available, above. */
    checkForUpdate()
    return
  }
  if (deps.answering?.()) return again(30_000)
  const r = await updateNow(false, false)
  if (asked !== a) return
  if (r.message === 'Up to date.') return notOutYet()
  if (r.ok) {
    asked = null
    return
  }
  a.say(`The update did not work: ${r.message.slice(0, 200)}`)
  asked = null
}

/** Another device asked this one to update itself to `want` (its own build). */
export function updateWhenAsked(want: Build | null, say: (line: string) => void): void {
  if (!app.isPackaged || !deps) {
    say('This copy runs from source and does not update itself.')
    return
  }
  asked = { want, until: Date.now() + ASKED_FOR_MS, say, waiting: false }
  void tryAsked()
}
