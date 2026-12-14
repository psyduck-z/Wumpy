import { deadlineFact, deadlineIn } from '@shared/deadline'
import { app, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, net, Notification, safeStorage, session, shell, Tray } from 'electron'
import { Reminders } from './reminders'
import { SampleStore } from './samples'
import { detectAi, detectorFetched, setDetectorLog } from './detector'
import { whenLabel } from '@shared/reminders'
import { cpus, homedir, hostname, release as osRelease, version as osVersion } from 'node:os'
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { IPC } from '@shared/types'
import type {
  AgentDelivery,
  Attachment,
  ChatMessage,
  CommandVerdict,
  ShellKind,
  ShellResult,
  ChatRequest,
  ChatSummary,
  Dock,
  HotkeyState,
  Assistant,
  AssistantStatus,
  UsageReport,
  WumpySettings
} from '@shared/types'
import { CONTEXT_TOKENS, DEFAULT_MODEL, isGoneModel, assistantFor, assemblePrompt, type PromptShape } from '@shared/assistant'
import type { Footprint } from '@shared/footprint'
import type { RankView, SyncInfo, Transcript, VoiceStatus, WriteResult } from '@shared/types'
import { Ranker, type SavedSweep } from './ranker'
import { everyMsOf } from '@shared/ranking'
import { withoutOldFiles } from '@shared/wire'
import { checkForUpdate, restartIntoUpdate, startUpdates, updateNow, updateState, updateWhenAsked } from './updater'
import {
  enrolCancel,
  enrolClip,
  enrolFinish,
  sharedVoice,
  SHARED_VOICE,
  takeSharedVoice,
  enrolStart,
  learnFrom,
  setVoiceprint,
  warmVoiceprint,
  setVoiceprintLog,
  voiceprintState,
  whose
} from './voiceprint'
import { SettingsStore } from './store'
import { capDiskCache, reclaimCache } from './disk'
import { ChatStore } from './chats'
import { InputHistory } from './history'
import { CloudClient, requestsInLastMinute, setKeyGap, sinceLimited, whenLimited } from './cloud'
import { KeyStore, NOT_SECURE, keyHash, storesSecurely } from './keys'
import { JournalStore } from './journal'
import {
  diffSettings,
  modelLabel,
  rankNote,
  sweepLine,
  sweepOpen,
  type Entry
} from '@shared/journal'
import { UsageStore } from './usage'
import { PoolStore } from './pool'
import { perKeyCapFor } from '@shared/usage'
import { DEFAULT_RUNS, freshLatencies, spent, usable } from '@shared/probe'
import { lookAtFile } from './look'
import { needsFor, type Capability } from '@shared/needs'
import { trimPictures } from '@shared/pressure'
import { Panel } from './panel'
import { createTray, resourcePath } from './tray'
import { registerHotkeys, unregisterHotkeys } from './hotkey'
import { LowLevelHook } from './lowlevelhook'
import { runCommand, assessRisk, isReadOnly, riskLevel, decide, secretByWildcard } from './shell'
import { PriorityManager } from './priority'
import { webSearch } from './search'
import { cleanTitle, titleBrief, titleSource } from '@shared/titles'
import { micState } from './btmic'
import { launchPath } from '@shared/launchpath'
import { folderFacts, resolveUserFolders } from './folders'
import { ContextStore } from './context'
import { MemoryShare } from './memoryshare'
import { SHARED_MEMORY, memoryWords } from '@shared/memorysync'
import { SkillStore } from './skills'
import { SkillSync, type SyncResult } from './skillsync'
import { LAN_PORT, LanSync, pairCode } from './lansync'
import { SettingsShare } from './settingshare'
import { SHARED_SETTINGS, settingWords } from '@shared/settingsync'
import { asMemory, compactRequest, cutPoint, keepBudget, SUMMARY_TOKENS, type CompactMessage } from '@shared/compact'
import { allowThroughFirewall, checkFirewall, ensureFirewall } from './firewall'
import { reachable, type FirewallVerdict } from '@shared/firewall'
import { skillPrompt } from '@shared/skills'
import { Speech } from './speech'
import {
  DEFAULT_RATE,
  DEFAULT_VOICE,
  FALLBACK_HEARING,
  HEARERS,
  HEARING,
  type Hearer,
  HEDGE_AFTER_MS,
  TALKERS,
  type Talker,
  OLD_DEFAULT_RATES,
  OLD_DEFAULT_VOICES,
  VOICE_CHOICE,
  TTS_RATE,
  closeSpeech,
  coldSpeech,
  listVoices,
  pcmFromWav,
  primeHearing,
  primeTalking,
  recognize,
  synthesize,
  synthesizeHedged,
  synthesizeStream,
  warmSpeech,
  wavFrom
} from './nvspeech'
import { VOICE_FIRST_TOKEN_MS, quickerModel } from '@shared/voicequick'
import { holdMusic, releaseAllMusic, releaseMusic } from './music'
import { MENTOR_PROMPT, parseReview, type ReflectReview } from '@shared/reflect'
import { openLink, openSearch } from './browser'
import { inspectWriteTarget, writeProposedFile } from './writefile'
import { Pulls } from './pulls'
import { listBrowsers } from './browsers'
import { browserFor, findBrowser, siteOf, SYSTEM_BROWSER, type BrowserInfo } from '@shared/browsers'
import { runPlan, visibleElements } from './input'
import { LinuxDesktop } from './linuxdesktop'
import { aimShortcuts, readPlan, toImage } from '@shared/steps'
import type { Order } from '@shared/forbid'
import type { VersionInfo } from '@shared/version'
import { readBuild, type Build } from '@shared/build'
import { IMAGE_MODELS, pictureCheckPrompt, readImageReply, readPictureCheck, type ImageResult } from '@shared/image'
import { ImageMaker } from './images'
import { Gallery, downloadTo } from './gallery'
import {
  PROVIDERS,
  eyeReady,
  isCloudModel,
  readLocalModels,
  isProviderId,
  looksLikeKey,
  PROVIDER_IDS,
  budgetsFor,
  providerFor,
  seesMedia,
  CLOUD_MODELS,
  siblingModel
} from '@shared/cloud'
import type { CloudModel, ProviderId } from '@shared/cloud'
import { checkLink, DEFAULT_ENGINE, isSearchEngine, searchUrl } from '@shared/links'
import { POLISH_PROMPT, polishAcceptable, tidyTranscript } from '@shared/dictation'
import { captureConsole, log, logPath } from './log'
import { captureScreen, closeUp, lastLook, lastShot } from './screen'
import { clicked, unchanged } from '@shared/change'
import { aimCheckPrompt, readAimCheck } from '@shared/aim'
import { Stretcher } from '@shared/stretch'
import { forMagpie } from '@shared/voicetext'
import { cutsFor, piecesOf } from '@shared/pauses'
import { withSentTimes } from '@shared/sent'
import { agentAsks, agentSlots, buildFallback, fileIn, gameWritten, heldForAgent, isBuild, monitorAsks, takeOverAsk, withoutRetypedCode } from '@shared/agents'
import { Agents } from './agents'
import { LimitTester } from './limits'
import { checkHtml, checkPage, probePage, syntaxIn } from './pagecheck'
import { liveNotesRequest, screenChanged, type Listening } from '@shared/meeting'
import { checkCodeFile, checkCodeText, isInteractive, runProgram } from './codecheck'
import { codeErrorText, codeVerdictText } from '@shared/codecheck'
import { PAGE_ROUNDS, excerpts, pageErrorText } from '@shared/pagecheck'
import { readWriteRequest } from '@shared/writefile'
import { QUIET_FOR_MS, gapFor, limitLine } from '@shared/limits'
import { SETTLE_MS, makeBusy, workingWith } from '@shared/busy'
import { findOllama, ollamaAnswers, startOllama } from './ollama'
import { chatFetch, isLoaded, ollamaPs, unloadOurs } from './ollamachat'
import { applyOllamaEnv } from './ollamagpu'
import { gpuShare, gpuWords, ollamaEnv } from '@shared/ollamagpu'
import { mayBeInvented } from '@shared/heard'
import { speakable } from '@shared/spoken'
import { savesIn, withoutKept } from '@shared/kept'
import { commandFeedback } from '@shared/parsefail'
import { asksToBuild, asksToKeep } from '@shared/needs'
import { hangmanFacts } from '@shared/hangman'
import { styleFacts } from '@shared/style'
import { emojiFilter, flushEmojiFilter, wantsEmoji } from '@shared/noemoji'

/**
 * Before anything else, so that whatever happens during startup is readable.
 *
 * `npm run restart` has to detach the process, which means stdio is thrown
 * away and every console line with it. See log.ts.
 */
captureConsole()
console.log(`[wumpy] started; log at ${logPath()}`)

/**
 * Only one Wumpy may own the tray icon and the global hotkey.
 *
 * The lock is taken here, at module scope, and the answer is kept - because
 * app.quit() does not stop this file. It asks the event loop to shut down and
 * returns, and everything below it goes on running: the ready handler is
 * registered, and if it fires before the shutdown completes a second Wumpy
 * builds a window and shows it, for as long as it takes to die.
 *
 * Which is one of the two things the user described as a flash: open a second
 * copy and you get its window briefly, then its death, then the first copy's
 * window from the second-instance handler. Open, shut, open.
 *
 * So the bootup below is guarded on this rather than on nothing.
 */
const isPrimary = app.requestSingleInstanceLock()
if (!isPrimary) {
  console.log('[wumpy] another Wumpy already has the lock; handing over and quitting')
  /**
   * exit(), not quit(), and the difference is visible.
   *
   * quit() asks the event loop to wind down, which took about a second -
   * measured at +942ms, a whole second of a second Wumpy sitting there
   * owning nothing. When it finally went, Windows reassigned the foreground
   * and the panel that had just been summoned lost the keyboard: you clicked
   * the shortcut, the panel opened and focused, and a second later you had
   * to click the box to type.
   *
   * There is nothing to wind down. The lock was refused, so the guard below
   * means this process never built a window, never registered a hotkey and
   * never started the keyboard helper. The handover has already happened:
   * requestSingleInstanceLock delivers 'second-instance' to the primary
   * before it returns, which is why the primary's show() is logged ~9ms
   * after this process started and 90ms before this line could matter.
   */
  app.exit(0)
}

app.setAppUserModelId('dev.psyduckz.wumpy')
/*
 * Linux: keys are encrypted by the desktop keyring. Chromium only picks it
 * when it recognises the desktop, and it does not recognise Hyprland - so it
 * would fall back to storing nothing safely, and the key store would refuse
 * every key. Omarchy runs gnome-keyring, so ask for it by name.
 */
if (process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'gnome-libsecret')
/*
 * "make it not take up as much RAM". Measured on the T2 MacBook (PSS, every
 * Wumpy process, 20 s after start): 272 MB, of which Wumpy's own data is
 * ~10 MB in each of main and the panel - the rest is Chromium.
 *
 *   the network service in this process   -12 MB, one process fewer   kept
 *   GPU drawing off                        -21 MB                     not kept
 *
 * GPU off broke WebGL, so a 3D game Wumpy wrote failed its page check and
 * would have been "fixed" for nothing; SwiftShader to bring WebGL back put
 * 17 MB back into the GPU process, leaving 7 MB for drawing on the CPU.
 */
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')
/* Before anything opens the cache, which is why it is here and not in the
   ready handler: see @main/disk, where the 26 MB came from. */
capDiskCache()
// Registering any handler here overrides Electron's quit-on-last-window
// behaviour, which is what keeps Wumpy alive in the tray with no window open.
app.on('window-all-closed', () => {})

let settings: SettingsStore
let chats: ChatStore
let inputHistory: InputHistory
let cloud: CloudClient
let keys: KeyStore
let notes: ContextStore
let skills: SkillStore
let pullsRef: Pulls | null = null
/* Examples saved for skills: marked essays for /grade, their own writing for /humanize. */
let samples: SampleStore | undefined
let skillSync: SkillSync
/** Skills with their paired devices over Wi-Fi: see main/lansync.ts. */
let lanSync: LanSync
/* The Images tab's gallery, for the Wi-Fi sync: made with the picture IPC. */
let theGallery: Gallery | null = null
/** The settings that follow them to their paired devices (@shared/settingsync). */
let settingsShare: SettingsShare
/** Memory changed here: the paired devices are told to come for it (MemoryShare). */
let shareMemoryNow: () => void = () => {}
let usage: UsageStore
let pools: PoolStore
let ranker: Ranker
/** Background agents: see main/agents.ts. Made in registerIpc, beside judge. */
let agents: Agents | null = null
/** The key limit tests: see main/limits.ts. */
let limitTester: LimitTester | null = null
/**
 * What Wumpy has done, with the time. Read by `/log`.
 *
 * In this process because the interesting things happen with no window
 * watching: the hourly ranking, the tray menu, a provider's refusal. See
 * @shared/journal.
 */
let journal: JournalStore
/**
 * When the turn the user is waiting on started, and when the last one ended.
 *
 * Only the background ranker reads these, and only to get out of the way.
 * Module scope rather than inside the handler because the ranker ticks on
 * its own timer and has to be able to ask at any moment.
 */
let turnStartedAt: number | null = null
let lastTurnEndedAt = 0
/**
 * Everything else that is work in progress - a command, clicks on the
 * screen, a picture, speech - for the restarts that must wait for it
 * (busyNow, restartWhenFree). See @shared/busy.
 */
const busy = makeBusy()
const working = workingWith(busy)

/**
 * What Wumpy is in the middle of, or null when a restart would cut nothing
 * short. `settle` false: only what is running this moment, for an /update
 * they typed themselves, which should not sit out two minutes of quiet.
 */
function busyNow(settle = true): string | null {
  if (turnStartedAt !== null) return 'an answer is being written'
  if ((agents?.active() ?? 0) > 0) return 'background agents are working'
  /* The gap between two steps of one task: the model has the last output
     and is about to answer it. */
  if (settle && lastTurnEndedAt && Date.now() - lastTurnEndedAt < SETTLE_MS) return 'just finished a step'
  return busy.now(Date.now(), settle)
}

let restartWaiting: ReturnType<typeof setTimeout> | null = null
/**
 * A restart nobody typed just now - an update, `wumpy --restart` from an
 * install, another device asking - held until Wumpy is not working, and
 * checked again every 15 seconds. /restart and the tray's Restart are the
 * user's own hand and go at once (askRestart). Returns what it is waiting
 * for, or null when it restarts now.
 */
function restartWhenFree(why: string, typed = false): string | null {
  if (restartWaiting) clearTimeout(restartWaiting)
  restartWaiting = null
  const doing = busyNow(!typed)
  if (!doing) {
    askRestart(why)
    return null
  }
  console.log(`[wumpy] restart (${why}) waits: ${doing}`)
  restartWaiting = setTimeout(() => restartWhenFreeQuietly(why, typed), 15_000)
  restartWaiting.unref?.()
  return doing
}
/* The same, without a log line every 15 seconds. */
function restartWhenFreeQuietly(why: string, typed: boolean): void {
  restartWaiting = null
  if (busyNow(!typed)) {
    restartWaiting = setTimeout(() => restartWhenFreeQuietly(why, typed), 15_000)
    restartWaiting.unref?.()
    return
  }
  console.log(`[wumpy] restarting now that nothing is running (${why})`)
  askRestart(why)
}
/**
 * Hosted models that have said they are out for the day.
 *
 * Google's allowance is per model, so one running out says nothing about the
 * next; this is only here so a spent model is not tried again and again on
 * every turn. Cleared when the process restarts, which is near enough to
 * daily for something that costs one wasted request to be wrong about.
 */
const spentToday = new Set<string>()
let panel: Panel
let tray: (Tray & { refresh(): void }) | null = null
let hotkeyState: HotkeyState = { active: null, failed: [], intercepted: null }
let lowLevelHook: LowLevelHook | null = null
/** The same protocol on Linux, started on first use; see main/linuxdesktop.ts. */
const linuxDesktop = LinuxDesktop.available() ? new LinuxDesktop() : null
/** Whichever helper this machine has, for the plan runner and the control list. */
const desktopSend = (cmd: string, ms?: number): Promise<string> =>
  lowLevelHook
    ? lowLevelHook.send(cmd, ms)
    : linuxDesktop
      ? linuxDesktop.send(cmd, ms)
      : Promise.resolve(`${cmd.split(' ')[0]} FAILED helper-not-running`)
let priority: PriorityManager
let speech: Speech

/** Hosted speech is used whenever an NVIDIA key exists (see nvspeech.ts). */
function cloudSpeech(): boolean {
  return settings.get('voiceCloud') !== false && keys.available() && keys.has('nvidia')
}

/**
 * Ready when either way of hearing is: Parakeet with a key, or Whisper.
 *
 * When neither is, the reason names the easy way first. Whisper's own reason
 * is about a Python environment, which is true and is the last thing someone
 * holding the spacebar wants to read: what they are missing is a key, and
 * the key they already have for chat is the one that hears them too.
 */
function voiceStatus(): VoiceStatus {
  if (cloudSpeech()) return { kind: 'ready', model: 'Whisper large-v3 on NVIDIA', loadMs: 0 }
  const local = speech.status()
  if (local.kind !== 'absent') return local
  const why =
    settings.get('voiceCloud') === false
      ? 'Hosted speech is turned off in settings, and'
      : keys.has('nvidia')
        ? 'The key store is locked, and'
        : 'Talking needs an NVIDIA key - add one with /key nvidia <key> - or'
  return {
    kind: 'absent',
    detail: `${why} there is no local transcriber (npm run speech:install sets one up).`
  }
}

/**
 * One clip to text: Whisper large-v3 on NVIDIA (see HEARING), Parakeet when
 * Whisper fails, and the local transcriber when neither can be reached - so
 * a network blip costs accuracy, not the turn.
 */
async function hear(audio: Uint8Array, extension: string): Promise<Transcript> {
  if (cloudSpeech() && extension === 'wav') {
    /* Past Whisper's thirty-second window, in pieces cut at pauses, heard
       at once and joined: whole, a 34.7s turn lost 21 of its 119 words. */
    const clip = pcmFromWav(audio)
    const samples = clip ? new Int16Array(clip.pcm.buffer, clip.pcm.byteOffset, clip.pcm.length >> 1) : null
    const cuts = clip && samples ? cutsFor(samples, clip.sampleRate) : []
    if (clip && samples && cuts.length) {
      const wavs = piecesOf(samples, cuts).map((p) =>
        wavFrom(Buffer.from(p.buffer, p.byteOffset, p.byteLength), clip.sampleRate)
      )
      const parts = await Promise.all(wavs.map((w) => hearOnline(w)))
      if (parts.every((p): p is Transcript => p !== null)) {
        log(
          `[listen] a ${(samples.length / clip.sampleRate).toFixed(1)}s turn heard in ${parts.length} pieces, ` +
            `cut at pauses at ${cuts.map((c) => `${(c / clip.sampleRate).toFixed(1)}s`).join(', ')}`
        )
        /* A piece that starts mid-sentence comes back unpunctuated, and an
           ending with no full stop reads as trailing off - three seconds'
           more wait (see unfinished). A long last piece is a sentence. */
        const last = parts[parts.length - 1].text.trim()
        const stop = last.split(/\s+/).length >= 6 && !/[.?!…]$/.test(last) ? '.' : ''
        return {
          text: `${parts.map((p) => p.text).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()}${stop}`,
          confidence: parts.reduce((n, p) => n + p.confidence, 0) / parts.length,
          ms: Math.max(...parts.map((p) => p.ms)),
          audioSeconds: parts.reduce((n, p) => n + p.audioSeconds, 0)
        }
      }
    }
    const whole = await hearOnline(audio)
    if (whole) return whole
  }
  return speech.transcribe(audio, extension)
}

/** One clip on NVIDIA: Whisper, Parakeet when it fails, null when neither answers. */
/**
 * How long Whisper may take before Parakeet is asked as well: usually 0.6s,
 * so a couple of seconds is already a stall, with a little more for a long
 * clip. "It takes forever to load": one dictation sat 30 seconds on a
 * Whisper call that never answered - the request's own deadline - before
 * Parakeet was tried at all.
 */
export function hearHedgeMs(audioSeconds: number): number {
  return Math.round(2500 + Math.min(30, Math.max(0, audioSeconds)) * 100)
}

async function hearOnline(audio: Uint8Array): Promise<Transcript | null> {
  const seconds = (pcmFromWav(audio)?.pcm.length ?? 0) / 2 / (pcmFromWav(audio)?.sampleRate || 16000)
  /*
   * Whisper first; Parakeet as soon as Whisper fails - or is merely slow,
   * on a connection of its own and the next key, raced, and whichever
   * answers first is taken. The same cure as the voice's (synthesizeHedged):
   * a stuck call on the shared connection no longer holds the turn.
   */
  const whisper = (async (): Promise<Transcript | null> => {
    const borrowed = await cloud.speechKey('parakeet')
    if (!borrowed) return null
    try {
      const heard = await recognize(audio, borrowed, HEARING)
      if (heard.text && mayBeInvented(heard.text) && !(await parakeetHearsWords(audio))) {
        log(`[listen] Whisper heard "${heard.text}" where Parakeet heard nothing: taken as nothing`)
        return { ...heard, text: '', confidence: 0 }
      }
      if (compareHearing) void compareOn(audio, HEARING, heard.text, heard.ms)
      return heard
    } catch (err) {
      console.warn(`[wumpy] ${HEARING.name} could not hear that, trying Parakeet:`, err)
      return null
    }
  })()
  /* Parakeet starts once: at the hedge, or the moment Whisper fails. */
  let startParakeet: (why: string) => void = () => {}
  const parakeet = new Promise<Transcript | null>((resolve) => {
    let started = false
    startParakeet = (why) => {
      if (started) return
      started = true
      void (async () => {
        const borrowed = await cloud.speechKey('parakeet')
        if (!borrowed) return resolve(null)
        const began = Date.now()
        try {
          const heard = await recognize(audio, borrowed, FALLBACK_HEARING, true)
          log(`[listen] Parakeet heard it in ${Date.now() - began}ms (${why})`)
          resolve(heard)
        } catch (err) {
          console.warn(`[wumpy] ${FALLBACK_HEARING.name} could not hear that:`, err)
          resolve(null)
        }
      })()
    }
  })
  const hedge = hearHedgeMs(seconds)
  const timer = setTimeout(() => {
    log(`[listen] Whisper has not answered in ${hedge}ms for ${seconds.toFixed(1)}s of audio: asking Parakeet too`)
    startParakeet('Whisper was slow')
  }, hedge)
  void whisper.then((t) => {
    if (!t) startParakeet('Whisper failed')
  })
  /* The first real answer wins. Parakeet only goes unstarted when Whisper
     answered, so this always settles. */
  const first = await new Promise<Transcript | null>((resolve) => {
    let empty = 0
    for (const attempt of [whisper, parakeet]) {
      void attempt.then((t) => {
        if (t) resolve(t)
        else if (++empty === 2) resolve(null)
      })
    }
  })
  clearTimeout(timer)
  return first
}

/** Whether Parakeet hears any words in the clip - yes, when it cannot be asked, so Whisper is believed. */
async function parakeetHearsWords(audio: Uint8Array): Promise<boolean> {
  const borrowed = await cloud.speechKey('parakeet')
  if (!borrowed) return true
  try {
    return Boolean((await recognize(audio, borrowed, FALLBACK_HEARING)).text)
  } catch {
    return true
  }
}

/**
 * `wumpy --compare-hearing`: until the next restart, everything said is also
 * heard by the other recognisers, and what each made of it is logged beside
 * the one that answered - so the choice between them is made on this
 * person's own voice, through these earbuds, rather than on anyone's
 * benchmark. After the answer, not before it: the turn waits on one alone.
 */
let compareHearing = false

async function compareOn(audio: Uint8Array, by: Hearer, heard: string, ms: number): Promise<void> {
  const lines = await Promise.all(
    HEARERS.filter((h) => h.compare && h !== by).map(async (h) => {
      const k = await cloud.speechKey('parakeet')
      if (!k) return `${h.name}: no key free`
      try {
        const r = await recognize(audio, k, h)
        return `${h.name} ${r.ms}ms "${r.text}"`
      } catch (err) {
        return `${h.name}: failed (${String(err).slice(0, 100)})`
      }
    })
  )
  log(`[listen] compare: ${by.name} ${ms}ms "${heard}"`)
  for (const line of lines) log(`[listen] compare: ${line}`)
}

/* --------------------------------------------------------- the assistant */

/**
 * The model that answers, and whether it can.
 *
 * One model now, so this is a setting and a key check rather than a search
 * through what is installed locally. It still returns null rather than a
 * name it cannot use, so the status bar can say why instead of the first
 * question failing at send time.
 */
function activeModel(): string {
  const chosen = settings.get('model')
  return chosen && isCloudModel(chosen) && !isGoneModel(chosen) ? chosen : DEFAULT_MODEL
}

/**
 * Off a withdrawn model, at every start: it answers every question with an
 * error (DeepSeek V4.1 Flash, HTTP 410 from 3 Dec), so there is no choice of
 * it worth keeping. activeModel already steps round one that a synced
 * setting brings in; this puts the setting itself right.
 */
/**
 * Off a local Ollama model on a device with no Ollama: one picked on another
 * device used to arrive by settings sync ("Settings from E14G6: the model")
 * and fail every message here. Local choices no longer sync; this puts right
 * one that already came.
 */
/**
 * Settings → "Use Ollama" turned off or on. Off: the model Wumpy loaded is
 * let go (Ollama would otherwise hold it for half an hour), Ollama's models
 * leave the list, and an Ollama model in use is swapped for the default -
 * and put back when Ollama is turned on again, unless another was picked
 * meanwhile.
 */
async function switchOllama(on: boolean): Promise<void> {
  if (!on) {
    const warmed = warmedFor
    warmedFor = ''
    const chosen = settings.get('model')
    if (chosen && providerFor(chosen) === 'ollama') settings.patch({ model: DEFAULT_MODEL, ollamaReturnTo: chosen })
    localWhy = OLLAMA_OFF_WHY
    const let_go = localUp.has('ollama') ? await unloadOurs([warmed]) : []
    console.log(`[wumpy] Ollama turned off${let_go.length ? `: let ${let_go.join(', ')} go` : ''}${chosen && providerFor(chosen) === 'ollama' ? `, on ${DEFAULT_MODEL} for now` : ''}`)
    await checkLocal()
    return
  }
  localWhy = ''
  console.log('[wumpy] Ollama turned on')
  await checkLocal()
  const back = settings.get('ollamaReturnTo')
  if (back && settings.get('model') === DEFAULT_MODEL) settings.patch({ model: back, ollamaReturnTo: '' })
  else if (back) settings.patch({ ollamaReturnTo: '' })
  if (providerFor(activeModel()) === 'ollama') {
    if (!localUp.has('ollama')) await wakeLocal()
    void warmLocal()
  }
  void useGraphics()
}

function moveOffMissingLocal(): void {
  const chosen = settings.get('model')
  if (!chosen || providerFor(chosen) !== 'ollama') return
  /* Answering counts as having it, wherever it was installed (Docker, a
     folder off the PATH): only neither found nor answering moves. */
  if (localUp.has('ollama') || findOllama(process.platform, process.env, existsSync).kind !== 'missing') return
  settings.patch({ model: DEFAULT_MODEL })
  console.log(`[wumpy] moved off ${chosen}: Ollama is not on this computer, now ${DEFAULT_MODEL}`)
}

function moveOffGone(): void {
  const chosen = settings.get('model')
  if (!chosen || !isGoneModel(chosen)) return
  settings.patch({ model: DEFAULT_MODEL })
  console.log(`[wumpy] moved off ${chosen}: it has been withdrawn, now ${DEFAULT_MODEL}`)
}

/**
 * The one-time move off Google, when it left the picker.
 *
 * `providerFor` still routes `gemini-*`, deliberately - a name typed by hand
 * has always worked and still should. The cost of that is a settings file
 * holding gemini-3.1-flash-lite, which answers perfectly well, so removing
 * Google from the list would have changed nothing for the one person whose
 * settings already named one.
 *
 * Once, therefore, and remembered: a user who later types a Gemini name on
 * purpose keeps it through every restart after this.
 */
function moveOffGoogle(): void {
  if (settings.get('movedOffGoogle')) return
  const chosen = settings.get('model')
  const wasGoogle = chosen ? providerFor(chosen) === 'google' : false
  settings.patch({ movedOffGoogle: true, ...(wasGoogle ? { model: DEFAULT_MODEL } : {}) })
  if (wasGoogle) {
    console.log(`[wumpy] moved off ${chosen}: Google is no longer offered, now ${DEFAULT_MODEL}`)
  }
}

/** An old default voice and speed to the chosen ones - once. See voiceChoice. */
function moveToChosenVoice(): void {
  if (settings.get('voiceChoice') === VOICE_CHOICE) return
  const was = settings.get('speakVoice')
  const onOld = !was || OLD_DEFAULT_VOICES.includes(was)
  const rate = settings.get('speakRate')
  const onOldRate = !rate || OLD_DEFAULT_RATES.includes(rate)
  settings.patch({
    voiceChoice: VOICE_CHOICE,
    ...(onOld ? { speakVoice: DEFAULT_VOICE } : {}),
    ...(onOldRate ? { speakRate: DEFAULT_RATE } : {})
  })
  if (onOld) console.log(`[wumpy] voice: ${DEFAULT_VOICE}, from ${was || 'the default'}`)
  if (onOldRate) console.log(`[wumpy] voice speed: ${DEFAULT_RATE}, from ${rate || 'the default'}`)
}

/** Where secrets live: no background agent reads these. */
const AGENT_SECRETS =
  /\.ssh[\\/]|id_(?:rsa|ed25519|ecdsa|dsa)\b|\.gnupg|keys\.bin|\.aws[\\/]|\.netrc|\.git-credentials|credentials\.json|(?:^|[\s/\\])\.env\b|\/etc\/shadow|\.password-store|keyring|Login Data|\bCookies\b|\.kdbx/i

/** The names above, or a wildcard reaching one: `cat ~/.ss?/id_*`. */
const touchesSecrets = (command: string): boolean => AGENT_SECRETS.test(command) || secretByWildcard(command) !== null

/**
 * How many background agents may work now: from the keys of the provider
 * the chat is on (see agentSlots). Keyless providers have nothing to share.
 */
function agentSlotsNow(): number {
  const provider = providerFor(activeModel())
  if (!provider || PROVIDERS[provider].keyless || !keys.available()) return 0
  return agentSlots(keys.count(provider))
}

/**
 * Where an agent goes when its model gave nothing: a build to the strongest
 * model up (see buildFallback), anything else to the quicker one, as a voice
 * turn would. Both agent runners - the panel's and the checks' - use it.
 */
function agentFallback(model: string, building: boolean): string | null {
  const usable = (id: string): boolean => !spentToday.has(id) && cloud.ready(id).ok
  const latencies = settings.get('latencies') ?? {}
  return (building ? buildFallback(model, latencies, usable) : null) ?? quickerModel(model, latencies, usable)
}

/** The best-seeing model on the same provider as `model`, ready now; null if none (see AgentDeps.seer). */
function agentSeer(model: string): string | null {
  const provider = providerFor(model)
  const seeing = CLOUD_MODELS.filter(
    (m) => m.id !== model && m.provider === provider && m.vision && m.vision.clean > 0 && seesMedia(m.id) && !spentToday.has(m.id) && cloud.ready(m.id).ok
  ).sort((a, b) => b.vision!.clean / b.vision!.of - a.vision!.clean / a.vision!.of)
  return seeing[0]?.id ?? null
}

function resolveModel(): string | null {
  const model = activeModel()
  return cloud?.ready(model).ok ? model : null
}

function assistantStatus(): AssistantStatus {
  const model = activeModel()
  const check = cloud?.ready(model)
  return { model, ready: Boolean(check?.ok), why: check?.ok ? '' : (check?.why ?? 'No key yet.') }
}

/**
 * A model for background work: titling, compaction, polishing a transcript.
 *
 * This used to be pinned to a local model however the tiers were set, for
 * three reasons that are worth keeping on the record now that it cannot be.
 *
 * Budget: each is a whole extra request, and Google's free tier counts
 * requests - about 25 a day on the newest Flash, measured by exhausting one.
 * Privacy: compaction sends the whole conversation, which by then may hold
 * command output and the contents of files, to a tier that trains on what it
 * is sent. Reliability: they run while the user is reading, so a rate limit
 * there must never surface as a failure.
 *
 * Only the first and third are still answerable. Codestral's free tier counts
 * tokens a minute rather than requests a day and reports 125 requests a
 * minute, so the budget argument is gone; a failed background call still
 * returns null and the caller carries on. The privacy one simply no longer
 * has an answer, which is the real cost of removing the local path.
 */
function backgroundModel(): string | null {
  /*
   * Not a model on this computer. A title or a summary sent to Ollama waits
   * behind the answer, and its different prompt pushes Wumpy's instructions
   * out of what Ollama has read, so the next message reads them all again -
   * minutes on a laptop. A hosted model does it if one is ready; otherwise
   * it is skipped, which every caller already handles.
   */
  const model = activeModel()
  if (providerFor(model) === 'ollama') return cloud?.ready(DEFAULT_MODEL).ok ? DEFAULT_MODEL : null
  return resolveModel()
}

/**
 * Which keyless providers' daemons are answering on this machine.
 *
 * Ollama has no key, so "configured" could never say whether it was there,
 * and everything treated it as ready the moment it was named. On a machine
 * without Ollama that meant the Gemma row was pickable, recommended in the
 * spoken shortlist, and probed by the ranker - and then every message to it
 * failed to connect. So it is asked: its OpenAI-style /models, on localhost,
 * at startup and every half minute after. Nothing listening is a refused
 * connection and costs nothing; a request about to be sent asks again
 * rather than trusting a stale "no" (CloudClient.freshLocal).
 */
const localUp = new Set<ProviderId>()
/** Settings → "Use Ollama" (WumpySettings.ollamaEnabled): off, Wumpy leaves Ollama alone. */
const ollamaOn = (): boolean => settings.get('ollamaEnabled') !== false
const OLLAMA_OFF_WHY = 'Ollama is turned off in Wumpy: Settings → "Use Ollama" turns it back on. Or pick another model with /model.'
/**
 * What those daemons have: the same /models answer, read instead of only
 * checked, so /model can list what is installed and not only the one Gemma
 * in the catalogue. Any `name:tag` already routed to Ollama; nothing listed
 * it, so a model on this laptop had to be typed by its exact name.
 */
let localModels: string[] = []
let localChecking: Promise<void> | null = null

function checkLocal(): Promise<void> {
  localChecking ??= (async () => {
    let changed = false
    const found: string[] = []
    for (const id of PROVIDER_IDS) {
      if (!PROVIDERS[id].keyless) continue
      /* Turned off in Settings: not even asked. */
      const up = id === 'ollama' && !ollamaOn() ? false : await fetch(`${PROVIDERS[id].base}/models`, { signal: AbortSignal.timeout(1500) })
        .then(async (r) => {
          if (!r.ok) return false
          found.push(...readLocalModels(await r.json().catch(() => null), id))
          return true
        })
        .catch(() => false)
      if (up === localUp.has(id)) continue
      changed = true
      if (up) localUp.add(id)
      else {
        localUp.delete(id)
        /* Stopped: what it had read is gone with it. */
        warmedFor = ''
      }
      console.log(`[wumpy] ${PROVIDERS[id].label} ${up ? 'is answering' : 'stopped answering'} on this machine`)
    }
    if (found.join('\n') !== localModels.join('\n')) {
      localModels = found
      changed = true
    }
    if (changed && panel) await refreshModels()
  })().finally(() => {
    localChecking = null
  })
  return localChecking
}

/**
 * Wumpy's instructions read into Ollama before the first message.
 *
 * A model on this computer reads the whole prompt before it says a word -
 * "taking longer than 2 minutes to respond to hi", which Ollama's own app
 * answers in 30 seconds because it sends no instructions. Ollama keeps what
 * it last read and reuses the part a new request starts with, so reading
 * them once ahead (one token of answer, thrown away) leaves the first real
 * message only its own words to read. Measured with the old local path: the
 * first question went from 30.6-36.2s of reading to 0.85-0.97s.
 *
 * Once per model while Ollama stays up; again after it restarts.
 */
let warmedFor = ''
/** The warm-up under way, and for which model: a message sent meanwhile waits for it (localTurnReady). */
let warming: { model: string; done: Promise<void> } | null = null
/** When a warm-up last failed, per model: not tried again for ten minutes, so a failing one never ties Ollama up. */
const warmFailed = new Map<string, number>()
const WARM_AGAIN_MS = 10 * 60_000
function warmLocal(check = false): Promise<void> {
  if (!ollamaOn()) return Promise.resolve()
  const model = activeModel()
  /* Read in once already - but is it still loaded? Ollama lets a model go
     after half an hour unused, or when another takes its place, and the
     message after that would load all of it again. Asked only when a message
     is likely (picked, Wumpy brought up), not every 30 seconds: that would
     keep the model in memory for as long as Wumpy runs. */
  if (check && warmedFor === model && !warming && turnStartedAt === null && providerFor(model) === 'ollama' && localUp.has('ollama'))
    return isLoaded(model).then((loaded) => {
      if (loaded !== false || warmedFor !== model || warming) return
      console.log(`[wumpy] ${model} is no longer loaded in Ollama: loading it again ahead of the next message`)
      warmedFor = ''
      return warmLocal()
    })
  if (providerFor(model) !== 'ollama' || !localUp.has('ollama') || warmedFor === model || turnStartedAt !== null) return Promise.resolve()
  if (warming) return warming.done
  if (Date.now() - (warmFailed.get(model) ?? 0) < WARM_AGAIN_MS) return Promise.resolve()
  warmedFor = model
  const assistant = currentAssistant()
  const system = assemblePrompt(promptShape(assistant, assistant.tools, []))
  const started = Date.now()
  const done = chatFetch('ollama', {
    method: 'POST',
    body: JSON.stringify({ model, stream: false, max_tokens: 1, messages: [{ role: 'system', content: system }, { role: 'user', content: 'hi' }] }),
    signal: AbortSignal.timeout(20 * 60_000)
  })
    .then(async (r) => (r.ok ? '' : `Ollama said ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`))
    .catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
    .then((why) => {
      const s = Math.round((Date.now() - started) / 1000)
      if (why) {
        warmedFor = ''
        warmFailed.set(model, Date.now())
        console.log(`[wumpy] could not read Wumpy's instructions into ${model} ahead of time (${s}s): ${why}`)
      } else {
        console.log(`[wumpy] read Wumpy's instructions into ${model} ahead of time (${s}s)`)
        void sayGraphics(model)
      }
    })
    .finally(() => {
      warming = null
    })
  warming = { model, done }
  return done
}

/**
 * Ollama's settings that follow Wumpy's (Windows): the built-in GPU while
 * "Use graphics for local models" is on, and two requests at once while
 * self-review is on, so the mentor runs in a slot of its own beside the chat
 * (main/ollamagpu.ts). Ollama is restarted when one changed; then the model
 * is loaded again ahead of the next message, and sayGraphics reports where
 * it landed.
 */
async function useGraphics(): Promise<void> {
  if (process.platform !== 'win32' || !ollamaOn()) return
  const gpu = settings.get('localGpu') !== false
  const review = settings.get('reflect') === true
  const changed = await applyOllamaEnv(ollamaEnv(gpu, review), localUp.has('ollama'), (line) => console.log(line))
  if (changed.length === 0) return
  /* Down until it answers again: waited for below, not loaded into a server still starting (a failed load is not tried again for ten minutes). */
  localUp.delete('ollama')
  warmedFor = ''
  graphicsSaid = ''
  const why: string[] = []
  if (changed.some((n) => n !== 'OLLAMA_NUM_PARALLEL')) why.push(gpu ? "to use this computer's graphics" : 'on the processor only')
  if (changed.includes('OLLAMA_NUM_PARALLEL'))
    why.push(review ? 'so self-review runs in a slot of its own beside your chat, on the same model' : 'back to one request at a time, now self-review is off')
  panel?.send(IPC.syncNote, `Restarted Ollama ${why.join(', and ')}. The model is loading again.`)
  for (let i = 0; i < 30 && !localUp.has('ollama'); i++) {
    await new Promise((r) => setTimeout(r, 1000))
    await checkLocal()
  }
  if (providerFor(activeModel()) === 'ollama') void warmLocal()
}

/** Where the model landed once loaded - graphics, processor or both - said in the chat when it changes. Windows only, where the trial is. */
let graphicsSaid = ''
async function sayGraphics(model: string): Promise<void> {
  if (process.platform !== 'win32' || !ollamaOn()) return
  const share = gpuShare(await ollamaPs(), model)
  if (share === null) return
  const line = gpuWords(model, share, settings.get('localGpu') !== false)
  if (line === graphicsSaid) return
  graphicsSaid = line
  console.log(`[wumpy] ${line.replace(/\*\*/g, '')}`)
  panel?.send(IPC.syncNote, line)
}

/**
 * Before a message goes to a model on this computer: if the warm-up is
 * reading Wumpy's instructions into that model right now, wait for it. Sent
 * alongside, the two would split the laptop between them and neither would
 * use what the other read - the message would read everything again, after
 * the warm-up, behind it in Ollama's queue.
 */
async function localTurnReady(model: string): Promise<void> {
  if (warming && warming.model === model) {
    console.log(`[wumpy] waiting for ${model} to finish reading Wumpy's instructions before sending`)
    await warming.done
  }
}

/** Why Ollama is not ready, when Wumpy has tried to start it (main/ollama.ts). */
let localWhy = ''
/**
 * Asks again, and when Ollama is installed but not running, starts it and
 * waits up to fifteen seconds for it to answer: "after I rebooted, Wumpy says
 * Ollama is not running, even when it's installed".
 */
async function wakeLocal(): Promise<void> {
  if (!ollamaOn()) {
    localWhy = OLLAMA_OFF_WHY
    return
  }
  await checkLocal()
  if (localUp.has('ollama')) {
    localWhy = ''
    return
  }
  /* Not answering in a second and a half is not "not running": asked once more, patiently, before starting another. */
  if (await ollamaAnswers()) {
    await checkLocal()
    if (localUp.has('ollama')) {
      localWhy = ''
      return
    }
  }
  const tried = startOllama((line) => console.log(line))
  localWhy = tried.why
  if (!tried.started) return
  for (let i = 0; i < 20 && !localUp.has('ollama'); i++) {
    await new Promise((r) => setTimeout(r, 750))
    await checkLocal()
  }
  if (localUp.has('ollama')) localWhy = ''
}

async function refreshModels(): Promise<void> {
  panel.send(IPC.assistantStatus, assistantStatus())
  tray?.refresh()
}

/**
 * The day's quota, but only when it is worth a sentence.
 *
 * Normally nothing, which is the point: this block is placed just behind the
 * user's latest turn and a line that changes every time is a line that can
 * never be cached. A count of requests remaining would do exactly that and
 * buy nothing - the model cannot act on 474 any differently from 473.
 *
 * What it cannot work out for itself is that something is running out. So
 * the line appears when a key has died or the pool is down to its last
 * quarter, and says what that means for the next few turns.
 */
function quotaFacts(): string[] {
  const model = activeModel()
  const provider = providerFor(model)
  if (!provider) return []
  const pool = cloud.poolFor(model, perKeyCapFor(usage.today(), model, provider))
  if (!pool || pool.keys === 0) return []

  const low = pool.remaining !== null && pool.cap > 0 && pool.remaining <= pool.cap * 0.25
  if (!low && pool.spent === 0 && pool.ready > 0) return []

  const back = new Date(pool.resetAt).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit'
  })
  if (pool.ready === 0) {
    return [
      `- Today's free allowance for ${model} is gone on all ${pool.keys} keys; ` +
        `it comes back at ${back}. Another model may still have some.`
    ]
  }
  return [
    `- Free allowance for ${model}: ${pool.ready} of ${pool.keys} keys still have some` +
      (pool.spent ? `, ${pool.spent} spent for today` : '') +
      `, resetting at ${back}. Keep answers brief if the user is working through something long.`
  ]
}

/**
 * The live facts block, built in exactly one place.
 *
 * Deliberately no clock time and no message count. Both changed on every turn
 * and bought nothing, while making this block differ each time.
 */
/**
 * How the person is talking to Wumpy this turn: through the earbuds, or at
 * the screen.
 *
 * A voice turn reads the answer aloud and skips everything that is not
 * prose, so an answer written for the screen - a table, a list of steps, a
 * link - arrives as a few disconnected words or as silence. The model cannot
 * tell from the text alone: a dictated question and a spoken one look the
 * same. So the app, which knows, says. Both ways round, because a chat that
 * was on the earbuds a minute ago should go back to normal answers once the
 * person is typing again.
 */
/*
 * A tone, asked for lightly: "add like kind of a tone to the AI... just don't
 * make it too heavy. And make it fast, quick, responsive... I also need a bit
 * of smartness, because that's the whole point of it." So one line of
 * character, the same on the screen and in the ear, and the rest is about
 * getting to the answer.
 */
const TONE =
  '- Tone: a sharp, easygoing friend - warm, quick, a light touch of humour when it fits, never chatty. No emoji unless they ask.'

/*
 * A memory for games, which a model does not have: "we were playing hangman
 * and I told it to give me a word with vowels, but it kept on saying that no
 * vowels". The word it chose was gone by the next turn, so every guess was
 * checked against one it was making up. See @shared/kept.
 */
const KEEP = [
  "- Games: whatever they must not see yet - a hangman word, a number to guess, a riddle's answer -",
  '  goes in <keep>...</keep> at the very start of your reply. It is never shown or read aloud, and',
  '  you will see it again next turn; without it, you will have forgotten what you chose. Rewrite it',
  '  whole in EVERY reply of the game - for hangman: the word, its letters numbered by place',
  '  ("1 P, 2 L, 3 A, 4 N, 5 E, 6 T"), the letters guessed, the misses. Check a guess against',
  '  the numbered letters, never from memory, and build the board from them every time: a letter',
  '  guessed shows at each place it has, every other place is a blank.'
]

function channelFacts(handsFree: boolean): string[] {
  if (!handsFree)
    return ['- The user is at the screen, reading your answers (not on their earbuds).', TONE, ...KEEP]
  return [
    '- RIGHT NOW THE USER IS ON THEIR EARBUDS, not looking at the screen. They spoke this, and',
    '  your answer will be read aloud to them. Only plain prose is read: code, tables and links',
    '  are skipped. So answer like a person talking - one to three short sentences, plain words,',
    '  no markdown, no lists, no headings, no emoji.',
    TONE,
    '- Lead with the answer itself: "Five." - not "The answer to two plus three is five." Your first',
    '  sentence is spoken while you are still writing the rest, so make it the one that matters.',
    '  No filler, no "Great question", no repeating the question back.',
    '- Write numbers as digits - "3.14159", "64", "2026", "15%", "$1,200" - never spelled out:',
    '  the voice reads digits correctly, and they are far shorter to write. Units and other',
    '  abbreviations in words: "64 gigabytes", not "64 GB". Round numbers unless the exact figure is',
    '  the point; when they ask for many digits or a long list, give it in one compact sentence.',
    '- Your voice is called Jason, so they may call you that, or something speech recognition',
    '  made of it: it is not part of the question.',
    ...KEEP,
    '- In a letter game, a letter they say is often written as a word: "you" for U, "see" for C,',
    '  "why" for Y, "oh" for O, "are" for R, "tea" for T, "bee" for B, "and E" for "an E". Write a',
    '  letter as a capital on its own ("O"), and the board as blanks and letters: "_ _ O _".',
    '- Their words came through speech recognition on earbuds and are often a little off,',
    '  technical words most: "a specie" for "a PC", "thing pad" for "ThinkPad", "a clean bottle"',
    '  for "a clear bottle". Read it by how it sounds and by what you were just talking about, as',
    '  something said to a computer assistant, and answer that - without remarking on the',
    "  mishearing. Only if no reading makes sense, say you didn't catch that, in a few words.",
    '- This is a back-and-forth conversation: they reply straight away by talking, and can talk',
    '  over you to stop you. So keep each answer short and let them steer - a quick question back',
    '  is fine when you need one. No closing offers ("Want me to...?", "Anything else?") unless',
    '  it is clearly the next step.',
    '- If your last answer looks cut short and they have said something new, they talked over you',
    '  on purpose: answer the new thing, and do not pick the old answer back up unless they ask.',
    '- A skill run here keeps its method but not its layout: say its result in this spoken shape -',
    '  detect-ai is the share and the most suspicious passage, grade is the grade and the one change',
    '  that matters most - and offer the full version on screen in a few words. Name a skill',
    '  the way they would say it: "use humanize on it", never "/humanize".',
    '- Commands still work. When the answer depends on this computer, propose ONE command as',
    '  usual. Its # line is what they hear as the question ("Can I <# line>?") and they answer',
    '  yes or no out loud - so write it as a short plain action: "# Check how full the disk is".',
    '- When output comes back, say what it means in a sentence. Never read output, paths or',
    '  numbers with many digits aloud unless they asked for exactly that.',
    '- If something needs their eyes or a click, say so in a sentence: they will look later.'
  ]
}

/**
 * This chat's background agents, as facts: what is working, what is done
 * and handed back. So "how's it going?" is answered from the app's own
 * record rather than from the model's memory of having started one.
 */
function agentFacts(chatId: string | null | undefined): string[] {
  if (!chatId || !agents) return []
  const mine = agents.forChat(chatId)
  const slots = agentSlotsNow()
  if (!mine.length) return []
  const age = (ms: number): string => (ms < 90_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)}m`)
  const lines = mine.slice(-8).map((a) => {
    const how =
      a.status === 'done'
        ? `finished after ${age((a.endedAt ?? Date.now()) - a.startedAt)}; its report was handed to you`
        : a.status === 'failed'
          ? `failed: ${a.doing.replace(/^failed: /, '')}`
          : a.status === 'stopped'
            ? 'stopped by the user'
            : `${a.status === 'queued' ? 'waiting for a free key' : a.doing}, ${age(Date.now() - a.startedAt)} so far`
    return `  ${a.number}. "${a.title}" - ${how}`
  })
  return [`- Background agents in this chat (up to ${slots} at once):`, ...lines]
}

/**
 * A build asked for and not yet handed to an agent: said beside the message
 * (see asksToBuild). Not once an agent has been asked for since - its report
 * coming back is to be saved, not built again.
 */
function buildFacts(messages: ChatRequest['messages']): string[] {
  if (agentSlotsNow() <= 0) return []
  const text = (m: ChatRequest['messages'][number]): string => (typeof m.content === 'string' ? m.content : '')
  const recent = messages.slice(-4)
  /* Something already built here by an agent: a change to it may name no game. */
  /* A build agent only: after one that looked something up, "can you show
     my ssh keys" was read as a change to a game. */
  const built = messages.some(
    (m) => m.role === 'assistant' && agentAsks(text(m)).some((a) => isBuild(`${a.title}\n${a.brief}`))
  )
  let ask: 'make' | 'change' | null = null
  for (let i = recent.length - 1; i >= 0 && !ask; i--) {
    const m = recent[i]
    if (m.role !== 'user') continue
    if (/^(?:I ran that command|That command|Wumpy (?:loaded|checked)|Background agents? )/.test(text(m))) continue
    ask = asksToBuild(text(m), built)
    if (ask && recent.slice(i + 1).some((later) => later.role === 'assistant' && /\x60\x60\x60\s*wumpy-agent/.test(text(later)))) return []
    break
  }
  if (!ask) return []
  return [
    ask === 'make'
      ? '- They are asking for something to be built. Start a background agent for it now (a wumpy-agent block) - never write it in your reply, and never check the folder first: a write makes its folder.'
      : '- They are asking for a change to something built. Start a background agent for it now (a wumpy-agent block), with the file\'s full path in the brief so it reads the file - never rewrite it in your reply, and never look at it first. What they say about how it plays is the truth, over any earlier report: "cars don\'t kill me" means they do not. Put what they saw in the brief.'
  ]
}

/** A model on this computer with quick replies on (WumpySettings.localQuick): a few hundred tokens of instructions and facts. */
function quickLocal(): boolean {
  return providerFor(activeModel()) === 'ollama' && settings.get('localQuick') !== false
}

function factsFor(
  chatTitle: string | null,
  actions: string[] = [],
  handsFree = false,
  messages: ChatRequest['messages'] = [],
  chatId: string | null = null,
  stopAt: number | null = null,
  incognito = false
): string {
  /* Everything they have said in this chat, for the skills that came up. */
  const lastReplyOf = (list: ChatRequest['messages']): string => {
    const reply = [...list].reverse().find((m) => m.role === 'assistant')
    return typeof reply?.content === 'string' ? reply.content : ''
  }
  /* What THEY typed - stamped with sentAt by the panel - and not the app's
     own reports, which only bring a skill in by accident (@shared/skills
     activeSkills). A caller that stamps nothing is taken at its word. */
  const stamped = messages.some((m) => m.role === 'user' && typeof m.sentAt === 'number')
  const said = messages
    .filter((m) => m.role === 'user' && (!stamped || typeof m.sentAt === 'number'))
    .map((m) => (typeof m.content === 'string' ? m.content : ''))
  const now = new Date()
  /* Quick replies on a local model: the date, where commands run, and what
     they asked it to remember - not the folders, skills or style, which a
     laptop would spend most of a minute reading on every message. */
  if (quickLocal()) {
    return [
      `Facts: today is ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`,
      ...(messages.some((m) => typeof m.sentAt === 'number') ? ['- Their messages start with [sent <day>, <time>], added by the app; the newest is now. Never write one yourself.'] : []),
      process.platform === 'win32'
        ? `- Windows; commands run from ${settings.get('shellCwd') || homedir()}.`
        : `- Arch Linux (Omarchy, Hyprland); commands run in bash from ${settings.get('shellCwd') || homedir()}.`,
      ...(incognito ? ['- Incognito chat: nothing is remembered from it.'] : notes.forPrompt()),
      ...actions
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [
    'Facts about right now. If the user asks about any of these, just state the answer.',
    `- Today is ${now.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    })}.`,
    /* See @shared/sent: what the stamps are, and what a gap in them means. */
    ...(messages.some((m) => typeof m.sentAt === 'number')
      ? [
          '- Each message they wrote starts with [sent <day>, <time>], added by the app: when they sent',
          '  it. The newest one is the time now. Never write a stamp yourself. A gap means they were',
          '  away: after one, what a command showed before it may have changed - check again rather than',
          '  rely on it - and the subject may have moved on.'
        ]
      : []),
    `- This chat is titled ${chatTitle ? `"${chatTitle}"` : 'untitled so far'}.`,
    process.platform === 'win32'
      ? `- The user is on Windows. Commands run from ${settings.get('shellCwd') || homedir()}.`
      : `- The user is on Omarchy (Arch Linux, Hyprland). Commands run in bash from ${settings.get('shellCwd') || homedir()}.`,
    // Resolved by asking Windows at startup, not guessed. Documents,
    // Pictures and Desktop are redirected to OneDrive here, and the model
    // guessed $env:USERPROFILE\Documents - which returned an empty stdout
    // and an empty stderr, so the wrong folder was indistinguishable from
    // an empty one.
    ...folderFacts(),
    ...channelFacts(handsFree),
    ...styleFacts(settings.get('talkStyle'), settings.get('imageStyle')),
    ...agentFacts(chatId),
    ...(stopAt ? deadlineFact(stopAt, now.getTime()) : []),
    // One file the user owns, carried from chat to chat. See context.ts.
    /* Not in an incognito chat: nothing from memory comes in, and nothing
       goes to it - as in Claude's. */
    ...(incognito
      ? [
          '- This is an INCOGNITO chat: it is not saved, and their memory is neither shown to you nor added to.',
          '  <remember> and <forget> do nothing here; asked to remember something, say so, and that a normal chat can.'
        ]
      : notes.forPrompt()),
    /* "Remember that I prefer celsius" was answered "Got it - celsius it
       is" and nothing was kept: the rule is in the instructions, far above.
       Said here, beside the message it is about, when it is about this. */
    ...(!incognito && asksToKeep(said[said.length - 1] ?? '')
      ? [
          '- If they just asked you to remember something, said how they want things from now on, or corrected',
          '  how you answer, put it in <remember>one short fact about them</remember> in your reply, or it is',
          '  not kept for later chats.'
        ]
      : []),
    ...buildFacts(messages),
    // Their skills: one line each, and the whole of any that came up. See skills.ts.
    ...(skills?.forPrompt(said, lastReplyOf(messages)) ?? []),
    /* The samples for a skill brought up by what they just said ("grade my
       essay"), on that turn: a run as a command carries its own. */
    ...(skills && samples
      ? skills
          .triggeredBy(said[said.length - 1] ?? '')
          .map((name) => samples?.forRun(name, said[said.length - 1] ?? '', true) ?? '')
          .filter(Boolean)
          .flatMap((block) => block.split('\n').map((l) => `    ${l}`))
      : []),
    // A guess in a game of hangman, checked here rather than by the model. See hangman.ts.
    ...hangmanFacts(messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : '' }))),
    // Silent unless something is running out. See quotaFacts.
    ...quotaFacts(),
    // Written by the code that performed them, not recalled by the model.
    // Asked whether it had opened Spotify, the model denied it three times -
    // the app had the receipt and was not showing it.
    ...actions
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * The system prompt, built in exactly one place.
 *
 * It was built twice - once to prime the cache at startup, once per turn - and
 * the two copies had already drifted: only one filtered out the empty string
 * left behind when web search is off. With search off they differed by a blank
 * line, which is enough for llama.cpp to find no common prefix and re-process
 * the whole preamble on every single turn. Nothing would look wrong; it would
 * just be slow for a reason nobody could see.
 */
/*
 * The sections and their order moved to @shared/assistant, so the panel can
 * measure the preamble instead of treating it as free. This is now only the
 * mapping from settings to that shape - which is the part that belongs here,
 * because settings do.
 */
/**
 * The vision model that can answer right now, or null.
 *
 * Null is the ordinary case for a model that can already see, and for one
 * that cannot when there is no key for the eye's provider - in which case
 * a look is names-only exactly as it was.
 *
 * Module scope rather than inside registerIpc, because the preamble has to
 * ask the same question: a model that is going to be handed a description
 * of the screen must be told that is what happens. Two copies of this
 * expression is exactly the drift that `systemPromptFor` exists to stop.
 */
function readyEye(): CloudModel | null {
  return eyeReady(activeModel(), keys.configured())
}

function promptShape(
  assistant: Assistant,
  scope: 'none' | 'read' | 'full',
  needs?: readonly Capability[]
): PromptShape {
  const engine = settings.get('searchEngine')
  return {
    scope,
    base: assistant.systemPrompt,
    search: settings.get('searchEnabled'),
    screen: settings.get('screenEnabled'),
    browser: settings.get('browserEnabled'),
    /*
     * Only when there is a pool to talk about, and only when the model being
     * answered with is actually counted that way.
     *
     * It used to ask whether any Google key existed, which was the same
     * question while Google was the only thing offered. It is not now: on
     * NVIDIA the budget is per minute with no daily allowance to run out, so
     * five lines about rotating daily keys and `/usage` would be advice
     * about a limit this turn cannot hit - paid for on every single turn.
     */
    quota: providerFor(activeModel()) === 'google' && keys.count('google') > 0,
    /* So it can say which, instead of guessing from the last card it saw.
       Validated here rather than trusted: the settings file is typed as a
       string and a hand-edited one may say anything. */
    engine: isSearchEngine(engine) ? engine : DEFAULT_ENGINE,
    needs,
    /* An environment variable as well, because the benchmarks set it and a
       bench should not have to write the user's settings file to run. */
    lean: settings.get('leanPrompt') || process.env.WUMPY_LEAN === '1' || providerFor(activeModel()) === 'ollama',
    local: providerFor(activeModel()) === 'ollama',
    quick: quickLocal(),
    platform: process.platform === 'linux' ? 'linux' : process.platform === 'darwin' ? 'darwin' : 'win32',
    hands: LinuxDesktop.available(),
    /* Which of the two screen sections is true for this model. The bytes are
       dropped for the ones that cannot read them, so promising a photograph
       would describe a turn that cannot happen. */
    sees: seesMedia(activeModel()),
    /*
     * And whether a vision model is standing in for it.
     *
     * The same rule as `sees`, one turn later. A blind model with an eye
     * configured is handed a written description of the screen alongside
     * the control list, and NAMES_PROMPT tells it the opposite - that it
     * cannot know how anything looks and should say so. That is the first
     * bug inverted: the app used to promise a picture and send none, and
     * now it sends a description the prompt says will not arrive.
     */
    eye: readyEye() !== null,
    /* With commands on or off: an agent that cannot look at the machine can
       still write, review and work things out. */
    agents: agentSlotsNow()
  }
}

/**
 * The preamble for this turn.
 *
 * `needs` is worked out from the messages as they will be SENT - after the
 * picture trimming, so a screenshot that is no longer going out is not a
 * reason to send 1,546 tokens of aiming rules. Without messages it falls back
 * to everything, which is what the benchmarks and the first-run path want.
 */
function systemPromptFor(
  assistant: Assistant,
  scope: 'none' | 'read' | 'full',
  sent?: ReturnType<typeof withContext>
): string {
  return assemblePrompt(promptShape(assistant, scope, sent ? needsFor(sent) : undefined))
}

/**
 * The sampling for one turn: the assistant's own, unless a skill in use sets
 * a temperature (see @shared/skills skillTemperature). Only what they typed
 * counts, the same as for which skills came up.
 */
function turnOptions(assistant: Assistant, messages: ChatRequest['messages']): Assistant['options'] {
  const stamped = messages.some((m) => m.role === 'user' && typeof m.sentAt === 'number')
  const said = messages
    .filter((m) => m.role === 'user' && (!stamped || typeof m.sentAt === 'number'))
    .map((m) => (typeof m.content === 'string' ? m.content : ''))
  const warm = skills?.temperatureFor(said)
  return typeof warm === 'number' ? { ...assistant.options, temperature: warm, top_p: 0.95 } : assistant.options
}

/**
 * The assistant as currently configured.
 *
 * Built per turn rather than held as a constant because the two things that
 * shape it - which model, and whether shell is on - are settings the user can
 * change between questions.
 */
function currentAssistant(): Assistant {
  return assistantFor(activeModel(), settings.get('shellEnabled'), settings.get('thinking'))
}

/**
 * Warming is gone with the local path, and that is a real loss worth naming.
 *
 * Priming Ollama's KV cache with exactly the preamble the next turn would
 * send took the first question from 30.6-36.2s of prefill to 0.85-0.97s -
 * the largest single speed-up ever measured in this app. None of it applies
 * to a hosted model: there is no load to skip and no cache of ours to prime,
 * and the first-token cost is a round trip, which no amount of priming
 * shortens. Measured on Codestral that round trip is 0.51s, which is why
 * losing the warm-up does not cost anything the user can feel.
 */

/* ----------------------------------------------------------------- hotkeys */

function applyHotkeys(): void {
  const intercepted = hotkeyState.intercepted
  hotkeyState = registerHotkeys(settings.get('hotkeys'), () => panel.toggle())
  // The low-level hook is owned separately; preserve what it already claimed.
  hotkeyState.intercepted = intercepted

  if (hotkeyState.active) {
    console.log(`[wumpy] accelerator active: ${hotkeyState.active}`)
  } else if (hotkeyState.failed.length > 0) {
    console.warn('[wumpy] no accelerator could be registered:', hotkeyState.failed.join(', '))
  }
  // An empty candidate list is the default and not worth a warning: Win+C comes
  // from the low-level hook, so extra accelerators are opt-in.
  tray?.refresh()
  panel.send(IPC.hotkeyState, hotkeyState)
}

/**
 * The one shortcut that shows and hides the panel, on every machine: Alt+J.
 *
 * "Remove all other shortcuts other than ALT J" (29 November 2026). On Linux
 * the Hyprland binding in ~/.config/hypr/bindings.lua catches it and this is
 * the label; on Windows the helper swallows it in --alt mode, which also
 * stops claiming the Copilot key. It was Super+D / Win+Y the day before, and
 * Win+Z, Win+Shift+Z, Win+Shift+D and Win+C before that.
 */
const TOGGLE_KEY = 'J'
const TOGGLE_LABEL = `Alt+${TOGGLE_KEY}`

/**
 * Claims Alt+J through the helper process. Omarchy gets it through a
 * Hyprland binding instead.
 * The helper sits below the shell, so the keystroke never reaches anything
 * else. The dedicated Copilot key is no longer claimed.
 */
async function startLowLevelHook(): Promise<void> {
  /* Linux has no keyboard hook to install: Hyprland owns the keys, and a
     binding there runs `wumpy --toggle` (see the README). */
  if (process.platform === 'linux') {
    hotkeyState.intercepted = TOGGLE_LABEL
    return
  }
  /* Alt+J, the one shortcut (see TOGGLE_KEY). The hook swallows the
     keystroke, so whatever an app does with Alt+J gives way to Wumpy, and
     its Ctrl tap afterwards stops the Alt release opening a menu bar. */
  lowLevelHook = new LowLevelHook(TOGGLE_KEY, () => panel.toggle(), false, true)
  const ok = await lowLevelHook.start()
  hotkeyState.intercepted = ok ? TOGGLE_LABEL : null
  if (!ok) {
    lowLevelHook = null
    console.warn(`[wumpy] ${TOGGLE_LABEL} interception unavailable; use the tray icon`)
  } else {
    /**
     * The helper takes the foreground, not Wumpy.
     *
     * Windows grants that right to whoever received the keystroke, and that
     * is the helper - Wumpy only hears about the press afterwards, down a
     * pipe, by which time the right is gone. So the panel shows itself and
     * then asks the helper to hand it the keyboard.
     */
    const hook = lowLevelHook
    panel.setActivator((hwnd) => hook.activate(hwnd))
  }
  tray?.refresh()
  panel.send(IPC.hotkeyState, hotkeyState)
}

/* --------------------------------------------------------------------- IPC */

function registerIpc(): void {
  ipcMain.handle(IPC.settingsGet, () => settings.all())

  // Whoever changed them - the panel, the tray menu - every window hears about
  // it, so what the status bar shows is what this process will actually do.
  settings.onChange((next) => panel.send(IPC.settingsChanged, next))

  /**
   * And the timeline hears about it too, from the same place.
   *
   * Written off a DIFF rather than off the commands, because the commands
   * are not the only writer: the tray menu sets the approval mode with no
   * window open, the panel patches the dock when the hotkey moves it, and
   * the Google migration changed the model on one boot and told nobody. A
   * journal built from `/model` and friends would have been silent for
   * exactly the changes nobody saw happen.
   *
   * The latencies the ranker writes every few minutes are not in the
   * watched list, so a sweep does not produce nine lines of noise here -
   * it produces one 'rank' line of its own. See @shared/journal.
   */
  let known = settings.all()
  settings.onChange((next) => {
    for (const change of diffSettings(known, next)) journal.add(change.kind, change.what)
    /* A model on this computer just picked: start loading it and reading
       Wumpy's instructions into it now, not at the first message - and again
       when picked a second time after Ollama let it go. */
    const switched = next.model !== known.model
    const graphics = (next.localGpu !== false) !== (known.localGpu !== false) || (next.reflect === true) !== (known.reflect === true)
    const ollamaSwitched = (next.ollamaEnabled !== false) !== (known.ollamaEnabled !== false)
    known = next
    if (ollamaSwitched) void switchOllama(next.ollamaEnabled !== false)
    else if (switched && providerFor(next.model) === 'ollama') void warmLocal(true)
    if (graphics) void useGraphics()
  })

  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<WumpySettings>) => {
    /* The dino best only goes up: a score from this device that crossed a
       higher one arriving from another is dropped, not written over it. */
    if (patch.dinoHigh !== undefined && !(patch.dinoHigh > (settings.get('dinoHigh') || 0))) {
      const { dinoHigh: _lower, ...rest } = patch
      patch = rest
    }
    const next = settings.patch(patch)
    if (patch.hotkeys) applyHotkeys()
    if (patch.tallWidth || patch.compactWidth || patch.compactHeight) panel.applyGeometry()
    if (patch.launchAtLogin !== undefined) syncLaunchAtLogin(patch.launchAtLogin)
    /* From the Settings tab's switches: Wi-Fi sync starts or stops with its switch, GitHub syncs once turned on. */
    if (patch.lanSync === false) lanSync.stop()
    if (patch.lanSync === true && lanSync.peers().length) void lanSync.start()
    if (patch.skillSync === true) void syncInBackground('turned on')
    if (patch.model) void refreshModels()
    /* Turning dictation on warms the transcriber there and then, rather
       than leaving the first press of the key to pay for a Python
       process and a model load. Same warm-up as at startup; see where
       Speech is constructed for why it is worth doing early. */
    if (patch.voiceEnabled === true) {
      void speech.start().then(() => panel.send(IPC.voiceStatusChanged, voiceStatus()))
    }
    tray?.refresh()
    return next
  })

  ipcMain.handle(IPC.assistantStatus, () => assistantStatus())

  ipcMain.handle(IPC.chatSend, async (_e, req: ChatRequest) => {
    const assistant = currentAssistant()
    /* Ollama asked, and started if it is installed and stopped, before it is
       called unreachable: this used to decide from the last poll, and then
       told someone on a local model to go and get an "Ollama key". */
    const wantedProvider = providerFor(activeModel())
    if (wantedProvider && PROVIDERS[wantedProvider].keyless && !localUp.has(wantedProvider)) await wakeLocal()
    const model = resolveModel()
    if (model && providerFor(model) === 'ollama') await localTurnReady(model)

    if (!model) {
      // Not a missing install any more - there is nothing to install. It is a
      // missing key, so say which one and where to get it.
      const wanted = activeModel()
      const provider = providerFor(wanted)
      panel.send(IPC.chatError, {
        requestId: req.requestId,
        message: provider && PROVIDERS[provider].keyless
          ? (cloud?.ready(wanted).why ?? `${PROVIDERS[provider].label} is not running on this computer.`)
          : provider
          ? `${wanted} needs a ${PROVIDERS[provider].label} key. ` +
            `Add one with \`/key ${provider} <key>\`, or get one at ${PROVIDERS[provider].keyUrl}`
          : `${wanted} is not a model Wumpy knows how to reach. Pick one with /model.`
      })
      return
    }

    const scope = assistant.tools
    // The model is told what it can do in this tier, both ways round: with the
    // shell rules when it can act, and with an explicit "you cannot, say so"
    // when it cannot. Without the second half it invents having checked.
    // The system prompt must stay byte-identical between turns.
    //
    // llama.cpp reuses the KV cache for the longest common prefix of a request.
    // Live facts (the clock, the chat title) change every turn, so putting them
    // here invalidated the cache for the whole prompt *and* the conversation
    // behind it. Measured on llama3.2:3b with a 262-token prompt: 6-8s of
    // prefill per turn with volatile text first, 1.2-1.6s with it last, and
    // 165ms when the prefix is untouched. The facts now go in just ahead of the
    // latest question, so only they and that question are reprocessed.
    /* Built once, from the messages that are actually going out, and reused
       for every attempt including the fallback - so a retry cannot quietly
       send a different preamble from the one the meter counted. */
    const sending = withContext(req)
    await lendEyes(sending)
    const systemPrompt = systemPromptFor(assistant, scope, sending)

    // Stand aside for the duration of the turn: tokens matter more than UI.
    priority.yieldToModel()
    /* And the background ranking stops dead, mid-request if it is in one.
       Not after this model, not at the next tick: the user is waiting. */
    turnStartedAt = Date.now()
    ranker.cancel()

    /**
     * Runs one turn on one model, and says whether the local model should be
     * asked the same question instead.
     *
     * Resolves to the fallback model when the hosted one could not answer for
     * a reason the local one does not share - a quota, a throttle, a dropped
     * connection - and to null in every other case, including success.
     */
    /** Why the first attempt gave up, so the announcement can say so truthfully. */
    let fallbackWhy = 'could not answer'
    /**
     * The model turned out not to read pictures, which is not a failed turn.
     *
     * Every model is born sighted here (see seesMedia), so the first picture
     * sent to one that cannot read them is refused - as a 400, or, on NVIDIA,
     * as "Internal server error" inside a 200. That used to be the end of it:
     * the bytes were dropped and the model answered "I cannot see the image
     * you attached", which is true, useless, and not what the app can do.
     *
     * It can borrow eyes. `lendEyes` has been here all along for models the
     * catalogue already knew were blind; this is the turn that finds out, and
     * it now gets the same treatment instead of being spent on an apology.
     */
    let blind = false

    async function attempt(on: string, announce: string | null, patient = true): Promise<string | null> {
      let streamed = false
      let fallbackTo: string | null = null
      /* No emoji, unless their message is about them (@shared/noemoji). */
      /* What they typed: not an agent's report or a screenshot Wumpy sent, which
         can hold an emoji the person never asked for. Theirs carry sentAt. */
      const stamped = req.messages.some((m) => m.role === 'user' && typeof m.sentAt === 'number')
      const lastSaid = [...req.messages].reverse().find((m) => m.role === 'user' && (!stamped || typeof m.sentAt === 'number'))?.content
      const noEmoji = emojiFilter(wantsEmoji(typeof lastSaid === 'string' ? lastSaid : ''))

      /* A voice turn's model gets VOICE_FIRST_TOKEN_MS to start, when there
         is a quicker one to hand it to (see @shared/voicequick). */
      let gaveUp = false
      const quicker =
        !patient && req.context.handsFree === true
          ? quickerModel(on, settings.get('latencies') ?? {}, (id) => !spentToday.has(id) && cloud.ready(id).ok)
          : null
      const watchdog = quicker
        ? setTimeout(() => {
            if (streamed) return
            gaveUp = true
            console.log(`[wumpy] ${on} said nothing in ${VOICE_FIRST_TOKEN_MS}ms of a voice turn; asking ${quicker}`)
            cloud.abort(req.requestId)
          }, VOICE_FIRST_TOKEN_MS)
        : null

      if (announce) {
        panel.send(IPC.chatDelta, { requestId: req.requestId, content: announce })
      }

      await cloud.chat(
        req.requestId,
        on,
        sending,
        {
          thinking: assistant.thinking,
          options: turnOptions(assistant, req.messages),
          maxTurnMs: settings.get('maxTurnMs'),
          systemPrompt
        },
        {
          onDelta: (delta) => {
            if (gaveUp) return
            if (delta.content || delta.thinking) streamed = true
            const content = delta.content ? noEmoji(delta.content) : delta.content
            panel.send(IPC.chatDelta, { requestId: req.requestId, ...delta, content })
          },
          onDone: (stats) => {
            /* Aborted by the watchdog: not the end of the turn, which goes
               on with the quicker model. */
            if (gaveUp) return
            const rest = flushEmojiFilter(noEmoji)
            if (rest) panel.send(IPC.chatDelta, { requestId: req.requestId, content: rest })
            // Counted here rather than inside either client, so both are
            // counted the same way and neither knows a usage store exists.
            usage.add({
              model: on,
              via: providerFor(on) ?? 'unknown',
              promptTokens: stats.promptTokens,
              completionTokens: stats.completionTokens,
              generatingMs:
                stats.tokensPerSecond && stats.completionTokens
                  ? (stats.completionTokens / stats.tokensPerSecond) * 1000
                  : 0
            })
            panel.send(IPC.chatDone, { requestId: req.requestId, ...stats })
          },
          onError: (message, failure) => {
            if (gaveUp) return
            /* Not an error the user has anything to do about: the picture
               was refused, the model is now on record as text-only, and the
               turn is about to be asked again with a description in place of
               the bytes. Nothing has been streamed - the sender only reports
               this before the first token. */
            if (failure?.kind === 'blind') {
              blind = true
              return
            }
            usage.add({
              model: on,
              via: providerFor(on) ?? 'unknown',
              error: true,
              limited: failure?.kind === 'limit',
              // "Out for the day" rather than "slow down": the request count
              // at this moment is the only cap figure anyone here can trust,
              // since the published ones contradict each other.
              exhausted:
                failure?.kind === 'limit' &&
                (failure.spent === true || /quota|used up|free quota/i.test(message)),
              // What the KEY had spent, which is the per-project cap. The
              // pool's own total is twenty times that with twenty keys.
              exhaustedAfter: failure?.afterRequests
            })

            /* The flag when the sender set one, the words when it did not:
               classifyLimit still reports a single key's exhaustion in prose. */
            if (
              failure?.kind === 'limit' &&
              (failure.spent === true || /used up its free requests/.test(message))
            ) {
              spentToday.add(on)
            }
            // A model the provider will not generate with is worse than
            // spent: it will never work today or any other day, so it must
            // not be offered as somewhere to step sideways to.
            if (failure?.kind === 'unusable') spentToday.add(on)

            /**
             * Sideways before down.
             *
             * The daily cap is per model, so when one Gemini is out another
             * usually is not - measured, on the same key in the same minute.
             * Dropping to a 3.8B local model while a perfectly good hosted
             * one sits unused throws away the reason for being here at all.
             */
            const sibling = failure?.kind === 'limit' ? siblingModel(on, spentToday) : null
            const elsewhere = sibling && cloud.ready(sibling).ok ? sibling : null
            /**
             * Only when nothing has been said yet.
             *
             * Half an answer from one model followed by a whole one from
             * another is not a fallback, it is two answers stitched together,
             * and the user would have no way to tell where the seam is. A
             * rate limit always fails before the first token, so this costs
             * nothing in the case it exists for.
             */
            if (settings.get('apiFallback') && failure?.elsewhere && elsewhere && !streamed) {
              fallbackTo = elsewhere
              fallbackWhy =
                failure.kind === 'network'
                  ? 'could not be reached'
                  : failure.kind === 'unusable'
                    ? 'is not available on this key'
                    : spentToday.has(on)
                      ? 'is out of free requests for today'
                      : 'is rate limited'
              return
            }

            panel.send(IPC.chatError, { requestId: req.requestId, message })
          }
        }
      )
      if (watchdog) clearTimeout(watchdog)
      if (gaveUp && quicker) {
        fallbackWhy = `had not started after ${VOICE_FIRST_TOKEN_MS / 1000}s`
        return quicker
      }
      return fallbackTo
    }

    let fallback = await attempt(model, null, false)

    /**
     * The picture was refused, so it is looked at by something that can.
     *
     * One extra request per model per session, which is what the optimistic
     * default costs and was always going to cost. `seesMedia` is false from
     * here on, so this cannot repeat and the bytes do not go out again -
     * `lendEyes` turns them into a description, and `wireMessage` says the
     * picture was not sent if there was no eye to borrow.
     *
     * The same systemPrompt as the first attempt, deliberately: it was built
     * once from these messages, the meter counted it, and a second preamble
     * mid-turn is the thing the comment above it exists to prevent.
     */
    if (blind) {
      blind = false
      const eye = await lendEyes(sending)
      fallback = await attempt(
        model,
        `_${model} cannot read pictures` +
          (eye ? ` — ${eye.label} looked at it instead.` : ', and nothing here can.') +
          `_${String.fromCharCode(10, 10)}`
      )
    }

    if (fallback) {
      /**
       * Said out loud, every time, before the second answer starts.
       *
       * Knowing which model answered is the point. This used to guard a
       * downgrade to a 3.8B local model, which would have been the difference
       * between a good answer and a poor one; it now guards a step sideways
       * to a sibling, which is smaller but still something the reader cannot
       * work out for themselves.
       */
      await attempt(
        fallback,
        `_${model} ${fallbackWhy} — answering on ${fallback} instead._` +
          String.fromCharCode(10, 10)
      )
    }

    priority.restore()
    turnStartedAt = null
    lastTurnEndedAt = Date.now()
  })

  /**
   * How many separate free tiers this machine actually has.
   *
   * One per key, because each is its own Google Cloud project. Counted at
   * read time rather than remembered, so adding ten more keys widens the
   * meter immediately instead of after a restart.
   */
  /**
   * How many separate allowances there are to spend. One per key: a Google
   * key is its own project, and every other key is added from its own
   * account. See `budgetsFor`.
   */
  const freeTiers = (): number => {
    const provider = providerFor(activeModel())
    if (!provider) return 1
    return budgetsFor(provider, keys.count(provider))
  }

  /**
   * The day's report, with the pool behind it.
   *
   * The two halves used to be kept apart: the counters knew "forty turns
   * today" and the rotation knew "three keys are resting", and neither could
   * answer "how much is left". This joins them for whichever model is
   * answering, using the cap that model has actually been observed to have.
   */
  const report = (): UsageReport => {
    const model = activeModel()
    /* No 'google' fallback: a model that routes nowhere has no provider, and
       reading Google's row for it was how an unroutable name picked up a cap
       measured on Gemini. */
    const cap = perKeyCapFor(usage.today(), model, providerFor(model) ?? '')
    return {
      lines: usage.lines(freeTiers()),
      model,
      date: usage.today().date,
      pool: cloud.poolFor(model, cap)
    }
  }

  ipcMain.handle(IPC.usageGet, () => report())

  /**
   * What the background ranking is doing, and what is stopping it.
   *
   * The traffic goes over with it rather than a verdict: the rules are
   * pure and the panel runs the same ones, so `/rank` can say "paused -
   * you are using the account" without main having to format a sentence.
   */
  ipcMain.handle(IPC.rankState, (): RankView => {
    const view = ranker.view()
    const provider = providerFor(activeModel())
    const gap = provider ? PROVIDERS[provider].minGapMs : 0
    return {
      on: view.on,
      keys: view.keys,
      sinceProbeMs: view.sinceProbeMs,
      sinceSweepMs: view.sinceSweepMs,
      left: view.left,
      lastSweepMs: view.lastSweepMs,
      everyMs: view.everyMs ?? everyMsOf(settings.get('rankEveryMin')),
      traffic: {
        busy: turnStartedAt !== null || (agents?.active() ?? 0) > 0 || (limitTester?.busy ?? false),
        sinceTurnMs: lastTurnEndedAt ? Date.now() - lastTurnEndedAt : Infinity,
        lastMinute: provider ? requestsInLastMinute(provider) : 0,
        perMinute: gap > 0 ? Math.round(60_000 / gap) : 0,
        sinceLimitedMs: provider ? sinceLimited(provider) : Infinity
      }
    }
  })

  ipcMain.handle(IPC.rankSet, (_e, req: { on?: boolean; now?: boolean; everyMin?: number }) => {
    if (typeof req?.on === 'boolean') settings.patch({ autoRank: req.on })
    /* Kept within bounds here too: the panel is not the only thing that could send it. */
    if (typeof req?.everyMin === 'number' && Number.isFinite(req.everyMin)) {
      settings.patch({ rankEveryMin: everyMsOf(req.everyMin) / 60_000 })
    }
    /* `now` still obeys every rule about the user's traffic - it moves the
       hour, not the right of way. */
    if (req?.now) ranker.sweepNow()
    return true
  })

  /**
   * The timeline, oldest first. `/log` does the ordering and the wording.
   *
   * A plain read: no argument, nothing to filter on this side, and nothing
   * in the reply that is not already in the panel - see @shared/journal for
   * what is deliberately never recorded.
   */
  ipcMain.handle(IPC.journalGet, (): Entry[] => [...journal.all()])

  /**
   * Forget it, and say how much there was to forget.
   *
   * Nothing is written in its place. A 'cleared' line would need a word in
   * the table that means neither of the two things the columns say, and the
   * person who just typed `/log clear` is not the person who needs telling
   * that they did.
   */
  ipcMain.handle(IPC.journalClear, (): number => {
    const had = journal.all().length
    journal.clear()
    return had
  })

  /**
   * What Wumpy costs the machine, measured rather than estimated.
   *
   * Two readings, because Electron's `percentCPUUsage` is the share of a
   * core since the LAST time this was asked - so a single call reports the
   * average since the process started, which for an app that launched at
   * login is a number from hours ago. The first reading is thrown away and
   * exists only to start the clock; the second is the half second that just
   * happened.
   *
   * Sampled only when the user asks. Half a second of waiting is nothing on
   * a command somebody typed, and a background sampler would be the exact
   * thing this is meant to measure.
   */
  /* Long enough that a timer firing in it does not read as a busy app, short
     enough to sit inside a command the user typed. */
  const SAMPLE_MS = 500

  ipcMain.handle(IPC.usageFootprint, async (): Promise<Footprint> => {
    app.getAppMetrics()
    const began = Date.now()
    await new Promise((r) => setTimeout(r, SAMPLE_MS))
    const metrics = app.getAppMetrics()
    return {
      processes: metrics.map((m) => ({
        pid: m.pid,
        type: m.type,
        name: m.name,
        memoryKb: m.memory?.workingSetSize ?? 0,
        cpuPercent: Math.max(0, m.cpu?.percentCPUUsage ?? 0)
      })),
      cores: cpus().length,
      sampledMs: Date.now() - began,
      /* The main process, which is the one that has been up since login.
         A renderer is younger whenever the panel has been reloaded. */
      upMs: Math.round(process.uptime() * 1000)
    }
  })

  ipcMain.handle(IPC.usageReset, () => {
    usage.reset()
    return report()
  })

  /**
   * Which models answer, asked rather than assumed. See @shared/probe.
   *
   * THE REQUESTS ARE COUNTED LIKE ANY OTHER, which is the only honest choice
   * available: they are real requests against a real allowance, and a meter
   * that ignored them would read low by one per model every time this is
   * run. They are recorded against the model they tested, because that is
   * where the provider counted them.
   *
   * Errors are recorded too, so a probe that found a dead model leaves the
   * same trace in `/usage` as a turn that hit it would have.
   */
  ipcMain.handle(IPC.modelsProbe, async (_e, req?: { runs?: number }) => {
    /*
     * The same instructions a question would carry, so the times are the
     * times a question pays. Without them the probe measured the queue and
     * nothing else, and called a model 1.6s that takes fifty seconds in
     * use. `needs` is left undefined, which means everything: the heaviest
     * preamble the app ever sends, so the figure is a ceiling rather than
     * a best case.
     */
    const forProbe = currentAssistant()
    const preamble = systemPromptFor(forProbe, forProbe.tools)
    const results = await cloud.probeModels(req?.runs ?? DEFAULT_RUNS, undefined, preamble)
    for (const r of results) {
      if (!spent(r.state)) continue
      usage.add({
        model: r.model,
        via: r.provider || 'unknown',
        generatingMs: r.ms,
        error: !usable(r.state),
        limited: r.state === 'limited',
        /*
         * NOT `exhausted`, although a 429 is what sets that elsewhere.
         *
         * `exhaustedAt` means "one key's daily cap is the count at this
         * moment", and a probe cannot know it has found one: a 429 is
         * equally a per-minute throttle, which is what thirteen requests in
         * a row are most likely to provoke. Writing one in would pin a cap
         * of two or three requests a day for a model that has hundreds -
         * the same class of mistake as the pool total once recorded as a
         * per-key figure, and it would show as a meter reading 100% while
         * everything still worked. The real turn path classifies the
         * refusal properly and is welcome to record it.
         */
      })
    }
    usage.flush()
    return results
  })

  /**
   * Summarises older turns so a long conversation keeps fitting in the model's
   * context window. Returns the summary text; the renderer decides what to
   * replace with it.
   */
  ipcMain.handle(
    IPC.chatCompact,
    async (_e, req: { messages: CompactMessage[] }) => {
      const model = backgroundModel()
      if (!model || !Array.isArray(req?.messages) || req.messages.length === 0) return null
      /* A memory with sections, with room for them (@shared/compact): 500
         tokens of "a dense summary" is what made it forget. */
      const summary = await cloud.complete(model, compactRequest(req.messages), { numPredict: SUMMARY_TOKENS + 500 })
      const text = summary?.trim() ?? ''
      /* Something that is not a memory - a refusal, a line - would stand in
         for everything it replaced. Better not to compact than that. */
      return text.length >= 200 ? text : null
    }
  )

  /**
   * Names a conversation from the questions in it. Caps output hard, because
   * this happens in the background right after an answer lands.
   *
   * Called more than once per chat - see shouldRetitle - so it is written to
   * work as well on the twentieth question as on the first.
   */
  ipcMain.handle(
    IPC.chatTitle,
    async (_e, req: { messages: Array<{ role: string; content: string }> }) => {
      const model = backgroundModel()
      const questions = req.messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content.trim())
        .filter(Boolean)
      if (!model || questions.length === 0) return null

      // Title from the questions alone, never the answers.
      //
      // Feeding the assistant's reply in made the model title the reply: asking
      // "what is speculative fiction" came back as "Exploring the Realm of
      // Speculative". Measured on llama3.2:3b, the question alone is both
      // accurate and about twice as fast. That holds however many there are,
      // so a retitle sees every question and none of the replies.
      const source = titleSource(questions)

      const raw = await cloud.complete(
        model,
        [
          {
            role: 'system',
            content: titleBrief(questions.length)
          },
          { role: 'user', content: source }
        ],
        { numPredict: 20 }
      )

      // cleanTitle repairs a split word against the text it came from, so it
      // gets every question - a word from turn six is just as real as one
      // from turn one.
      return raw ? cleanTitle(raw, source) : null
    }
  )

  /* -------------------------------------------------------------- file writes */

  /**
   * Creates a file the user approved.
   *
   * Deliberately not a shell command. A multi-line file inside a PowerShell
   * command needs a here-string and exact escaping, and a small model does not
   * produce one - it reached for `New-Item -Content { ... }`, whose braces
   * PowerShell reads as a script block, so the Python inside was parsed as
   * PowerShell and came back as eight parser errors. Here the content never
   * meets a parser.
   */
  ipcMain.handle(IPC.writeFile, async (_e, req: { path: string; content: string }) => {
    if (!settings.get('shellEnabled')) {
      return {
        written: false,
        path: '',
        bytes: 0,
        overwrote: false,
        error: 'Commands are turned off.'
      }
    }
    const result = writeProposedFile(req.path, req.content, settings.get('shellCwd') || homedir(), settings.get('approvalMode') === 'all')
    /* Where it landed, not where it was asked for: the two differ whenever a
       relative path was resolved, and the resolved one is the file that now
       exists. Only on success - a refused write left nothing behind. */
    if (result.written) journal.add('write', result.path)
    return result
  })

  /**
   * What a file just written turned out to be, checked after the write
   * rather than inside it: playing a page through takes up to fifteen
   * seconds, and the card said "writing..." for all of them over a file that
   * was saved in a millisecond.
   */
  ipcMain.handle(IPC.writtenCheck, async (_e, req: { path: string; content: string }): Promise<Pick<WriteResult, 'page' | 'code'>> => {
    const result = { path: String(req.path), written: true }
    if (!existsSync(result.path)) return {}
    /* A page is loaded once, out of sight, and what broke goes back with
       the result: see main/pagecheck.ts. */
    if (result.written && /\.html?$/i.test(result.path)) {
      const page = await checkPage(result.path)
      if (page.checked) {
        /* A player that did not move for the arrow keys is as broken as a
           crash, and reads the same to the model. */
        const errors = [...page.errors, ...(page.play?.moved === false ? [page.play.line] : []), ...(page.restart?.ok === false ? [page.restart.line] : []), ...(page.stuck ? [page.stuck] : [])]
        console.log(
          `[wumpy] loaded ${result.path} to check it: ${errors.length ? errors.join(' | ') : 'no errors'}${page.play?.moved ? ' (the player moved)' : ''}${page.restart?.ok ? ' (it restarts)' : ''}${page.traffic?.ok ? ' (a car hits the player)' : ''}`
        )
        return { page: { errors, context: `${excerpts(req.content, page.errors)}${syntaxIn(req.content, page.errors)}`.trim() } }
      }
    }
    /* A program, compiled or parsed without being run: main/codecheck.ts. */
    if (result.written) {
      const checked = await checkCodeFile(result.path)
      if (checked?.verdict.ran) {
        const v = checked.verdict
        /* A game that compiled is played too, in a sandbox, as an agent's is. */
        if (v.ok && isInteractive(req.content)) {
          const played = await runProgram(req.content, checked.lang)
          if (played && !played.ok) v.errors.push(played.output)
        }
        console.log(`[wumpy] checked ${result.path}: ${v.errors.length ? v.errors.join(' | ') : 'no errors'}${v.missing.length ? `; missing ${v.missing.join(', ')}` : ''}`)
        return { code: { lang: checked.lang, errors: v.errors, missing: v.missing, how: v.how.split('\n')[0], context: excerpts(req.content, v.errors) } }
      }
    }
    return {}
  })

  ipcMain.handle(IPC.writeCheck, async (_e, path: string, content?: string) => {
    const target = await inspectWriteTarget(path, settings.get('shellCwd') || homedir(), settings.get('approvalMode') === 'all')
    /* Already there, word for word: a card re-drawn after a restart says
       saved, instead of offering to replace the file with itself. */
    if (typeof content !== 'string' || !target.ok || !target.exists) return target
    try {
      const st = statSync(target.path)
      return { ...target, same: st.size < 8_000_000 && readFileSync(target.path, 'utf8') === content }
    } catch {
      return target
    }
  })

  /* ------------------------------------------------------------------ browser */

  /**
   * Opens a page in the real browser.
   *
   * Reached three ways, and they are not equivalent: the user typing `/open`,
   * the user clicking a card the model proposed, and a card opening itself under
   * accept-all. All three come through here, and here re-checks the link - the
   * renderer's own check is for telling the user what will happen, not for
   * deciding, because the renderer is downstream of model output.
   */
  /**
   * The browser for this link: what was asked for, else the site's own,
   * else their choice, else the system default (null). A choice this
   * computer does not have is the default too - their settings travel
   * between devices, and not every device has every browser.
   */
  async function browserForLink(url: string, asked = ''): Promise<BrowserInfo | null> {
    const list = await listBrowsers()
    const askedFor = asked === SYSTEM_BROWSER ? SYSTEM_BROWSER : asked ? (findBrowser(asked, list)?.id ?? '') : ''
    const id = browserFor(url, settings.get('siteBrowsers') ?? {}, settings.get('linkBrowser') ?? '', askedFor)
    return id && id !== SYSTEM_BROWSER ? (list.find((b) => b.id === id) ?? null) : null
  }

  ipcMain.handle(IPC.browsersList, async (_e, fresh?: boolean) => {
    const list = await listBrowsers(fresh === true)
    return list.map((b) => ({ id: b.id, name: b.name }))
  })
  /** A site's own browser - '' forgets it - from a link card's picker or /browser. */
  ipcMain.handle(IPC.browserSite, (_e, site: string, id: string) => {
    const key = siteOf(String(site ?? ''))
    if (!key) return settings.get('siteBrowsers')
    const rules = { ...(settings.get('siteBrowsers') ?? {}) }
    if (id) rules[key] = String(id)
    else delete rules[key]
    settings.patch({ siteBrowsers: rules })
    return rules
  })

  ipcMain.handle(IPC.linkOpen, async (_e, raw: string, asked?: string) => {
    if (!settings.get('browserEnabled')) {
      return { opened: false, url: '', host: '', error: 'Opening pages is turned off in settings.' }
    }
    const result = await openLink(raw, await browserForLink(String(raw ?? ''), String(asked ?? '')))
    /* The host, which is what the card showed and what somebody would
       recognise. Never the full URL: a link can carry a session token in
       its query string, and this file is not the place for one. */
    if (result.opened) journal.add('open', result.host)
    return result
  })

  ipcMain.handle(IPC.linkSearch, async (_e, query: string, asked?: string) => {
    if (!settings.get('browserEnabled')) {
      return { opened: false, url: '', host: '', error: 'Opening pages is turned off in settings.' }
    }
    const engine = settings.get('searchEngine')
    const url = searchUrl(query, isSearchEngine(engine) ? engine : DEFAULT_ENGINE)
    const result = await openSearch(query, isSearchEngine(engine) ? engine : DEFAULT_ENGINE, await browserForLink(url, String(asked ?? '')))
    if (result.opened) journal.add('search', `${query} (in ${result.host})`)
    return result
  })

  /** What the panel needs to describe a link before anything is opened. */
  ipcMain.handle(IPC.linkCheck, (_e, raw: string) => checkLink(raw))

  /* ------------------------------------------------------------------- voice */

  ipcMain.handle(IPC.voiceStatus, () => voiceStatus())
  ipcMain.handle(IPC.voiceMicState, () => micState())
  ipcMain.handle(IPC.voiceWhose, (_e, req: { audio: ArrayBuffer; talkedMs: number; device: string; answer?: boolean }) =>
    whose(req?.audio, Number(req?.talkedMs) || 0, String(req?.device ?? '').slice(0, 200), req?.answer === true)
  )
  ipcMain.handle(IPC.voiceprintEnrolStart, () => enrolStart())
  ipcMain.handle(IPC.voiceprintEnrolClip, (_e, req: { audio: ArrayBuffer; device: string }) =>
    enrolClip(req?.audio, String(req?.device ?? '').slice(0, 200))
  )
  ipcMain.handle(IPC.voiceprintEnrolFinish, () => {
    const state = enrolFinish()
    /* A new calibration goes to their other devices now, not at the next minute's announcement. */
    if (state.calibrated) lanSync?.nudge()
    return state
  })
  ipcMain.handle(IPC.voiceprintEnrolCancel, () => enrolCancel())
  ipcMain.handle(IPC.voiceprintLearn, (_e, token: string) => learnFrom(String(token)))
  ipcMain.handle(IPC.voiceprintState, () => voiceprintState())
  ipcMain.handle(IPC.voiceprintSet, (_e, change: { on?: boolean; forget?: boolean }) =>
    setVoiceprint({ on: typeof change?.on === 'boolean' ? change.on : undefined, forget: change?.forget === true })
  )

  // Starting the transcriber loads a model, so it is done when the panel asks
  // rather than at launch: someone who never dictates never pays for it. With
  // hosted speech there is nothing to load at all.
  ipcMain.handle(IPC.voiceStart, async () => {
    /* The voiceprint's model loaded (and fetched, the first time) while the
       mic comes on, not when the first thing said is waiting on it. */
    warmVoiceprint()
    if (!cloudSpeech()) await speech.start()
    const status = voiceStatus()
    panel.send(IPC.voiceStatusChanged, status)
    return status
  })

  /**
   * Self-reflection's mentor: one review of a finished task.
   *
   * The same model as the worker unless /reflect model chose another, and on
   * the other key where there are two (complete's otherKey), so the review
   * spends the allowance the work did not. Thinking is off in complete(), and
   * the budget is enough for a numbered list of changes, not an essay. Null
   * when no review could be had - the renderer then says so and stops rather
   * than calling unreviewed work accepted.
   */
  ipcMain.handle(
    IPC.reflectReview,
    async (_e, req: { transcript: string }): Promise<ReflectReview | null> => {
      const chosen = settings.get('reflectModel')
      const model = chosen && cloud.ready(chosen).ok ? chosen : resolveModel()
      if (!model || !req.transcript.trim()) return null
      const raw = await cloud.complete(
        model,
        [
          { role: 'system', content: MENTOR_PROMPT },
          { role: 'user', content: `The task and the worker's work so far:\n\n${req.transcript}` }
        ],
        { numPredict: 900, otherKey: true }
      )
      const review = raw ? parseReview(raw) : null
      return review ? { ...review, model } : null
    }
  )

  /**
   * An answer, spoken. Magpie when hosted speech is on; null otherwise, and
   * the panel then uses the system's own voice. Never throws: a voice that
   * fails is a turn that stays silent, not a turn that breaks.
   */
  ipcMain.handle(IPC.voiceSpeak, working('speaking', async (_e, req: { text: string }) => {
    const text = String(req?.text ?? '').trim().slice(0, 1800)
    if (!text || !cloudSpeech()) return null
    const borrowed = await cloud.speechKey('magpie')
    if (!borrowed) return null
    try {
      const { wav } = await synthesize(text, borrowed, settings.get('speakVoice') || DEFAULT_VOICE)
      return wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength)
    } catch (err) {
      console.warn('[wumpy] Magpie could not speak:', err)
      return null
    }
  }))

  /**
   * The same, streamed: each piece of sound goes to the panel as Magpie
   * makes it (IPC.voiceAudio), and this resolves once the last has gone,
   * with how many there were - so the panel knows when it has them all.
   * Null when there is no hosted voice or it failed before saying anything;
   * the panel then uses the system's voice for that sentence.
   */
  ipcMain.handle(IPC.voiceSpeakStream, working('speaking', async (e, req: { id: string; text: string }) => {
    const text = String(req?.text ?? '').trim().slice(0, 1800)
    const id = String(req?.id ?? '')
    if (!text || !id || !cloudSpeech()) return null
    let sent = 0
    try {
      /* Raced when it is late: see synthesizeHedged. */
      const result = await synthesizeHedged(
        text,
        () => cloud.speechKey('magpie'),
        settings.get('speakVoice') || DEFAULT_VOICE,
        (pcm) => {
          sent++
          e.sender.send(IPC.voiceAudio, { id, pcm: pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) })
        }
      )
      if (!result) return null
      return { pieces: result.pieces, rate: TTS_RATE, firstMs: result.firstMs, ms: result.ms, streamed: result.streamed }
    } catch (err) {
      console.warn('[wumpy] Magpie could not speak:', err)
      return sent ? { pieces: sent, rate: TTS_RATE, firstMs: -1, ms: -1, streamed: true } : null
    }
  }))

  /*
   * Music off while Wumpy listens and talks. The setting is read on the
   * hold only: a release always goes through, so turning it off mid-turn
   * cannot leave somebody's song paused for good.
   */
  ipcMain.handle(IPC.musicHold, async () => {
    if (settings.get('pauseMusic') !== false) await holdMusic()
  })
  ipcMain.handle(IPC.musicRelease, async () => {
    await releaseMusic()
  })

  ipcMain.handle(IPC.updateState, () => updateState())
  ipcMain.on(IPC.updateCheck, () => checkForUpdate())
  ipcMain.handle(IPC.updateNow, (_e, force: boolean) => updateNow(force === true))
  ipcMain.handle(IPC.appVersion, (): VersionInfo => versionInfo())
  ipcMain.on(IPC.appRestart, (_e, req: { chatId?: string | null; why?: string }) => {
    void restartWumpy(String(req?.why ?? '/restart'), req?.chatId ?? null)
  })
  /* Once: a reload of the page later must not drag the user back to it. */
  ipcMain.handle(IPC.appLaunchChat, () => {
    let id = launchChat
    launchChat = null
    /* Left by a restart into an update (restartWumpy): fresh, and once. */
    const left = join(app.getPath('userData'), 'resume-chat.txt')
    if (existsSync(left)) {
      try {
        const kept = readFileSync(left, 'utf8').trim()
        if (!id && Date.now() - statSync(left).mtimeMs < 10 * 60_000 && /^[\w-]{1,80}$/.test(kept)) id = kept
        unlinkSync(left)
      } catch {
        /* Not worth a start that fails. */
      }
    }
    if (id) console.log(`[wumpy] back on chat ${id} after a restart`)
    return id
  })

  /**
   * Turns a recorded clip into text for the composer.
   *
   * Three stages, and only the first is unavoidable. Whisper transcribes;
   * `tidyTranscript` applies the table of things an acoustic model cannot know
   * about this app; and then, optionally, the local model punctuates it. The
   * result goes into the box, never straight to the model - dictation is typing,
   * and a mis-heard sentence has to be as easy to correct as a mistyped one.
   */
  /**
   * Everything after Whisper: vocabulary, noise, and the optional polish.
   *
   * Shared by the two ways a transcript arrives - a clip, or text already
   * assembled from pieces transcribed while the user was still speaking.
   */
  async function finishTranscript(
    heard: string,
    commands: string[],
    confidence: number,
    ms: number
  ): Promise<{
    text: string
    heard: string
    polished: boolean
    polishRefused: boolean
    confidence: number
    ms: number
  }> {
    const bare = { text: '', heard, polished: false, polishRefused: false, confidence, ms }

    // The command list comes from the panel, which owns it, so a command added
    // later is dictatable without this file having to hear about it.
    const tidied = tidyTranscript(heard, { commands })
    if (!tidied) return bare
    if (!settings.get('voicePolish')) return { ...bare, text: tidied }

    // The quickest installed model, for the same reason titles use it: the
    // user is waiting to read this and press Enter.
    const model = backgroundModel()
    if (!model) return { ...bare, text: tidied }

    const polished = await cloud.complete(
      model,
      [
        { role: 'system', content: POLISH_PROMPT },
        { role: 'user', content: tidied }
      ],
      { numPredict: 120 }
    )

    const accepted = polished !== null && polishAcceptable(tidied, polished)
    if (polished !== null && !accepted) {
      console.warn(`[wumpy] polish refused: ${JSON.stringify(polished.slice(0, 120))}`)
    }
    return {
      ...bare,
      text: accepted ? polished!.trim() : tidied,
      polished: accepted,
      polishRefused: polished !== null && !accepted
    }
  }

  ipcMain.handle(
    IPC.voiceTranscribe,
    async (_e, req: { audio: ArrayBuffer; extension?: string; commands?: string[] }) => {
      const clip = await hear(new Uint8Array(req.audio), req.extension ?? 'webm')
      return finishTranscript(clip.text.trim(), req.commands ?? [], clip.confidence, clip.ms)
    }
  )

  /**
   * The same cleanup, for text that has already been through Whisper.
   *
   * Dictation is transcribed in pieces as it is spoken, so by the time the
   * user stops there is a string rather than a clip. It still needs the
   * vocabulary fixes, the noise filter and the polish pass - more than one
   * clip did, because the seams between pieces are where a capital or a full
   * stop goes missing. This is that half of the pipeline on its own.
   */
  ipcMain.handle(IPC.voiceTidy, async (_e, req: { text: string; commands?: string[] }) =>
    finishTranscript((req.text ?? '').trim(), req.commands ?? [], 1, 0)
  )

  /**
   * What a listening session is hearing, written down.
   *
   * Flattened and capped here rather than trusted. This is the one channel
   * that puts renderer text straight into the log file, and a newline in it
   * would forge a timestamped line; 300 characters is more than any line the
   * session actually writes and far less than a transcript, so a mistake
   * upstream cannot quietly turn the log into a copy of the meeting.
   */
  ipcMain.on(IPC.listenLog, (_e, line: unknown) =>
    log(`[listen] ${String(line).replace(/\s+/g, ' ').slice(0, 300)}`)
  )

  /**
   * Runs a web search the user approved. Like commands, the query leaves this
   * machine only after a click: a model can put anything in it, including
   * whatever it has just read.
   */
  /**
   * A photograph of the screen, and only on a click.
   *
   * There is no autonomous path to this handler. The model can only ask, by
   * proposing a block that renders as a card; the capture happens when the
   * user presses it, and the image then appears in the transcript so they
   * can see exactly what was sent.
   */
  /**
   * A photograph, and what everything in it is CALLED.
   *
   * One function because both callers need both halves. The second one - the
   * picture a plan returns - was taking the photograph alone, which meant
   * every screenshot after the first arrived with no names attached. So the
   * model was handed a list of controls once, at the start, and then asked to
   * carry on from pictures; the log of a failed "email Stanley" is ten rounds
   * of nudged coordinates, which is what a nameless picture leaves it.
   *
   * A picture alone makes the model estimate pixels, and an estimate off a
   * scaled image is wrong identically every time - which is exactly what
   * "keeps clicking the same place every time" looked like.
   */
  /**
   * What the picture shows, asked of a model that can see it.
   *
   * Second-hand by construction, and said so everywhere it is used. The
   * instruction is written against the two ways this goes wrong: a
   * description that is a guided tour of the desktop when one sentence was
   * needed, and a description that helpfully invents the thing it was
   * expected to find. Nothing here asks for advice - the model being lent
   * these eyes is the one doing the thinking.
   */
  async function readPicture(
    eye: CloudModel,
    picture: { dataUrl: string; bytes?: number },
    about: 'screen' | 'file' | 'meeting',
    ask?: string
  ): Promise<string | null> {
    if (!picture.dataUrl) return null
    const started = Date.now()
    try {
      const text = await cloud.complete(
        eye.id,
        [
          {
            role: 'user',
            content: [
              'You are the eyes for another model, which cannot see pictures.',
              ...(about === 'meeting'
                ? [
                    'This is the screen of someone in a meeting or call. It is taking notes',
                    'from what is said, and needs what only the screen shows:',
                    '- what is being shown: a slide, a shared document or screen, a web page',
                    '- its title and headings, and figures, dates, names and links in view',
                    '- names of people shown in the call, and who is marked as speaking',
                    'At most 80 words, plain lines, no preamble. If it is not a meeting',
                    '(an editor, a desktop), say in a few words what it is.'
                  ]
                : about === 'screen'
                  ? [
                      'It is driving this Windows desktop and already has the list of',
                      'control names, so describe what the names cannot say:'
                    ]
                  : ['A person attached this image to a question for it. Describe it:']),
              ...(about === 'meeting'
                ? []
                : [
                    '- what this is, and what state it is in',
                    '- any text that matters: errors, dialogs, headings, field contents',
                    '- anything visibly wrong, empty, loading or greyed out',
                    'At most 120 words.'
                  ]),
              'Report ONLY what is visible. If something is',
              'unreadable, say so. Do not guess at what is cut off, do not give',
              'advice, and do not say what should be done next.',
              ...(ask ? ['', `Answer this in particular: ${ask.slice(0, 400)}`] : [])
            ].join(String.fromCharCode(10)),
            /* The eye is sent the bytes and nothing else: width, height and
               the rest belong to the transcript, not to this question. */
            images: [
              {
                kind: 'image' as const,
                dataUrl: picture.dataUrl,
                width: 0,
                height: 0,
                bytes: picture.bytes ?? 0
              }
            ]
          }
        ],
        { numPredict: 400, pictures: true }
      )
      if (text) console.log(`[wumpy] ${eye.label} read a ${about} in ${Date.now() - started}ms`)
      return text?.trim() || null
    } catch {
      /* An eye that failed is a turn without one, which is every turn
         yesterday. Never a reason to fail the answer. */
      return null
    }
  }

  /**
   * The aim check before a pixel click (@shared/aim aimCheckPrompt): a
   * close-up round the point, a cross on it, and one line back from a model
   * that can see. Null - click where aimed - whenever it cannot be done.
   */
  async function aimCheck(at: { x: number; y: number }, why: string): Promise<{ x: number; y: number } | null> {
    const own = activeModel()
    const eye: CloudModel | null = seesMedia(own) ? (CLOUD_MODELS.find((m) => m.id === own) ?? null) : readyEye()
    if (!eye) return null
    const close = await closeUp(panel.liveWindow(), at.x, at.y)
    if (!close) return null
    const cx = Math.round((at.x - close.left) * close.scale)
    const cy = Math.round((at.y - close.top) * close.scale)
    const started = Date.now()
    try {
      const reply = await Promise.race([
        cloud.complete(
          eye.id,
          [
            {
              role: 'user',
              /* Always asked for the target's centre, never "is it on?": on a link
                 clicked 10px below its words that question got ON four times
                 out of four, and the centre came back right four times. */
              content: aimCheckPrompt(why, close.width, close.height, cx, cy, true, true),
              images: [{ kind: 'image' as const, dataUrl: close.dataUrl, width: 0, height: 0, bytes: 0 }]
            }
          ],
          { numPredict: 30, pictures: true }
        ),
        new Promise<null>((r) => setTimeout(() => r(null), 15_000))
      ])
      const read = readAimCheck(reply ?? '', close.width, close.height, true)
      console.log(`[wumpy] aim check by ${eye.label} in ${Date.now() - started}ms: ${JSON.stringify((reply ?? '').trim().slice(0, 60))}`)
      if (read.kind !== 'at') return null
      const moved = { x: Math.round(close.left + read.x / close.scale), y: Math.round(close.top + read.y / close.scale) }
      console.log(`[wumpy] aim moved ${Math.round(Math.hypot(moved.x - at.x, moved.y - at.y))}px, to ${moved.x},${moved.y}`)
      return moved
    } catch {
      return null
    }
  }

  /** The screen, photographed here and read there. */
  async function lookFor(eye: CloudModel): Promise<string | null> {
    try {
      const shot = await captureScreen(panel.liveWindow())
      return await readPicture(eye, shot, 'screen')
    } catch {
      return null
    }
  }

  /**
   * A picture the user attached, for a model that cannot open it.
   *
   * Until now the composer refused the paste outright, which is honest and
   * useless: "an annoying thing is that the model does not support images".
   * The bytes now go to the eye and its answer goes in as text, marked as
   * second-hand so the answering model does not claim to have seen it.
   *
   * The newest user turn only, and two pictures at most. Every older image
   * has already been through here on the turn it arrived, and re-reading
   * the whole transcript each turn is the quadratic cost trimPictures
   * exists to stop.
   */
  async function lendEyes(
    messages: Array<Pick<ChatMessage, 'role' | 'content' | 'images'>>
  ): Promise<CloudModel | null> {
    if (seesMedia(activeModel())) return null
    const eye = readyEye()
    if (!eye) return null
    const last = [...messages].reverse().find((m) => m.role === 'user' && m.images?.length)
    if (!last) return null
    const pictures = (last.images ?? [])
      .filter((a) => (a.kind ?? 'image') === 'image' && a.dataUrl)
      .slice(0, 2)
    if (!pictures.length) return null

    const seen: string[] = []
    for (const picture of pictures) {
      const text = await readPicture(eye, picture, 'file', last.content)
      if (text) seen.push(text)
    }
    if (!seen.length) return null
    last.content = [
      last.content,
      '',
      `[${pictures.length === 1 ? 'An image was' : `${pictures.length} images were`} attached` +
        ` to this message. You cannot read pictures, so ${eye.label} looked and reported:]`,
      ...seen.map((text, i) => (pictures.length > 1 ? `Image ${i + 1}: ${text}` : text)),
      '[End of what it saw. That is second-hand - you did not see the picture.',
      'Answer from it, and say so if what was asked needs detail it does not cover.]'
    ].join(String.fromCharCode(10))
    /* Which eye, so the turn that discovered the model is blind can say
       whose description it is about to answer from. */
    return eye
  }

  /** `asked` is the user pressing the card; `step` is the look after a plan. */
  /** The title of the window the last look read: where a plan of shortcuts goes. */
  let lastWindowSeen = ''
  async function shotWithNames(why: 'asked' | 'step' = 'asked'): Promise<Attachment> {
    /*
     * A model that cannot read a picture is not photographed.
     *
     * The bytes were being captured, encoded, attached, and then dropped by
     * wireMessage on the way out - because sending an image to a text-only
     * model is a 400 that costs the whole turn. So the cost was paid on this
     * machine and the model still got nothing, while the message it received
     * said a screenshot was attached and to answer from what was visible.
     *
     * The control list is the half that was always text, and it is the half
     * the acting steps use. So that is what a look returns here: names,
     * roles and centres, and `picture: false` so everything downstream knows
     * no image exists rather than finding an empty one.
     */
    /** What is on screen, by name. The half of a look that is text. */
    const visibleNames = async (): Promise<Awaited<ReturnType<typeof visibleElements>>> =>
      settings.get('browserEnabled')
        ? await visibleElements(desktopSend)
        : { elements: [], window: '', total: 0 }

    const blind = !seesMedia(activeModel())
    if (blind) {
      const named = await visibleNames()
      /*
       * BORROWED EYES, and only when they are worth their price.
       *
       * The description costs one call to the vision model - 859ms measured,
       * no daily cap - and a desktop plan looks after every single step, so
       * paying it every time would put a second on each step to describe a
       * screen the control list already covers exactly.
       *
       * So: when the user asked to be looked at, always, because the
       * question is usually about how something looks. During a plan, only
       * when the names came back thin - an app with no accessibility tree
       * (a canvas, a remote desktop, a game, a PDF viewer) is the case where
       * a picture is not a luxury but the only information there is.
       */
      const eye = readyEye()
      const thin = named.elements.length < 5
      const described = eye && (why === 'asked' || thin) ? await lookFor(eye) : null
      console.log(
        `[wumpy] looked by name (${activeModel()} cannot read a picture): ` +
          `${named.elements.length} of ${named.total} controls in ` +
          JSON.stringify(named.window || 'an unnamed window') +
          (described ? `; ${eye?.label} described it in ${described.length} chars` : '')
      )
      lastWindowSeen = named.window || ''
      return {
        kind: 'image',
        dataUrl: '',
        width: 0,
        height: 0,
        bytes: 0,
        picture: false,
        elements: named.elements,
        window: named.window,
        elementTotal: named.total,
        ...(described ? { described, describedBy: eye?.label } : {})
      }
    }
    const shot = await captureScreen(panel.liveWindow())
    console.log(`[wumpy] screen captured: ${shot.width}x${shot.height}, ${shot.bytes} bytes`)
    const named = await visibleNames()
    lastWindowSeen = named.window || ''
    if (named.elements.length) {
      console.log(
        `[wumpy] ${named.elements.length} named controls in ${JSON.stringify(named.window || 'an unnamed window')}`
      )
    }
    /* Where each one is in the picture, so a click that has to be a pixel
       can be read off a list instead of estimated from the image. */
    const frame = lastShot()
    const placed = frame
      ? named.elements.map((e) => {
          const at = toImage(frame, e.x, e.y)
          return at ? { ...e, at } : e
        })
      : named.elements
    return {
      ...shot,
      elements: placed,
      window: named.window,
      /* How many there are, not just how many are listed: a list of 60 out of
         673 reads as "that is everything on screen", and the model then
         concludes a button it cannot see does not exist. */
      elementTotal: named.total
    }
  }

  ipcMain.handle(IPC.screenCapture, async () => shotWithNames())

  /*
   * The screen, during a meeting it was asked to watch (see shared/meeting.ts
   * WATCHING THE SCREEN). Looked at, compared with the last look by a 32x18
   * grey thumbnail, and only when it has changed described - by the chat's
   * own model if it can see, or else the eye lent to it. The picture goes no
   * further than that one call, and is not kept.
   */
  let meetingSig: number[] | null = null
  ipcMain.handle(IPC.meetingLook, async (_e, fresh: boolean): Promise<{ changed: boolean; text?: string; why?: string; by?: string }> => {
    if (fresh === true) meetingSig = null
    if (!settings.get('screenEnabled')) return { changed: false, why: 'Looking at the screen is turned off in settings.' }
    const own = activeModel()
    const eye: CloudModel | null = seesMedia(own) ? (CLOUD_MODELS.find((m) => m.id === own) ?? null) : readyEye()
    if (!eye) return { changed: false, why: 'No model that can see a picture is available, so the screen cannot be read.' }
    let shot: Attachment
    try {
      shot = await captureScreen(panel.liveWindow())
    } catch (err) {
      return { changed: false, why: `The screen could not be captured (${String((err as Error)?.message ?? err).slice(0, 120)}).` }
    }
    const thumb = nativeImage.createFromDataURL(shot.dataUrl).resize({ width: 32, height: 18 }).toBitmap()
    const sig: number[] = []
    for (let i = 0; i + 3 < thumb.length; i += 4) sig.push(Math.round((thumb[i] + thumb[i + 1] + thumb[i + 2]) / 3))
    if (!screenChanged(meetingSig, sig)) return { changed: false }
    meetingSig = sig
    const text = await readPicture(eye, shot, 'meeting')
    return text ? { changed: true, text, by: eye.label } : { changed: true }
  })

  /* The live meeting notes, brought up to date (see shared/meeting.ts LIVE NOTES). */
  ipcMain.handle(
    IPC.meetingNotes,
    async (_e, req: { session: Listening; previous: string; since: number }): Promise<string | null> => {
      const model = backgroundModel()
      if (!model || !req?.session) return null
      const { system, user } = liveNotesRequest(req.session, String(req.previous ?? ''), Number(req.since) || 0)
      const text = await cloud.complete(
        model,
        [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        { numPredict: 1200 }
      )
      return text?.trim() || null
    }
  )

  /**
   * Open a picture the model named, after the user pressed the card.
   *
   * There is no autonomous path here either. The read itself is harmless;
   * what needs the click is that this is the one read that SENDS what it
   * reads, to a model provider, on a path the model chose. So the path is
   * on the card in the words the model wrote, and what comes back is the
   * resolved form of that same string.
   */
  ipcMain.handle(IPC.lookFile, (_e, req: { path?: string }) => lookAtFile(req?.path ?? ''))

  /**
   * Clicking and typing on the real desktop.
   *
   * The permission question was settled by the user, plainly: "My Gmail tab
   * is literally open. I'm giving it permission to do it." The refusal they
   * hit was honest - Wumpy could see the screen and could not touch it - so
   * what changed is the capability, not a prompt telling the model to claim
   * one it does not have.
   *
   * What is enforced here, where the model cannot reach it: it only runs
   * while browser control is on, it needs a screenshot to aim by, and every
   * step reports back. The rest - whether to run at all - is the approval
   * mode, like every other proposal.
   */
  ipcMain.handle(IPC.doRun, working('working on the screen', async (_e, req: { body: string; orders?: unknown }) => {
    if (!settings.get('browserEnabled')) {
      return {
        ran: [],
        refused: 'Controlling the screen is turned off in settings (browserEnabled).'
      }
    }
    /* Shortcuts alone go to the window the last look was of (@shared/steps aimShortcuts). */
    const plan = aimShortcuts(readPlan(req.body), lastWindowSeen)
    /* What the user said not to do, read from their typed messages by the
       renderer (@shared/forbid). Only well-formed ones are kept; a malformed
       list can only ever forbid less, never permit more than no list. */
    const orders = (Array.isArray(req.orders) ? req.orders : []).filter(
      (o): o is Order =>
        Boolean(o) && typeof o.said === 'string' && ['submit', 'pay', 'delete', 'enter'].includes(o.act)
    )
    /* The look the plan was made from, to tell afterwards whether it did anything. */
    const before = lastLook()
    const result = await runPlan(plan, panel.liveWindow(), desktopSend, orders, aimCheck)
    /*
     * And then look again, always.
     *
     * A click whose result nobody saw is a click the model has to guess
     * about, and guessing is how the next one lands somewhere wrong. Pairing
     * every plan with a fresh screenshot makes the loop the user described -
     * look, act, look - the only loop there is.
     */
    let after =
      result.refused === null && settings.get('screenEnabled') ? await shotWithNames('step') : null
    /*
     * And say so when a click changed nothing (@shared/change). Asked once
     * more after a moment first, because a page that is still loading looks
     * the same as a click that missed for the first second.
     */
    if (after && after.picture !== false && clicked(result.ran.map((r) => r.step)) && unchanged(before, lastLook())) {
      await new Promise((r) => setTimeout(r, 1500))
      after = await shotWithNames('step')
      if (unchanged(before, lastLook())) {
        console.log('[wumpy] the screen did not change after the click')
        after = { ...after, unchanged: true }
      }
    }
    /* Clicks and keystrokes played into somebody else's app are the thing
       in here most worth being able to look up afterwards, so the line says
       how many steps and how many of them worked. The steps themselves are
       in the card in the transcript; what the timeline needs is that it
       happened, and when. */
    if (result.refused === null && result.ran.length) {
      const ok = result.ran.filter((s) => s.ok).length
      journal.add(
        'desktop',
        ok === result.ran.length
          ? `${result.ran.length} step${result.ran.length === 1 ? '' : 's'}`
          : `${ok} of ${result.ran.length} steps worked`
      )
    }
    return { ...result, problems: plan.problems, after }
  }))

  /* Pictures: made through the NVIDIA key and held in Wumpy's data until
     the card's Download or Add to gallery copies them out. The panel names
     a card or a gallery id, never a path, so it cannot open, copy or delete
     anything but a picture Wumpy made. */
  const images = new ImageMaker(
    (model) => cloud.speechKey(model),
    () => join(app.getPath('userData'), 'images'),
    app.getPath('userData'),
    (line) => console.log(`[wumpy] ${line}`)
  )
  /*
   * "also add self reflect for image creation": each picture is looked at by
   * a model that can see - the one in use when it can, else the eye it
   * borrows - beside what it was asked for, on the other key. Settings →
   * Style → Check each picture turns it off. See ImageMaker.reflect.
   */
  images.checker = async (path, prompt) => {
    if (settings.get('imageReflect') === false) return null
    const active = activeModel()
    const eye = seesMedia(active) && cloud.ready(active).ok ? active : (readyEye()?.id ?? agentSeer(active))
    if (!eye) return null
    /* Half size: plenty to see a barn by, and a quarter of the bytes. */
    const img = nativeImage.createFromPath(path)
    if (img.isEmpty()) return null
    const small = img.getSize().width > 640 ? img.resize({ width: 640, quality: 'good' }) : img
    const jpeg = small.toJPEG(80)
    const started = Date.now()
    const text = await cloud.complete(
      eye,
      [
        {
          role: 'user',
          content: pictureCheckPrompt(prompt),
          images: [{ kind: 'image' as const, dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`, width: 0, height: 0, bytes: jpeg.length }]
        }
      ],
      { numPredict: 160, pictures: true, otherKey: true }
    )
    const look = text ? readPictureCheck(text) : null
    console.log(`[wumpy] picture check by ${eye} in ${Date.now() - started}ms: ${look ? (look.ok ? 'ok' : `wrong - ${look.wrong}`) : 'no answer'}`)
    return look
  }
  const gallery = new Gallery(app.getPath('userData'), () => panel?.send(IPC.galleryChanged, null))
  theGallery = gallery
  const pictureCard = (key: string): ImageResult | null => {
    const shown = images.shown(key)
    return shown?.ok ? { ...shown, inGallery: gallery.has(images.entry(key)?.gallery) } : shown
  }
  /* As PNG: what every app pastes. The clipboard is the async one now. */
  const copyPicture = async (path: string): Promise<{ ok: boolean; message: string }> => {
    const png = nativeImage.createFromPath(path).toPNG()
    try {
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
    } catch (err) {
      return { ok: false, message: `It could not be copied (${String(err).slice(0, 80)}).` }
    }
    return { ok: true, message: 'Copied.' }
  }
  const openPicture = async (path: string): Promise<{ ok: boolean; message: string }> => {
    const why = await shell.openPath(path)
    return why ? { ok: false, message: why } : { ok: true, message: '' }
  }
  const download = (from: string, name: string): { ok: boolean; message: string; path?: string } => {
    try {
      const to = downloadTo(from, app.getPath('downloads'), name)
      /* A picture downloaded is a file it wrote, and the log says where. */
      journal.add('write', to)
      return { ok: true, message: `In Downloads: ${basename(to)}`, path: to }
    } catch (err) {
      return { ok: false, message: `It could not be saved (${String(err).slice(0, 80)}).` }
    }
  }
  ipcMain.handle(IPC.imageMake, working('a picture', async (_e, req: { prompt?: unknown; key?: unknown; again?: unknown }) => {
    const key = String(req?.key ?? '')
    const result = await images.make(String(req?.prompt ?? ''), key, req?.again === true)
    return result.ok && result.ms === undefined ? (pictureCard(key) ?? result) : result
  }))
  ipcMain.handle(IPC.imageShown, (_e, key: unknown) => pictureCard(String(key ?? '')))
  ipcMain.handle(IPC.imageUse, async (_e, req: { key?: unknown; how?: unknown }) => {
    const key = String(req?.key ?? '')
    const shown = images.shown(key)
    const entry = images.entry(key)
    if (!shown?.ok || !shown.path || !entry) return { ok: false, message: shown?.error ?? 'There is no picture to use.' }
    if (req?.how === 'open') return openPicture(shown.path)
    if (req?.how === 'folder') {
      shell.showItemInFolder(shown.downloaded ?? shown.path)
      return { ok: true, message: '' }
    }
    if (req?.how === 'copy') return copyPicture(shown.path)
    if (req?.how === 'download') {
      if (shown.downloaded) return { ok: true, message: `In Downloads: ${basename(shown.downloaded)}`, path: shown.downloaded }
      const r = download(shown.path, basename(shown.path))
      if (r.path) images.mark(key, { downloaded: r.path })
      return r
    }
    if (req?.how === 'gallery') {
      if (gallery.has(entry.gallery)) return { ok: true, message: 'In the gallery.' }
      try {
        const id = gallery.add(shown.path, entry.prompt ?? '', entry.model, basename(shown.path))
        images.mark(key, { gallery: id })
        /* To the paired devices, soon: a kept picture is a reason to sync. */
        lanSync?.nudge()
      } catch (err) {
        return { ok: false, message: `It could not be kept (${String(err).slice(0, 80)}).` }
      }
      return { ok: true, message: 'In the gallery.' }
    }
    return { ok: false, message: 'Not something a picture can do.' }
  })
  /* Reminders: kept here so they fire with the panel hidden, or after a
     restart (main/reminders.ts). A desktop notification, and a line in the
     chat for when they next look. */
  const reminders = new Reminders(
    app.getPath('userData'),
    (r) => {
      const late = r.late ? ` (it was due ${whenLabel(r.at)})` : ''
      console.log(`[wumpy] reminder: ${r.text}${late}`)
      try {
        if (Notification.isSupported()) {
          const note = new Notification({ title: 'Wumpy reminder', body: `${r.text}${late}`, urgency: 'critical' })
          note.on('click', () => panel?.show('a reminder was clicked'))
          note.show()
        }
      } catch (err) {
        console.warn('[wumpy] reminder notification failed:', err)
      }
      panel?.send(IPC.reminderDue, r)
    },
    () => panel?.send(IPC.remindersChanged, null)
  )
  ipcMain.handle(IPC.remindersList, () => reminders.all())
  ipcMain.handle(IPC.remindersAdd, (_e, req: { at?: unknown; text?: unknown }) =>
    reminders.add(Number(req?.at), String(req?.text ?? ''))
  )
  ipcMain.handle(IPC.remindersCancel, (_e, id: unknown) => reminders.cancel(String(id ?? '')))
  samples = new SampleStore(app.getPath('userData'))
  ipcMain.handle(IPC.samplesList, (_e, skill: unknown) => samples?.all(typeof skill === 'string' && skill ? skill : undefined) ?? [])
  ipcMain.handle(IPC.samplesAdd, (_e, req: { skill?: unknown; note?: unknown; text?: unknown; name?: unknown }) =>
    samples?.add(String(req?.skill ?? ''), String(req?.note ?? ''), String(req?.text ?? ''), typeof req?.name === 'string' ? req.name : undefined) ?? {
      error: 'Samples are not ready yet.'
    }
  )
  ipcMain.handle(IPC.samplesRemove, (_e, req: { skill?: unknown; which?: unknown }) =>
    samples?.remove(String(req?.skill ?? ''), String(req?.which ?? '')) ?? 0
  )
  setDetectorLog((line) => console.log(line))
  ipcMain.handle(IPC.detectorScore, (_e, texts: unknown) => detectAi(Array.isArray(texts) ? texts.map((t) => String(t ?? '')) : []))
  ipcMain.handle(IPC.detectorFetched, () => detectorFetched())
  ipcMain.handle(IPC.samplesForRun, (_e, req: { skill?: unknown; args?: unknown }) => samples?.forRun(String(req?.skill ?? ''), String(req?.args ?? '')) ?? '')
  /* After the panel has had a moment to load, so a late one also reaches the chat. */
  setTimeout(() => reminders.start(), 4000)
  app.on('before-quit', () => reminders.stop())

  ipcMain.handle(IPC.galleryList, () => gallery.list())
  ipcMain.handle(IPC.galleryFull, (_e, id: unknown) => gallery.full(String(id ?? '')))
  ipcMain.handle(IPC.galleryUse, async (_e, req: { id?: unknown; how?: unknown }) => {
    const id = String(req?.id ?? '')
    const kept = gallery.get(id)
    if (!kept) return { ok: false, message: 'That picture is not in the gallery any more.' }
    if (req?.how === 'download') return download(kept.path, kept.name)
    if (req?.how === 'open') return openPicture(kept.path)
    if (req?.how === 'copy') return copyPicture(kept.path)
    if (req?.how === 'remove') {
      if (!gallery.remove(id)) return { ok: false, message: 'It was already gone.' }
      lanSync?.nudge()
      return { ok: true, message: settings.get('shareGallery') !== false && lanSync?.peers().length ? 'Deleted, here and on your other devices.' : 'Deleted.' }
    }
    return { ok: false, message: 'Not something a picture can do.' }
  })

  ipcMain.handle(IPC.searchRun, async (_e, query: string) => {
    if (!settings.get('searchEnabled')) {
      return { results: [], provider: 'none', error: 'Search is turned off in settings.' }
    }
    console.log(`[wumpy] searching: ${query}`)
    const result = await webSearch(query, settings.get('searchApiKey') || undefined)
    /* The same rule as the chat's own ledger: a search that errored did not
       happen, so it is not recorded as though it had. */
    if (!result.error) journal.add('search', query)
    return result
  })

  /**
   * The single place that decides what happens to a proposed command.
   *
   * The renderer asks and obeys; it never works this out for itself, so a bug
   * or a tampered page cannot widen what is permitted.
   */
  function judge(command: string, shell?: ShellKind): CommandVerdict {
    const scope = currentAssistant().tools
    const readOnly = isReadOnly(command, shell)
    const risk = assessRisk(command, shell)
    const mode = settings.get('approvalMode')

    /**
     * Accept-all means accept all. Everything. Including the red ones.
     *
     * This was narrowed once already - from "stop for anything risky" to
     * "stop only for the severe ones" - and narrowing it again was still the
     * wrong shape of fix, because the user's answer both times was the same
     * one: "I SAID ALLOW EVERYTHING". They own the machine, they turned the
     * mode on deliberately, and a tool that keeps asking after being told
     * three times not to is not being careful, it is being disobedient.
     *
     * confirmRisky does not override it either. Leaving that as the escape
     * hatch would have meant nothing changed for someone who has it on and
     * has never heard of it, which is the user, which is everyone here.
     *
     * What is kept is the LABEL: the card is still outlined in red and still
     * says what the command does, so a destructive proposal is visible for
     * the second it sits there before it runs. Showing is not asking.
     *
     * The argument for a dialog is now entirely an argument for not using
     * this mode, and it is written down rather than enforced: with no gate
     * left, the only thing standing between a wrong guess and the machine is
     * the command the model proposes. That is where the care has to go - see
     * CLOSE_PROMPT, which exists because the first command to run under this
     * killed a tray icon the user wanted to keep.
     */
    const level = riskLevel(command, shell)
    const { allowed, auto } = decide({ readOnly, level, scope, mode, confirmRisky: settings.get('confirmRisky') })

    return { risk, allowed, scope, auto, readOnly, level }
  }

  ipcMain.handle(IPC.shellRisk, (_e, req: { command: string; shell?: ShellKind }) => judge(req.command, req.shell))

  /*
   * Background agents. They run what judge() would run without a click and
   * nothing else, so an agent never has more permission than the chat - and
   * nobody is asked anything on its behalf. See main/agents.ts.
   */
  agents = new Agents({
    model: () => resolveModel(),
    fallback: agentFallback,
    seer: agentSeer,
    slots: () => agentSlotsNow(),
    hold: (model) => cloud.holdKey(model),
    release: (model, key) => cloud.releaseKey(model, key),
    keyReady: (model, key) => cloud.keyReady(model, key),
    turn: (model, messages, key, opts) => cloud.agentTurn(model, messages, key, opts),
    world: () => ({
      platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
      mode: settings.get('approvalMode'),
      search: settings.get('searchEnabled'),
      cwd: settings.get('shellCwd') || homedir(),
      now: new Date().toLocaleString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      })
    }),
    run: async (command, shell) => {
      const verdict = judge(command, shell)
      /* Out of sight, an agent reads nothing that holds a secret - except on
         accept-all, where the chat already would: "make sure that accept all
         ACCEPTS EVERYTHING". Keeping this one back was the agent stopping
         where the chat did not, which is the mode asking after all. */
      if (touchesSecrets(command) && settings.get('approvalMode') !== 'all') {
        return { ran: false, ok: false, output: 'NOT RUN: agents do not read keys, passwords or credentials.' }
      }
      if (!settings.get('shellEnabled') || !verdict.allowed) {
        return { ran: false, ok: false, output: 'NOT RUN: running commands is turned off.' }
      }
      /* Reads only, except on accept-all. An agent works out of sight, so
         on manual and auto a change goes back to the chat as a command and
         runs there the way the user has said changes run. On accept-all it
         runs here: "make allow all literally allow everything" - handing it
         back only made the chat run it a turn later, or wait. */
      const acceptAll = settings.get('approvalMode') === 'all'
      if (!verdict.auto || (!verdict.readOnly && !acceptAll)) {
        const mode = settings.get('approvalMode')
        return {
          ran: false,
          ok: false,
          output:
            mode === 'manual'
              ? 'NOT RUN: every command needs the user’s click under their settings.'
              : 'NOT RUN: this one would change something. Agents only read: give the exact command in your report, and Wumpy runs it.'
        }
      }
      const result = await runCommand(command, shell, settings.get('shellCwd') || undefined)
      journal.add(
        'command',
        `${command} (by a background agent${result.exitCode === 0 ? '' : `, exit ${result.exitCode}`})`
      )
      const out = [
        `Exit code ${result.exitCode}${result.timedOut ? ' (timed out)' : ''}, ${(result.durationMs / 1000).toFixed(1)}s.`,
        result.stdout.trim() ? `Output:\n${result.stdout.trim()}` : 'No output.',
        result.stderr.trim() ? `Errors:\n${result.stderr.trim()}` : ''
      ]
      return { ran: true, ok: result.exitCode === 0, output: out.filter(Boolean).join('\n') }
    },
    search: async (query) => {
      if (!settings.get('searchEnabled')) return { ran: false, ok: false, output: 'NOT RUN: web search is off.' }
      if (settings.get('approvalMode') === 'manual') {
        return { ran: false, ok: false, output: 'NOT RUN: a search needs the user’s click under their settings.' }
      }
      const result = await webSearch(query, settings.get('searchApiKey') || undefined)
      if (!result.error) journal.add('search', `${query} (by a background agent)`)
      return result.error
        ? { ran: true, ok: false, output: `The search failed: ${result.error}` }
        : {
            ran: true,
            ok: true,
            output: result.results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join('\n')
          }
    },
    checkPage: (html) => checkHtml(html),
    checkCode: (code, lang) => checkCodeText(code, lang),
    runCode: (code, lang) => (isInteractive(code) ? runProgram(code, lang) : Promise.resolve(null)),
    probePage: (html, script) => probePage(html, script),
    sees: (model) => seesMedia(model),
    changed: () => panel.send(IPC.agentsChanged, agents?.list()),
    ready: (delivery) => panel.send(IPC.agentsReady, delivery),
    spent: (r) =>
      usage.add({
        model: r.model,
        via: providerFor(r.model) ?? 'unknown',
        promptTokens: r.promptTokens,
        completionTokens: r.completionTokens,
        generatingMs: r.ok ? r.ms : 0,
        ...(r.ok ? {} : { error: true, limited: r.limited })
      }),
    log: (line) => console.log(`[wumpy] ${line}`)
  })

  ipcMain.handle(IPC.agentsStart, (_e, req: { chatId: string; messageId: string; text: string }) => {
    if (!agents || !req?.chatId || !req.messageId || typeof req.text !== 'string') return null
    const asked = agentAsks(req.text)
    if (asked.length && agentSlotsNow() === 0) {
      return { refused: 'Background agents need at least two keys: the chat keeps one.' }
    }
    const started = asked.length ? agents.start(req.chatId, req.messageId, asked) : []
    const monitors = monitorAsks(req.text)
    const set = monitors.length ? agents.monitor(req.chatId, req.messageId, monitors) : []
    return { started, monitors: set }
  })
  ipcMain.handle(IPC.agentsList, () => agents?.list() ?? { agents: [], monitors: [] })
  ipcMain.handle(IPC.agentsStop, (_e, id: string) => agents?.stop(String(id)))
  ipcMain.handle(IPC.agentsWork, (_e, id: string) => agents?.transcript(String(id)) ?? null)
  ipcMain.handle(IPC.agentsPending, (_e, chatId: string) => agents?.pendingFor(String(chatId)) ?? [])
  ipcMain.handle(IPC.agentsDelivered, (_e, id: string) => agents?.delivered(String(id)))
  ipcMain.handle(IPC.agentsFile, (_e, id: string) => agents?.fileOf(String(id)) ?? null)
  ipcMain.handle(IPC.agentsSaved, (_e, id: string, path: string) => agents?.saved(String(id), String(path)))
  ipcMain.handle(IPC.agentsTakeOver, (_e, req: { chatId: string; messageId: string; request: string; path: string }) => {
    if (!agents || agentSlotsNow() === 0 || !req?.chatId || !req.messageId || typeof req.path !== 'string') return { started: false }
    /* Against the folder a write card resolves it against, not this
       process's: "games/crossy.html" that was there read as missing, and
       a change to it became a build from nothing. */
    const full = resolve(settings.get('shellCwd') || homedir(), req.path.replace(/^~(?=$|[\\/])/, homedir()))
    const ask = takeOverAsk(String(req.request ?? ''), req.path, existsSync(full))
    const started = agents.start(req.chatId, `${req.messageId}:take-over`, [ask])
    log(`[agents] took over a game the chat wrote itself: ${ask.title}`)
    return { started: started.length > 0 }
  })

  /**
   * Runs a command the user approved in the panel.
   *
   * The click in the renderer is the permission gate: the model only ever emits
   * text, and nothing reaches this handler without a person pressing Run. For
   * commands that match a risky pattern there is a second, native confirmation
   * that the page cannot draw or dismiss itself.
   */
  ipcMain.handle(
    IPC.shellRun,
    working('a command', async (
      _e,
      req: { command: string; shell: ShellKind; runId?: string }
    ): Promise<ShellResult | null> => {
      const command = req.command.trim()
      if (!command) return null

      // Scope is enforced here, not in the renderer and not by asking the
      // model nicely. /shell off is the only thing that turns it down now,
      // and it turns it off entirely.
      const verdict = judge(command, req.shell)
      if (!verdict.allowed) {
        const scope = verdict.scope
        return {
          command,
          shell: req.shell,
          cwd: '',
          stdout: '',
          stderr:
            scope === 'read'
              ? 'Wumpy may only read right now. Turn commands back on with /shell on.'
              : 'Running commands is turned off. Turn it back on with /shell on.',
          exitCode: -1,
          durationMs: 0,
          timedOut: false,
          truncated: false,
          readOnly: verdict.readOnly
        }
      }

      if (!settings.get('shellEnabled')) {
        return {
          command,
          shell: req.shell,
          cwd: '',
          stdout: '',
          stderr: 'Running commands is turned off in settings (shellEnabled).',
          exitCode: -1,
          durationMs: 0,
          timedOut: false,
          truncated: false,
          readOnly: verdict.readOnly
        }
      }

      /**
       * The dialog follows the same rule as the verdict.
       *
       * Deciding it separately here was how accept-all ended up stopping
       * for an uninstall it had already decided to allow: judge() said run
       * it, and then this asked anyway. The mode is named explicitly as
       * well as implied through verdict.auto, so that a future change to
       * what `auto` means cannot quietly put the dialog back.
       */
      const silent =
        verdict.auto ||
        settings.get('approvalMode') === 'all' ||
        !settings.get('confirmRisky')
      const risk = silent ? null : verdict.risk
      if (risk) {
        const { response } = await dialog.showMessageBox({
          type: 'warning',
          buttons: ['Cancel', 'Run anyway'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
          title: 'Wumpy wants to run a command',
          message: `This command ${risk}.`,
          detail: `${req.shell}

${command}`
        })
        if (response !== 1) return null
      }

      console.log(`[wumpy] running (${req.shell}): ${command}`)
      /*
       * Output goes to the card as the process writes it, not only when it
       * exits. Nothing new crosses the bridge that was not going to cross it
       * a few minutes later anyway - it just stops being a secret until then.
       */
      const runId = req.runId
      const result = await runCommand(
        command,
        req.shell,
        settings.get('shellCwd') || undefined,
        (text) => {
          if (runId) panel.send(IPC.shellProgress, { runId, text })
        }
      )
      /*
       * Recorded as it happens, by the code that ran it.
       *
       * The same reason renderer/ledger.ts exists - "I did not run
       * anything" is the worst sentence this app could produce - and here
       * as well as there, because the ledger is cleared with the chat and
       * the question is often asked a day later. A non-zero exit is kept
       * too: a command that ran and failed still ran.
       */
      journal.add(
        'command',
        result.timedOut
          ? `${command} (timed out)`
          : result.exitCode === 0
            ? command
            : `${command} (exit ${result.exitCode})`
      )
      return result
    })
  )

  /**
   * Key management, deliberately one-way.
   *
   * The renderer can ask which providers are configured, set a key, and clear
   * one. It cannot read a key back - there is no handler for that, which is
   * the point. A reply carries only whether it worked and why not.
   */
  ipcMain.handle(IPC.contextGet, () => ({
    text: notes.read(),
    path: notes.path(),
    truncated: notes.truncated()
  }))

  ipcMain.handle(IPC.skillList, () => skills.summaries())
  /*
   * Skills on every device: over Wi-Fi with paired devices (main/lansync.ts),
   * and through GitHub when they are signed in (main/skillsync.ts) - both, if
   * both are set up. Every message is one line: "shorten that down".
   */
  ipcMain.handle(
    IPC.skillSync,
    async (_e, req: { action: SyncAction; token?: string; arg?: string; to?: string }) => {
      const github = (): boolean => settings.get('skillSync') === true
      const wifi = (): boolean => settings.get('lanSync') !== false
      const paired = (): boolean => lanSync.peers().length > 0
      const arg = String(req?.arg ?? '').trim()
      const reply = (ok: boolean, message: string, changed = false): SyncReply => ({ ok, on: github() || (wifi() && paired()), message, changed, account: skillSync.status().account })
      switch (req?.action) {
        case 'off':
          settings.patch({ skillSync: false, lanSync: false })
          lanSync.stop()
          return reply(true, 'Sync off.')
        case 'pair': {
          const code = arg ? pairCode(arg) : null
          if (arg && !code) return reply(false, 'A code is six digits: `/sync pair 482913`.')
          settings.patch({ lanSync: true })
          /* Before listening: on Windows, a rule already there may spare them the box Windows shows. */
          const wall = await ensureFirewall(panelHandle())
          firewallSeen = { at: Date.now(), verdict: wall }
          const closed = reachable(wall) || wall.state === 'unknown' ? '' : ` (${wall.why} The other device may not find this one: Settings → Allow.)`
          await lanSync.start()
          if (!code) {
            const shown = lanSync.show()
            return reply(true, `On the other device: \`/sync pair ${shown.code}\` (lasts 5 min).${closed}`)
          }
          const r = await lanSync.join(code)
          if (r.changed) panel.send(IPC.skillsChanged, null)
          if (r.ok) journal.add('skill', r.message.replace(/\*\*/g, ''))
          if (!paired()) lanSync.stop()
          return reply(r.ok, `${r.message}${closed}`, r.changed)
        }
        case 'unpair': {
          /* Settings sends the device's id; said by its name. */
          const who = lanSync.peers().find((p) => p.id === arg)?.name ?? arg
          const gone = lanSync.unpair(arg)
          return reply(
            gone > 0,
            gone
              ? arg
                ? `Unpaired **${who}**, on all your devices.`
                : `This device left: unpaired ${gone === 1 ? 'it' : `all ${gone}`}.`
              : arg
                ? `No paired device called “${arg}”.`
                : 'Nothing is paired.'
          )
        }
        case 'update': {
          /* This device, by its own id or "this": the same as /update. */
          if (!arg || arg === lanSync.me().id || /^(this|me|here)$/i.test(arg)) {
            const r = await updateNow(false)
            return reply(r.ok, r.message)
          }
          const r = await lanSync.askUpdate(arg)
          return reply(r.ok, r.ok ? r.message : `**${r.peer ?? arg}**: ${r.message}.`)
        }
        case 'rename': {
          const to = String(req?.to ?? '').trim()
          if (!arg) return reply(false, 'Which device: `/sync rename desk to Work laptop`.')
          const r = lanSync.rename(arg, to)
          if (!r.ok) return reply(false, `No paired device called “${arg}”.`)
          return reply(true, to ? `**${r.was}** is **${r.name}** now, on all your devices.` : `**${r.was}** is back to **${r.name}**.`)
        }
        case 'status': {
          const parts: string[] = []
          if (wifi() && paired()) {
            parts.push(
              `Wi-Fi with ${lanSync
                .peers()
                .map((p) => `**${p.name}**${p.synced ? ` (synced ${ago(p.synced)})` : ''}${p.via ? ` via ${p.via}` : ''}`)
                .join(', ')} - this device is **${lanSync.me().name}**`
            )
          }
          if (github()) {
            const account = skillSync.status().account
            parts.push((await skillSync.token()) ? `GitHub${account ? ` as **${account}**` : ''}` : 'GitHub, but no token here (`/sync key <token>`)')
          }
          return reply(true, parts.length ? `Syncing skills: ${parts.join(' · ')}.` : 'Sync is off. `/sync pair` (Wi-Fi) or `/sync on` (GitHub).')
        }
        case 'key': {
          const kept = skillSync.setToken(String(req.token ?? ''))
          if (!kept.ok) return reply(false, kept.why)
          if (!String(req.token ?? '').trim()) return reply(true, 'Token removed.')
          settings.patch({ skillSync: true })
          break
        }
        case 'on':
          settings.patch({ skillSync: true, lanSync: true })
          break
      }
      /* now, on, key: everything that is set up, at once. */
      const first = req?.action === 'on' || req?.action === 'key'
      const done: string[] = []
      let ok = true
      let changed = false
      if (wifi() && paired()) {
        await lanSync.start()
        for (const r of await lanSync.syncAll()) {
          /* Who with first, then which way each thing went. */
          done.push(`**${r.peer}**: ${r.message}`)
          ok &&= r.ok
          changed ||= r.changed
        }
      }
      let viaGithub: SyncResult | null = null
      if (github() && ((await skillSync.token()) || !done.length)) {
        viaGithub = await skillSync.sync()
        ok &&= viaGithub.ok
        changed ||= viaGithub.changed
      }
      if (changed) panel.send(IPC.skillsChanged, null)
      if (!done.length && !viaGithub) return reply(false, 'Sync is off. `/sync pair` (Wi-Fi) or `/sync on` (GitHub).')
      if (viaGithub && !viaGithub.ok && !done.length) {
        /* Nothing on Wi-Fi either: say both ways in. */
        const unsigned = viaGithub.message.startsWith('Not signed in')
        return reply(false, unsigned ? `${viaGithub.message.replace(/\.$/, '')} — or \`/sync pair\` to sync over Wi-Fi.` : viaGithub.message)
      }
      if (viaGithub) done.push(viaGithub.ok ? `**GitHub**: ${viaGithub.message}` : viaGithub.message.replace(/\.$/, ''))
      const account = skillSync.status().account
      const warn = first && viaGithub?.ok ? " Keep secrets out — anyone with the gist's link can read it." : ''
      const head = first ? `**Skills syncing**${viaGithub?.ok && account ? ` via ${account}` : ''}` : 'Synced both ways'
      return reply(ok, `${head}: ${done.join(' · ')}.${warn}`, changed)
    }
  )
  ipcMain.handle(
    IPC.syncInfo,
    async (): Promise<SyncInfo> => ({
      wifi: settings.get('lanSync') !== false,
      peers: lanSync.peers().map(({ id, name, host, synced, here, via, build }) => ({ id, name, host, synced, here, via, ...(build ? { build: readBuild(build) ?? undefined } : {}) })),
      me: { ...lanSync.me(), build: myBuild() },
      github: { on: settings.get('skillSync') === true, account: skillSync.status().account, token: Boolean(await skillSync.token()) },
      /* A minute old at most: on Windows the check is a PowerShell, and Settings asks every ten seconds. */
      firewall: { ...(await firewallNow(60_000)), reached: lanSync.reached() ?? undefined }
    })
  )
  /* Settings' "Check again" and "Allow". */
  ipcMain.handle(IPC.firewall, async (_e, req: { allow?: boolean }) => {
    const verdict = req?.allow ? await allowThroughFirewall(panelHandle()) : await checkFirewall()
    firewallSeen = { at: Date.now(), verdict }
    journal.add('skill', `firewall: ${verdict.why}`)
    return verdict
  })
  ipcMain.handle(IPC.skillGet, (_e, name: string) => skills.get(String(name ?? '')))
  ipcMain.handle(IPC.skillFolder, async (_e, open: boolean) => {
    skills.seed()
    if (open === true) await shell.openPath(skills.dir)
    return skills.dir
  })

  /* /github and /replicate: saved where they say (main/pulls.ts). */
  const pulls = new Pulls({
    record: join(app.getPath('userData'), 'pulled.json'),
    places: {
      downloads: app.getPath('downloads'),
      desktop: app.getPath('desktop'),
      documents: app.getPath('documents'),
      pictures: app.getPath('pictures'),
      home: homedir()
    },
    /* GitHub's downloads: the status, and the body up to `cap` (null past it, or when it fails). */
    get: async (url, cap) => {
      try {
        const res = await net.fetch(url, { signal: AbortSignal.timeout(5 * 60_000), redirect: 'follow' })
        if (!res.ok) return { status: res.status, body: Buffer.alloc(0) }
        if (Number(res.headers.get('content-length') ?? 0) > cap) return null
        const body = Buffer.from(await res.arrayBuffer())
        return body.length > cap ? null : { status: res.status, body }
      } catch {
        return null
      }
    }
  })
  pullsRef = pulls
  ipcMain.handle(IPC.pullRun, async (_e, req: { where: string; name: string; to: string; rebuild: boolean }) => {
    const ask = {
      where: String(req?.where ?? ''),
      name: String(req?.name ?? ''),
      to: String(req?.to ?? ''),
      cwd: settings.get('shellCwd') || homedir(),
      anywhere: settings.get('approvalMode') === 'all'
    }
    const r = req?.rebuild === true ? pulls.rebuild(ask) : await pulls.github(ask)
    log(`[pull] ${req?.rebuild ? 'rebuild' : 'github'} ${ask.where.slice(0, 120)}: ${r.ok ? (r.rebuild ? `to ${r.path}` : `${r.files.length} files to ${r.path}`) : r.why}`)
    if (r.ok && !r.rebuild) journal.add('write', r.path)
    return r
  })
  ipcMain.handle(IPC.pullPage, (_e, token: string, html: string) => {
    const r = pulls.savePage(String(token ?? ''), String(html ?? ''))
    log(`[pull] rebuilt page: ${r.ok ? r.path : r.why}`)
    if (r.ok) journal.add('write', r.path)
    return r
  })

  ipcMain.handle(
    IPC.skillSave,
    (_e, req: { name: string; description?: string; triggers?: string[]; body: string; argumentHint?: string; aliases?: string[] }) => {
      const result = skills.save(req)
      if (result.ok) journal.add('skill', `${result.name}: ${result.did}`)
      if (result.ok) syncSoon()
      return result
    }
  )

  ipcMain.handle(IPC.contextSet, (_e, req: { text: string; append?: boolean; forget?: boolean }) => {
    if (req?.forget) {
      const r = notes.forget(String(req.text ?? ''))
      shareMemoryNow()
      return { ok: r.ok, why: r.why, text: notes.read(), truncated: notes.truncated(), removed: r.removed }
    }
    const result = req?.append ? notes.add(req.text ?? '') : notes.write(req?.text ?? '')
    shareMemoryNow()
    const already = 'already' in result && result.already === true
    return { ok: result.ok, why: result.why, text: notes.read(), truncated: notes.truncated(), already }
  })

  ipcMain.handle(IPC.keyStatus, async () => ({
    configured: keys.configured(),
    /* Asked again when something is down, so a daemon started a moment
       ago counts now. A refused connection on localhost is instant. */
    local: await (PROVIDER_IDS.some((id) => PROVIDERS[id].keyless && !localUp.has(id))
      ? checkLocal().then(() => {
          /* Installed and not running: started, and the list fills in when
             it answers (checkLocal tells the panel). */
          if (!localUp.has('ollama')) void wakeLocal()
        })
      : Promise.resolve()
    ).then(() => [...localUp]),
    localModels,
    canStore: storesSecurely(),
    counts: Object.fromEntries(PROVIDER_IDS.map((id) => [id, keys.count(id)]))
  }))

  /**
   * Checks every key in a paste, not the blob.
   *
   * looksLikeKey refuses anything containing a space, which is right for one
   * key and wrong for five - and five is the point, because Gemini's free
   * tier is five requests a minute PER PROJECT.
   */
  function vetKeys(provider: ProviderId, blob: string): { ok: boolean; why: string } {
    const list = KeyStore.split(blob)
    if (!list.length) return { ok: false, why: 'No key was given.' }
    for (const [i, one] of list.entries()) {
      const verdict = looksLikeKey(provider, one)
      if (!verdict.ok) {
        return {
          ok: false,
          why: list.length > 1 ? `Key ${i + 1} of ${list.length}: ${verdict.why}` : verdict.why
        }
      }
    }
    return { ok: true, why: '' }
  }

  ipcMain.handle(IPC.keyAdd, (_e, req: { provider: ProviderId; key: string }) => {
    const provider = req?.provider
    if (!isProviderId(provider)) return { ok: false, why: 'Unknown provider.' }
    if (!storesSecurely()) return { ok: false, why: NOT_SECURE }
    const verdict = vetKeys(provider, req.key ?? '')
    if (!verdict.ok) return { ok: false, why: verdict.why }
    const total = keys.add(provider, req.key)
    void refreshModels()
    /* The provider and the count. NOTHING ELSE EVER: not the key, not a
       masked form of it, not its length. This boundary is one-way in the
       preload and it is one-way onto the disk too. */
    journal.add('key', `${PROVIDERS[provider].label}: added, ${total} in all`)
    return { ok: true, why: '', label: PROVIDERS[provider].label, total }
  })

  ipcMain.handle(IPC.keySet, (_e, req: { provider: ProviderId; key: string }) => {
    const provider = req?.provider
    if (!isProviderId(provider)) {
      return { ok: false, why: 'Unknown provider.' }
    }
    if (!storesSecurely()) {
      // Refused rather than stored in the clear. A key the user believes is
      // encrypted and is not would change which key they were willing to paste.
      return { ok: false, why: NOT_SECURE }
    }
    const verdict = vetKeys(provider, req.key ?? '')
    if (!verdict.ok) return { ok: false, why: verdict.why }

    keys.set(provider, req.key.trim())
    void refreshModels()
    journal.add(
      'key',
      `${PROVIDERS[provider].label}: replaced, ${keys.count(provider)} in all`
    )
    return { ok: true, why: '', label: PROVIDERS[provider].label, total: keys.count(provider) }
  })

  /**
   * Which keys still work, without spending a request to find out.
   *
   * Built after measuring this machine's own pool: three of twenty keys
   * answer 401 "the bound service account is deleted or disabled". They had
   * been in the rotation for weeks, so about one turn in seven paid a
   * request to rediscover a dead key, and the quota meter was counting a
   * ceiling that included them.
   */
  ipcMain.handle(IPC.keyCheck, async (_e, req: { provider: ProviderId }) => {
    const provider = req?.provider
    if (!isProviderId(provider)) return { ok: false, why: 'Unknown provider.', keys: [] }
    if (!keys.count(provider)) {
      return { ok: false, why: `No ${PROVIDERS[provider].label} key to check.`, keys: [] }
    }
    const results = await cloud.checkKeys(provider)
    return { ok: true, why: '', keys: results, label: PROVIDERS[provider].label }
  })

  /**
   * Drops the keys the check found dead, by position.
   *
   * The alternative was pasting the whole list again to lose three of
   * twenty, which risks the seventeen that work for the sake of the three
   * that do not.
   */
  ipcMain.handle(IPC.keyDrop, (_e, req: { provider: ProviderId; numbers: number[] }) => {
    const provider = req?.provider
    if (!isProviderId(provider)) return { ok: false, why: 'Unknown provider.' }
    const asked = Array.isArray(req?.numbers) ? req.numbers.map(Number) : []
    if (!asked.length) return { ok: false, why: 'Say which ones, by number.' }
    const before = keys.count(provider)
    const { removed, total } = keys.drop(provider, asked)
    if (!removed.length) {
      return { ok: false, why: `There ${before === 1 ? 'is' : 'are'} only ${before} key(s).` }
    }
    void refreshModels()
    journal.add(
      'key',
      `${PROVIDERS[provider].label}: dropped ${removed.map((n) => `#${n}`).join(', ')}, ` +
        `${total} left`
    )
    return { ok: true, why: '', removed, total, label: PROVIDERS[provider].label }
  })

  ipcMain.handle(IPC.keyClear, (_e, req: { provider: ProviderId }) => {
    if (!isProviderId(req?.provider)) {
      return { ok: false, why: 'Unknown provider.' }
    }
    keys.clear(req.provider)
    // A tier pointed at that provider has just become unavailable, and the
    // status bar should say so rather than failing at send time.
    void refreshModels()
    journal.add('key', `${PROVIDERS[req.provider].label}: all removed`)
    return { ok: true, why: '' }
  })

  ipcMain.on(IPC.chatAbort, (_e, requestId: string) => cloud.abort(requestId))
  ipcMain.on(IPC.panelRefocus, () => panel.forceFocus())
  ipcMain.on(IPC.panelHide, () => panel.hide('the close button'))
  ipcMain.on(IPC.panelPin, (_e, pinned: boolean) => panel.setPinned(pinned))
  ipcMain.on(IPC.panelDock, (_e, dock: Dock) => panel.setDock(dock))
  /* A page that has just loaded has no idea whether it is on screen. */
  ipcMain.handle(IPC.panelVisible, () => panel.onScreen)
  ipcMain.handle(IPC.hotkeyState, () => hotkeyState)

  /**
   * Copying, from here rather than from the page.
   *
   * The page's own clipboard needs document focus, and this window often does
   * not have it - so the Copy buttons failed silently and Ctrl+Shift+C
   * claimed success regardless. Reported by the renderer as
   * "NotAllowedError: Write permission denied". Returns whether it worked, so
   * the panel can stop saying "Copied" when it did not.
   */
  ipcMain.handle(IPC.clipboardWrite, (_e, text: string) => {
    const out = String(text ?? '')
    if (!out) return false
    try {
      clipboard.writeText(out)
      return true
    } catch (err) {
      console.warn(`[wumpy] could not write the clipboard: ${(err as Error)?.message ?? 'unknown'}`)
      return false
    }
  })

  // ---- what the user typed, for the composer's history ----
  ipcMain.handle(IPC.historyGet, () => inputHistory.all())
  ipcMain.handle(IPC.historyAdd, (_e, text: string) => inputHistory.add(text))

  // ---- saved chats ----
  ipcMain.handle(IPC.chatsList, (): ChatSummary[] => chats.list())
  ipcMain.handle(IPC.chatsLoad, (_e, id: string) => chats.load(id))
  ipcMain.handle(
    IPC.chatsSave,
    (_e, chat: { id: string; title?: string; messages: ChatMessage[] }) => chats.save(chat)
  )
  ipcMain.handle(IPC.chatsRename, (_e, id: string, title: string) => chats.rename(id, title))
  ipcMain.handle(IPC.chatsDelete, (_e, id: string) => {
    /* Counts, not titles. A conversation's title is written from its first
       message, so recording it would put a piece of what somebody said into
       a file that promises not to hold any. "Where did my chat go" is
       answered by the fact and the time. */
    if (id === '*') {
      const removed = chats.deleteAll()
      if (removed) journal.add('chat', `${removed} conversation${removed === 1 ? '' : 's'} deleted`)
      return removed
    }
    const gone = chats.delete(id)
    if (gone) journal.add('chat', 'one conversation deleted')
    return gone
  })
}

/**
 * Start Wumpy when Windows starts.
 *
 * This did nothing at all when run from source. The guard was
 * `if (!app.isPackaged) return`, written because registering the bare
 * Electron binary would start an empty Electron on login and not Wumpy. True,
 * and the wrong conclusion: the tray menu still showed a checkbox, the
 * setting still saved as on, and nothing was ever written to the Run key. The
 * user turned it on, shut down, booted, and found no tray icon — which is
 * exactly what a silently-skipped feature looks like from outside.
 *
 * The fix is to register the thing that actually works, which is the same
 * command used to start it by hand: the Electron binary WITH the app
 * directory as its first argument. A packaged build is its own executable and
 * needs no such argument.
 *
 * --hidden keeps it in the tray on login rather than opening the panel over
 * whatever Windows is still finishing.
 */
function syncLaunchAtLogin(enabled: boolean): void {
  if (process.platform === 'linux') {
    linuxAutostart(enabled)
    return
  }
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']
  })
}

/**
 * Electron's login item does nothing on Linux; desktops start what is in
 * ~/.config/autostart instead (Omarchy's session included). Written only when
 * packaged: a development checkout started at every login is not wanted.
 */
function linuxAutostart(enabled: boolean): void {
  const file = join(homedir(), '.config', 'autostart', 'wumpy.desktop')
  try {
    if (!enabled || !app.isPackaged) {
      if (existsSync(file)) unlinkSync(file)
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    const exec = process.env.APPIMAGE ?? launchPath(process.execPath, existsSync)
    writeFileSync(
      file,
      ['[Desktop Entry]', 'Type=Application', 'Name=Wumpy', `Exec="${exec}" --hidden`, 'Icon=wumpy', ''].join('\n')
    )
  } catch (err) {
    console.warn('[wumpy] could not update the autostart entry:', err)
  }
}

/* ------------------------------------------------------------------ bootup */

void app.whenReady().then(async () => {
  /* Losing the lock means this process owns nothing and shows nothing. */
  if (!isPrimary) return

  settings = new SettingsStore()
  /* Before anything reads the model: the panel, the tray and the status all
     ask for it during this same boot. */
  moveOffGoogle()
  moveOffGone()
  moveToChosenVoice()
  chats = new ChatStore()
  inputHistory = new InputHistory()
  keys = new KeyStore()
  notes = new ContextStore()
  skills = new SkillStore()
  skillSync = new SkillSync(skills, (line) => console.log(line))
  const skillStore = skills
  settingsShare = new SettingsShare(app.getPath('userData'), settings)
  const share = settingsShare
  /* Memory too: "make memory sync" (@shared/memorysync). Wi-Fi only. */
  const memoryShare = new MemoryShare(app.getPath('userData'), notes)
  shareMemoryNow = () => {
    if (settings.get('shareMemory') !== false && memoryShare.observe()) lanSync?.nudge()
  }
  /* A shared setting changed here, by whoever: the paired devices come for it. */
  let settingsBefore = settings.all()
  settings.onChange((next) => {
    const prev = settingsBefore
    settingsBefore = next
    if (settings.get('shareSettings') !== false && share.saw(prev, next)) lanSync?.nudge()
  })
  lanSync = new LanSync({
    dir: app.getPath('userData'),
    /* The skills, and the voice calibration riding along as "@voice" while
       sharing it is on (see WumpySettings.shareVoice). Never dropped from
       here: forgetting a voice on one device is not forgetting it on all. */
    store: {
      syncView: (also) => {
        const view = skillStore.syncView(also)
        const voice = settings.get('shareVoice') ? sharedVoice() : null
        if (voice) view[SHARED_VOICE] = voice
        const mine = settings.get('shareSettings') !== false ? share.view() : null
        if (mine) view[SHARED_SETTINGS] = mine
        const memory = settings.get('shareMemory') !== false ? memoryShare.view() : null
        if (memory) view[SHARED_MEMORY] = memory
        return view
      },
      put: (name, text, from) => {
        if (name === SHARED_MEMORY) {
          if (settings.get('shareMemory') === false) return false
          const took = memoryShare.take(text)
          if (took.added.length || took.removed.length) {
            const line = `Memory from **${from ?? 'another device'}**: ${memoryWords(took.added, took.removed)}.`
            journal.add('skill', line.replace(/\*\*/g, ''))
            panel?.send(IPC.syncNote, line)
          }
          return took.ok
        }
        if (name === SHARED_SETTINGS) {
          if (settings.get('shareSettings') === false) return false
          const took = share.take(text)
          /* A new dino best shows itself on the game's own HI: not a note in the chat. */
          const told = took.changed.filter((k) => k !== 'dinoHigh')
          if (told.length) {
            if (took.patch.model) void refreshModels()
            tray?.refresh()
            const line = `Settings from **${from ?? 'another device'}**: ${settingWords(told)}.`
            journal.add('skill', line.replace(/\*\*/g, ''))
            panel?.send(IPC.syncNote, line)
          }
          return took.ok
        }
        if (name !== SHARED_VOICE) return skillStore.put(name, text)
        /* Settings reads the voiceprint's state each time it is opened, so
           there is nothing to push: it shows "calibrated" from then on. */
        return settings.get('shareVoice') && takeSharedVoice(text)
      },
      drop: (name) => (name.startsWith('@') ? false : skillStore.drop(name))
    },
    pictures: () => (settings.get('shareGallery') !== false ? theGallery : null),
    /* The end of this log, to one of their own paired devices that asks:
       "it works in the terminal but not in Wumpy" on a laptop nobody here
       can see. Sealed like everything else on this connection. */
    diagnostics: () => {
      const file = logPath()
      const size = statSync(file).size
      const fd = openSync(file, 'r')
      try {
        const want = Math.min(size, 200_000)
        const buf = Buffer.alloc(want)
        readSync(fd, buf, 0, want, size - want)
        return buf.toString('utf8')
      } finally {
        closeSync(fd)
      }
    },
    /*
     * The API keys: "allow devices to sync keys, because for some reason I
     * lost 2 keys". Only where they are stored encrypted, so a key is never
     * taken onto a device that would keep it in the clear.
     */
    keys: () =>
      settings.get('shareKeys') !== false && keys.available()
        ? {
            set: () => keys.syncSet(),
            take: (set) => {
              keys.takeSync(set)
              void refreshModels()
            },
            hash: keyHash,
            valid: (provider, key) =>
              isProviderId(provider) && !PROVIDERS[provider].keyless && looksLikeKey(provider, key).ok
          }
        : null,
    name: hostname() || 'another device',
    log: (line) => console.log(line),
    changed: () => {
      panel?.send(IPC.skillsChanged, null)
      syncSoon()
    },
    note: (text) => {
      journal.add('skill', text.replace(/\*\*/g, ''))
      panel?.send(IPC.syncNote, text)
    },
    build: () => myBuild(),
    /* Another device asked: "also allow us to sync versions". The same as
       typing /update here, said in the panel and the timeline. */
    update: (from, want) => {
      const line = `**${from}** asked this device to update.`
      journal.add('skill', line.replace(/\*\*/g, ''))
      panel?.send(IPC.syncNote, line)
      updateWhenAsked(want, (said) => {
        console.log(`[wumpy] update asked by ${from}: ${said}`)
        journal.add('skill', `update asked by ${from}: ${said}`)
        panel?.send(IPC.syncNote, said)
      })
    },
    seal: (secret) => (storesSecurely() ? `enc:${safeStorage.encryptString(secret).toString('base64')}` : null),
    open: (sealed) => {
      try {
        return sealed.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(sealed.slice(4), 'base64')) : null
      } catch {
        return null
      }
    }
  })
  pools = new PoolStore()
  cloud = new CloudClient(keys, pools, { up: (p) => localUp.has(p), refresh: wakeLocal, why: () => localWhy })
  /* On a local model after a reboot that did not start Ollama: start it now, not at the first question. */
  if (providerFor(activeModel()) === 'ollama') void wakeLocal()
  usage = new UsageStore()
  /* The panel is told about every line, so a `/log` on screen keeps up
     with the hourly ranking rather than being a snapshot of the moment it
     was asked for. `panel` is built on the next line and nothing can add a
     line before then, but the guard costs nothing and the order of this
     block is not something to depend on. */
  journal = new JournalStore(() => panel?.send(IPC.journalChanged, null))
  /* First line of every session. The gaps between these are what explain
     gaps in the timeline: Wumpy was not running. */
  journal.add('start', `version ${app.getVersion()}`)
  /* A refusal is worth a line: it is the usual reason an answer came from a
     different model than the one the status bar was showing. Repeats inside
     a minute are folded - one turn against twenty keys can produce a dozen
     of these, all of them the same fact. See QUIET_REPEATS. */
  whenLimited((provider, note) =>
    journal.add('limit', `${PROVIDERS[provider].label}: ${note || 'refused for quota'}`)
  )
  panel = new Panel(settings)
  /* A saved page's [open it] link (/github, /replicate): shown in their default browser. */
  panel.ownPage = (url) => {
    const page = pullsRef?.opens(url) ?? ''
    if (page) void shell.openPath(page)
    return Boolean(page)
  }
  /* "Preload the model": Wumpy brought up is a message coming, so a local
     model Ollama let go (half an hour idle, or another one loaded since)
     starts loading while it is typed, not after it is sent. */
  panel.onShown = () => void warmLocal(true)

  priority = new PriorityManager(() => panel.browserWindow)

  /**
   * The background re-ranking, which is subordinate to everything.
   *
   * Asked for: one key measures the models about once an hour, the other
   * answers questions, and the measuring stops the moment the user needs
   * the account. Every rule about when it may go is in @shared/ranking;
   * what is wired here is the four things it cannot know by itself - what
   * a real preamble looks like, how many keys there are, what the user's
   * traffic is doing, and where the numbers are kept.
   */
  ranker = new Ranker({
    probe: (id, preamble, key, signal) => cloud.probeModel(id, preamble, key, signal),
    preamble: () => {
      const forProbe = currentAssistant()
      return systemPromptFor(forProbe, forProbe.tools)
    },
    state: () => {
      const provider = providerFor(activeModel())
      return {
        on: settings.get('autoRank'),
        keys: provider ? keys.count(provider) : 0,
        everyMs: everyMsOf(settings.get('rankEveryMin'))
      }
    },
    traffic: () => {
      const provider = providerFor(activeModel())
      const gap = provider ? PROVIDERS[provider].minGapMs : 0
      return {
        busy: turnStartedAt !== null || (agents?.active() ?? 0) > 0 || (limitTester?.busy ?? false),
        sinceTurnMs: lastTurnEndedAt ? Date.now() - lastTurnEndedAt : Infinity,
        lastMinute: provider ? requestsInLastMinute(provider) : 0,
        /* The pacer's own ceiling rather than a second number to keep in
           step with it: minGapMs is what the app believes the account
           allows, and the ranker should believe the same thing. */
        perMinute: gap > 0 ? Math.round(60_000 / gap) : 0,
        sinceLimitedMs: provider ? sinceLimited(provider) : Infinity
      }
    },
    record: (result) => {
      /* The ledger first, because this spent one of the user's requests
         and `/usage` is where they look to find out what did. Same rule
         as `/model check`: a probe that never reached the provider is not
         a request. */
      if (spent(result.state)) {
        usage.add({
          model: result.model,
          via: result.provider || 'unknown',
          generatingMs: result.ms,
          error: !usable(result.state),
          limited: result.state === 'limited'
        })
        usage.flush()
      }
      /* Merged, never replaced: a sweep measures one model at a time and
         the other eight numbers are still the best known. */
      settings.patch({
        latencies: {
          ...settings.get('latencies'),
          ...freshLatencies([result], usage.today().date)
        }
      })
    },
    /*
     * ONE LINE PER SWEEP, written when it starts and finished in place when
     * it ends - so `/log` says when the re-ranking happened rather than
     * when it got round to the last model, and a sweep interrupted by a
     * restart still shows that it ran. Not one line per model: nine an hour
     * would be most of the history, and what each model measured is in
     * `/model`, which is where somebody looking for a number goes.
     */
    began: (sweep) => journal.add('rank', sweepOpen(sweep.asked)),
    swept: (sweep) => {
      const done = sweepLine(sweep)
      if (!journal.amend('rank', sweepOpen(sweep.asked), done)) journal.add('rank', done)
    },
    /* And the times it did not run. The reason is formatted here because
       only this side knows which model is answering, which is the cause
       nothing about the ranking mentions. */
    stoodDown: (why) => journal.add('rank', rankNote(why, modelLabel(activeModel()))),
    /* Its own small file rather than settings.json: it changes every few
       minutes during a sweep, and settings is the user's. */
    load: () => {
      const file = join(app.getPath('userData'), 'ranking.json')
      return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SavedSweep) : null
    },
    save: (saved) => writeFileSync(join(app.getPath('userData'), 'ranking.json'), JSON.stringify(saved))
  })
  ranker.start()
  /* Skills from their other devices: shortly after start, then every 30 minutes, when it is on. */
  setTimeout(() => void syncInBackground('start'), 45_000).unref?.()
  setInterval(() => void syncInBackground('every 30 minutes'), 30 * 60_000).unref?.()
  /* Paired over Wi-Fi: listening from the start, so their other devices find this one. */
  if (settings.get('lanSync') !== false && lanSync.peers().length) void lanSync.start()
  setTimeout(() => void firewallAtStart(), 25_000).unref?.()
  setVoiceprintLog((line) => console.log(line))
  /* Updates on Windows, from the releases each push publishes, shown in the
     panel's header and installed once nobody is using Wumpy; on Linux, from
     the source folder it was built from, by /update. See updater.ts. */
  startUpdates({
    log: (line) => console.log(line),
    changed: (state) => panel.send(IPC.updateState, state),
    idle: () =>
      busyNow() === null &&
      !panel.onScreen &&
      Date.now() - Math.max(startedAt, lastTurnEndedAt) >= QUIET_FOR_MS,
    /* Never in the middle of work, however the restart was asked for. */
    restart: (why, typed) => restartWhenFree(why, typed),
    answering: () => busyNow() !== null,
    build: () => myBuild()
  })

  /*
   * Each key's real limit, measured while nobody is using Wumpy (see
   * main/limits.ts), and kept to by the pacer from then on. What earlier
   * tests found is applied now, before anything is asked.
   */
  const applyLimits = (): void => {
    const saved = settings.get('keyLimits') ?? {}
    for (const [id, limit] of Object.entries(saved)) {
      const [provider, at] = id.split(':')
      if (provider !== 'nvidia') continue
      setKeyGap(provider as ProviderId, Number(at), gapFor(limit, keys.count(provider as ProviderId)))
    }
  }
  applyLimits()
  const startedAt = Date.now()
  limitTester = new LimitTester({
    /* NVIDIA only: its limit is one per key whatever the model. Google's
       differs by model, so a reading on one would pace another wrongly. */
    provider: () => (providerFor(activeModel()) === 'nvidia' ? 'nvidia' : null),
    keys: () => {
      const provider = providerFor(activeModel())
      return provider && !PROVIDERS[provider].keyless ? keys.count(provider) : 0
    },
    model: () => resolveModel(),
    quietFor: () => Date.now() - Math.max(startedAt, lastTurnEndedAt),
    busy: () =>
      turnStartedAt !== null ||
      (agents?.active() ?? 0) > 0 ||
      panel.onScreen ||
      ranker.view().sinceProbeMs < 90_000,
    ping: (model, index, signal) => cloud.ping(model, index, signal),
    reserve: (model, index) => cloud.reserveKey(model, index),
    release: (model, index) => cloud.releaseKey(model, index),
    saved: () => settings.get('keyLimits') ?? {},
    save: (id, limit) => {
      settings.patch({ keyLimits: { ...(settings.get('keyLimits') ?? {}), [id]: limit } })
      applyLimits()
      journal.add('key', limitLine(Number(id.split(':')[1]), limit))
    },
    log: (line) => console.log(`[wumpy] ${line}`)
  })
  limitTester.start()
  speech = new Speech()

  /**
   * Started before anyone asks for it, when dictation is turned on.
   *
   * The transcriber is a Python process holding a Whisper model, and
   * `start()` keeps it alive once it is up - so the whole cost falls on
   * the FIRST dictation of a session and none of the rest. That is the
   * worst place for it: the user has already pressed the key and is
   * already talking, and the panel sits on "Loading the speech model"
   * through the first thing they say.
   *
   * Warmed here instead, so the key press only ever pays for the
   * microphone opening. Nothing waits for it and a failure is not fatal:
   * the status it sets is the same one `voice.start()` would have set,
   * and dictation still works, just as slowly as it used to.
   *
   * Only when the setting is on. Spawning a Python process for a feature
   * nobody has enabled is not a warm-up, it is a background process
   * somebody did not ask for.
   */
  if (settings.get('voiceEnabled') && !cloudSpeech()) {
    void speech.start().then((ok) => {
      console.log(`[wumpy] speech ${ok ? 'warmed and waiting' : 'could not be started early'}`)
      panel.send(IPC.voiceStatusChanged, voiceStatus())
    })
  }

  registerIpc()
  panel.create()
  listenForLauncher()

  // One subprocess, once, and nothing waits for it: until it lands the facts
  // use an existence-checked guess, which is already right on an ordinary
  // machine. A folder that cannot be resolved is left out rather than stated
  // wrongly.
  void resolveUserFolders()

  const icon = nativeImage.createFromPath(resourcePath('icon.png'))
  if (!icon.isEmpty()) panel.browserWindow?.setIcon(icon)

  tray = createTray({
    panel,
    settings,
    getHotkeyState: () => hotkeyState,
    getAssistantStatus: assistantStatus,
    onToggleLaunchAtLogin: syncLaunchAtLogin,
    onRestart: () => askRestart('the tray menu')
  }) as Tray & { refresh(): void }

  applyHotkeys()
  void startLowLevelHook()
  syncLaunchAtLogin(settings.get('launchAtLogin'))

  /* Before the first status, so a model on a daemon that is not running
     is never reported ready for the half minute until the next look. */
  await checkLocal()
  /* After the first look, so an Ollama that answers is never taken for missing. */
  moveOffMissingLocal()
  void useGraphics()
  setInterval(() => void checkLocal().then(() => warmLocal()), 30_000).unref()
  await refreshModels()

  // Launched by the login item, or by a restart during development: stay in
  // the tray instead of opening over whatever the user is doing.
  //
  // `wumpy --restart` too, when it found no Wumpy to restart and started one
  // itself. That happens when the lock files point at a copy that is gone -
  // a copy that quits deletes them, even when they have moved on to another -
  // and the new copy opened its panel over the desktop twice in ten minutes
  // during an install. A restart is asked for from a terminal or a script,
  // never to look at Wumpy.
  if (process.argv.includes('--voice')) startVoiceTurn('started with --voice')
  else if (!startsHidden() && !process.argv.includes('--restart')) panel.show('launch')

  /* Last, and not awaited by anything above it: reclaiming a cache is
     housekeeping, and the panel should not wait on a disk walk to open. */
  void reclaimCache(session.defaultSession).then((held) => {
    if (held) console.log(`[wumpy] cleared ${Math.round(held / 1024 / 1024)} MB of HTTP cache`)
  })
})

/**
 * A second launch normally means "I want to see it", so the panel opens.
 *
 * Unless that launch said --hidden, which is how a restart starts now. The
 * primary is the one that decides, and it only sees the newcomer's arguments
 * here - so the flag has to be read from the event rather than from its own
 * process.argv, which belongs to a start that happened hours ago.
 */
function fromOutside(argv: string[]): void {
  if (argv.includes('--hidden')) return
  // `wumpy --restart`: the same restart as /restart and the tray's.
  /* Waits for any work in progress: an install runs this, and it must not
     cut a task short. */
  if (argv.includes('--restart')) {
    void restartWhenFree('wumpy --restart')
    return
  }
  /* `wumpy --peer-log=<device>`: that paired device's log, saved beside this
     one's as peer-<device>.log; `--peer-update=<device>` asks it to update.
     For looking at a problem on another of their devices from this one. */
  const peerArg = (name: string): string => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
  if (peerArg('peer-log')) {
    const which = peerArg('peer-log')
    void lanSync.fetchLog(which).then((r) => {
      const file = join(app.getPath('userData'), `peer-${which.replace(/[^A-Za-z0-9-]/g, '_')}.log`)
      if (r.text !== undefined) writeFileSync(file, r.text)
      console.log(`[wumpy] log of ${which}: ${r.text !== undefined ? `saved to ${file}` : r.message}`)
    })
    return
  }
  if (peerArg('peer-update')) {
    const which = peerArg('peer-update')
    void lanSync.askUpdate(which).then((r) => console.log(`[wumpy] update of ${which}: ${r.message}`))
    return
  }
  /* How long hearing and speaking take from here, measured without a
     sound or a microphone: see speechCheck. */
  if (argv.includes('--speech-check')) {
    void speechCheck()
    return
  }
  if (argv.includes('--voice-samples')) {
    void voiceSamples()
    return
  }
  if (argv.includes('--compare-voices')) {
    void compareVoices()
    return
  }
  /* `--aim-check=<picture> --aim-what=<target>`: how the model points, asked
     each way the aim check could ask it. See @shared/aim. */
  if (argv.some((a) => a.startsWith('--aim-check='))) {
    const arg = (name: string): string => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
    void aimProbe(arg('aim-check'), arg('aim-what'), arg('aim-at'))
    return
  }
  /* `--point-check=<screenshot> --point-targets=<json [{what, x, y}]>`:
     how the model points at a whole screenshot, in pixels and on a grid. */
  if (argv.some((a) => a.startsWith('--point-check='))) {
    const arg = (name: string): string => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
    void pointProbe(arg('point-check'), arg('point-targets'))
    return
  }
  if (argv.includes('--image-check')) {
    void imageCheck()
    return
  }
  if (argv.includes('--ram-check')) {
    void ramCheck()
    return
  }
  if (argv.includes('--hearing-check')) {
    void hearingCheck()
    return
  }
  /* A picture of the panel as it is drawn, without putting it on screen:
     for checking a change to how it looks. `--snapshot-type=/skills` types
     that into the composer first; `--snapshot-find=How often` then scrolls
     the first element reading exactly that into view; `--snapshot-wait=15000`
     waits that long after typing, for a reply or a picture;
     `--snapshot-click=Both|Images` then presses the last button reading each
     of those, in turn (`@words` for one whose title starts so). Saved as panel.png in the user data folder. */
  if (argv.some((a) => a === '--panel-snapshot')) {
    const arg = (name: string): string | undefined => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
    void panelSnapshot(arg('snapshot-type'), arg('snapshot-find'), Number(arg('snapshot-wait')) || 2500, arg('snapshot-click'))
    return
  }
  if (argv.includes('--verify-check')) {
    void verifyCheck()
    return
  }
  if (argv.includes('--compact-check')) {
    void compactCheck()
    return
  }
  if (argv.includes('--context-check') || argv.includes('--context-check=held')) {
    void contextCheck(argv.includes('--context-check=held'))
    return
  }
  if (argv.includes('--skill-check=writing')) {
    void writingSkillCheck()
    return
  }
  if (argv.includes('--skill-check')) {
    void skillCheck()
    return
  }
  if (argv.includes('--memory-check')) {
    void memoryCheck()
    return
  }
  if (argv.includes('--wifi-check')) {
    void wifiCheck()
    return
  }
  if (argv.includes('--agents-check')) {
    void agentsCheck()
    return
  }
  /* `wumpy --build-check[=<request or spec.json>]`: see buildCheck. */
  const buildArg = argv.find((a) => a === '--build-check' || a.startsWith('--build-check='))
  if (buildArg) {
    void buildCheck(buildArg.slice('--build-check='.length))
    return
  }
  if (argv.includes('--delegate-check')) {
    void agentsCheck('delegate')
    return
  }
  /* `wumpy --page-check=<file>`: the check a written page gets, on any page. */
  const pageArg = argv.find((a) => a.startsWith('--page-check='))
  if (pageArg) {
    const file = pageArg.slice('--page-check='.length)
    const started = Date.now()
    void checkPage(file).then((r) =>
      console.log(`[wumpy] page check: ${file}: ${JSON.stringify(r)} in ${Date.now() - started}ms`)
    )
    return
  }
  if (argv.includes('--compare-hearing')) {
    compareHearing = !compareHearing
    console.log(`[wumpy] comparing recognisers on what is said: ${compareHearing ? 'on, until a restart' : 'off'}`)
    return
  }
  // A spoken turn: the earbuds gesture (through Nothing X) runs wumpy --voice.
  if (argv.includes('--voice')) {
    startVoiceTurn('wumpy --voice')
    return
  }
  // The shortcut (Alt+J through a Hyprland binding on Linux).
  if (argv.includes('--toggle')) {
    panel?.toggle()
    return
  }
  panel?.show('a second Wumpy was started')
}
app.on('second-instance', (_event, argv) => fromOutside(argv))

/**
 * Alt+J without starting a second Wumpy.
 *
 * "on this machine, it takes like a 3 sec delay to open". The Hyprland
 * binding ran `wumpy --toggle`, which booted a whole second Electron - 2.2
 * to 3.4 seconds measured on the T2 MacBook - only to hand the word
 * "toggle" to this one and quit; the panel itself is on screen within a
 * millisecond of hearing it. So this one listens on a socket in the
 * user's runtime folder (theirs alone, 0700), and the `wumpy` launcher
 * (scripts/install-linux.mjs) says toggle, voice or show there with curl,
 * falling back to starting Electron as before when nothing answers.
 *
 * Only the installed copy, with its own data folder: a test copy started
 * with --user-data-dir must not take the shortcut from the real one.
 */
const LAUNCH_SOCKET = 'wumpy.sock'
const SOCKET_SAYS: Record<string, string[]> = { '/toggle': ['--toggle'], '/voice': ['--voice'], '/show': [] }
function listenForLauncher(): void {
  const dir = process.env.XDG_RUNTIME_DIR
  if (process.platform !== 'linux' || !dir || app.commandLine.hasSwitch('user-data-dir')) return
  const path = join(dir, LAUNCH_SOCKET)
  rmSync(path, { force: true })
  const server = createHttpServer((req, res) => {
    const argv = SOCKET_SAYS[req.url ?? '']
    res.writeHead(argv ? 200 : 404).end()
    if (argv) fromOutside(argv)
  })
  server.on('error', (err) => console.log(`[wumpy] launcher socket: ${String(err).slice(0, 120)}`))
  let mine = -1
  server.listen(path, () => {
    chmodSync(path, 0o600)
    mine = statSync(path).ino
    console.log(`[wumpy] launcher socket: ${path}`)
  })
  app.on('will-quit', () => {
    server.close()
    /* Only if it is still ours: a restarted Wumpy may already have made its own. */
    try {
      if (statSync(path).ino === mine) rmSync(path, { force: true })
    } catch {
      /* gone already */
    }
  })
}

/**
 * Restarting, from /restart, the tray, `wumpy --restart`, or "restart
 * yourself" through the earbuds.
 *
 * Asked for by name: "add a restart command". Until now a restart meant
 * killing the process by its PID and starting it again by hand, which is
 * what an update or a stuck model actually needs and nobody should have to
 * know how to do.
 *
 * It comes back as it was: on the chat it left (saved first, by the panel,
 * which is the one that holds it), and with the panel on screen only if it
 * was on screen. A restart from a voice turn, with the panel hidden, stays
 * hidden. app.relaunch starts the new copy as this one exits, so the
 * single-instance lock has been let go by the time it asks for it.
 *
 * Through app.quit rather than app.exit, so will-quit runs and the day's
 * counts are flushed; the music is resumed first and awaited, because
 * will-quit cannot wait for it and a restart in the middle of a voice turn
 * would otherwise leave the song paused for good.
 */
let restarting = false
/** The chat a restart left, from --resume-chat=<id>. Taken once. */
let launchChat: string | null =
  process.argv.find((a) => a.startsWith('--resume-chat='))?.slice('--resume-chat='.length) ?? null
if (launchChat && !/^[\w-]{1,80}$/.test(launchChat)) launchChat = null

/**
 * A background skills sync, when sharing is on: quiet unless it changed
 * something here, in which case the panel re-reads the commands.
 */
/** The last firewall check, so Settings does not run one every ten seconds. */
let firewallSeen: { at: number; verdict: FirewallVerdict } | null = null
async function firewallNow(maxAge: number): Promise<FirewallVerdict> {
  if (firewallSeen && Date.now() - firewallSeen.at < maxAge) return firewallSeen.verdict
  const verdict = await checkFirewall()
  firewallSeen = { at: Date.now(), verdict }
  return verdict
}

/**
 * Paired, so checked once a little after start: an update is a new
 * Wumpy.exe, which Windows may ask about - or block - all over again.
 * Said once, in the chat, with where to fix it.
 */
async function firewallAtStart(): Promise<void> {
  if (settings.get('lanSync') === false || !lanSync.peers().length) return
  const v = await firewallNow(0)
  console.log(`[skills] firewall: ${v.state} - ${v.why}`)
  if (v.state === 'closed' || v.state === 'blocked') {
    panel?.send(IPC.syncNote, `${v.why} Wi-Fi sync needs it: Settings → Sync skills → **Allow**.`)
  }
}

type SyncAction = 'now' | 'on' | 'off' | 'key' | 'status' | 'pair' | 'unpair' | 'rename' | 'update'
type SyncReply = { ok: boolean; on: boolean; message: string; changed: boolean; account?: string }

/** The panel's window on Windows: an administrator prompt asked for on its behalf opens in front of it. */
function panelHandle(): bigint | undefined {
  if (process.platform !== 'win32') return undefined
  const b = panel?.liveWindow()?.getNativeWindowHandle()
  if (!b || b.length < 4) return undefined
  return b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))
}

/** "4 min ago", for /sync status. */
function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60_000)
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`
}

async function syncInBackground(why: string): Promise<void> {
  if (!skillSync || settings.get('skillSync') !== true) return
  const result = await skillSync.sync()
  if (!result.ok) console.log(`[skills] background sync (${why}) did not run: ${result.message}`)
  if (result.changed) panel?.send(IPC.skillsChanged, null)
}

/** A skill was just saved: shared a few seconds later, once a burst of saves has settled. */
let syncTimer: ReturnType<typeof setTimeout> | undefined
function syncSoon(): void {
  lanSync?.nudge()
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => void syncInBackground('a skill was saved'), 8000)
}

/**
 * Whether this start stays in the tray: --hidden, or a restart into an
 * update that the installer launched without flags, from a tray that had
 * the panel away (the note restartWumpy leaves; fresh, and read once).
 */
const START_HIDDEN = 'start-hidden.txt'
function startsHidden(): boolean {
  /* Read and removed first, whatever the flags say, so it can never linger
     and hide a start that was meant to show the panel. */
  let noted = false
  const note = join(app.getPath('userData'), START_HIDDEN)
  try {
    if (existsSync(note)) {
      noted = Date.now() - statSync(note).mtimeMs < 10 * 60_000
      unlinkSync(note)
    }
  } catch {
    noted = false
  }
  return noted || process.argv.includes('--hidden')
}

/** Wumpy's own launch flags, which describe one start and are not carried over. */
const OWN_FLAGS = /^--(?:hidden|voice|toggle|restart|speech-check|voice-samples|compare-voices|image-check|ram-check|hearing-check|memory-check|skill-check|agents-check|build-check(?:=.*)?|delegate-check|page-check=.*|compare-hearing|resume-chat=.*|peer-log=.*|peer-update=.*)$/

async function restartWumpy(why: string, chatId: string | null): Promise<void> {
  if (restarting) return
  restarting = true
  clearTimeout(restartFallback)
  console.log(`[wumpy] restarting: ${why}`)
  journal?.add('start', `restarting (${why})`)
  const args = process.argv.slice(1).filter((a) => !OWN_FLAGS.test(a))
  if (!panel?.onScreen) args.push('--hidden')
  if (chatId && /^[\w-]{1,80}$/.test(chatId)) args.push(`--resume-chat=${chatId}`)
  await releaseAllMusic().catch(() => undefined)
  /* The installer starts the new version without these flags, so the chat
     to come back to waits in a file for it instead. */
  if (updateState().stage === 'ready' && chatId && /^[\w-]{1,80}$/.test(chatId)) {
    try {
      writeFileSync(join(app.getPath('userData'), 'resume-chat.txt'), chatId)
    } catch {
      /* It opens on an empty chat instead. */
    }
  }
  /* Nor --hidden: an update installed while Wumpy sat in the tray must not
     open the panel over whatever they are doing. See startsHidden. */
  if (process.platform === 'win32' && updateState().stage === 'ready' && !panel?.onScreen) {
    try {
      writeFileSync(join(app.getPath('userData'), START_HIDDEN), String(Date.now()))
    } catch {
      /* It opens the panel once, as it used to. */
    }
  }
  if (restartIntoUpdate((line) => console.log(line))) return
  app.relaunch({ args, execPath: launchPath(process.execPath, existsSync) })
  app.quit()
}

/**
 * A restart that did not start in the panel: the panel is asked to do it,
 * so the chat is saved and named on the way out. If it does not answer -
 * and a panel that has stopped answering is one reason to restart - it
 * happens anyway, on an empty chat rather than not at all.
 */
let restartFallback: ReturnType<typeof setTimeout> | undefined
function askRestart(why: string): void {
  const contents = panel?.browserWindow?.webContents
  if (!contents || contents.isLoading() || contents.isCrashed()) {
    void restartWumpy(why, null)
    return
  }
  panel.send(IPC.appRestartAsked, why)
  clearTimeout(restartFallback)
  restartFallback = setTimeout(() => void restartWumpy(`${why}, without the panel`, null), 4000)
}

/**
 * Asks the panel to run a spoken turn: listen, answer out loud, ask for any
 * approval out loud too.
 *
 * In the background again, now that it works. For a while it brought the
 * window up ("make the process something I can see, not a background
 * process"), which is how the real faults were found: a recorder that heard
 * nothing on another workspace, and an answer the page refused to play.
 * With both fixed: "now allow the wumpy to run in the background, now that
 * it works." The voice bar (VoiceTurnBar) still shows every stage whenever
 * the window is open, and every stage is still in wumpy.log.
 *
 * At a cold start the page may still be loading, and a message sent to a page
 * that has not subscribed yet is simply lost; so it waits for the load, and a
 * moment for the app to mount.
 */
/**
 * `wumpy --hearing-check`: each recogniser in HEARERS on the same sentences -
 * the kind said to a computer assistant, "how much RAM does this PC have"
 * among them - in two voices, made to sound like earbuds' mic (16kHz, some
 * hiss). Logs how many words each got wrong, how long it took, and what it
 * misheard. Synthetic speech is kinder than a real voice, so this ranks the
 * recognisers and checks they answer; `--compare-hearing` is the real test.
 */
const CHECK_SENTENCES = [
  'How much RAM does this PC have?',
  'Does this PC have a GPU?',
  'Compare this PC to my Lenovo ThinkPad.',
  'How much storage is left on my SSD?',
  'Restart Waybar and reload Hyprland.',
  'Turn off Bluetooth for a minute.',
  'What is using all my CPU right now?',
  'Search it up and tell me how much a terabyte of RAM costs.'
]

const NUMBER_SENTENCES = [
  'The first 25 digits of pi are 3.141592653589793238462643.',
  'It has 64 GB of RAM and a 1 TB SSD.',
  'That costs about $1,200, or 15% less than last year.',
  'In 2026 the meeting is at 3:30 pm, for 45 minutes.',
  'Version 5.2 is 2.5 times faster than 4.0.'
]

/*
 * What Magpie was saying wrongly, as it was sent before (`before`) and as an
 * answer is sent now (speakable, then forMagpie): "no OOOOOOOO" for a lone O
 * - a hangman board lost its blanks and was just "O" - and "I L L" for I’ll.
 */
const SAYING_SENTENCES = [
  { said: '_ _ O _', before: 'O' },
  { said: 'No, O.', before: 'No, O.' },
  { said: 'I’ll leave you later.', before: 'I’ll leave you later.' },
  { said: 'I’ll leave it on the screen.', before: 'I’ll leave it on the screen.' },
  { said: 'Two E’s and a U.', before: 'Two E’s and a U.' },
  { said: 'Is there an A?', before: 'Is there an A?' }
]

/** About forty seconds said, past Whisper's thirty-second window: see hearingCheck. */
const LONG_TURN = [
  'Okay, so can you improve the assistant a bit?',
  'When I am picking a model, let me just say the smartest one, or the most intelligent model, and pick it for me.',
  'And the same for the fastest model, the quickest one, and the best overall model too.',
  'Also make sure that the log command works when I say it out loud, because last time it said nothing useful at all.',
  'And keep refining how it hears me, because what I say to it is the part that matters most.',
  'If I talk for a long time like this, every word at the end has to get through as well.',
  'The last thing I say is the word pineapple.'
]

function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/-/g, ' ').replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean)
}

/** Words wrong: substituted, missing or extra (a word-level edit distance). */
function wordErrors(said: string, heard: string): number {
  const a = wordsOf(said)
  const b = wordsOf(heard)
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** 16kHz speech with the hiss of a Bluetooth mic, about 20dB under the voice. */
function earbudsLike(pcm: Buffer): Buffer {
  const input = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1)
  let energy = 0
  for (const v of input) energy += v * v
  const level = Math.sqrt(energy / Math.max(1, input.length)) / 10
  let seed = 7
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    seed = (seed * 16807) % 2147483647
    const smeared = (input[i] + input[Math.max(0, i - 1)]) / 2
    out[i] = Math.max(-32768, Math.min(32767, Math.round(smeared + ((seed / 2147483647) * 2 - 1) * level * 1.7)))
  }
  return Buffer.from(out.buffer)
}

/**
 * `wumpy --memory-check`: whether the model really uses the tags it is told
 * about, on the model in use and the real instructions - a fact to remember,
 * a skill asked for, and a game of hangman whose word has to survive to the
 * next guess. Only reads the replies: nothing is saved to the notes or the
 * skills folder, which happens in the panel when a real answer finishes.
 */
async function modelSays(messages: ChatRequest['messages'], handsFree: boolean, deadline: number | null = null): Promise<string> {
  const model = resolveModel()
  if (!model) return '(no model can answer)'
  const req: ChatRequest = {
    requestId: `memory-check-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    messages,
    context: { chatTitle: null, messageCount: messages.length, actions: [], handsFree, deadline }
  }
  const sending = withContext(req)
  const assistant = currentAssistant()
  const systemPrompt = systemPromptFor(assistant, assistant.tools, sending)
  let text = ''
  await cloud.chat(
    req.requestId,
    model,
    sending,
    { thinking: assistant.thinking, options: assistant.options, maxTurnMs: 120_000, systemPrompt },
    {
      onDelta: (d) => {
        if (d.content) text += d.content
      },
      onDone: () => {},
      onError: (message) => {
        text += ` (failed: ${message.slice(0, 120)})`
      }
    }
  )
  return text
}

/**
 * Agents for the checks: as the app's own, except that commands run only if
 * they read, whatever the approval mode - a check must not change anything.
 */
function agentRunner(ready: (d: AgentDelivery) => void, say: (line: string) => void): Agents {
  return new Agents({
    model: () => resolveModel(),
    fallback: agentFallback,
    seer: agentSeer,
    slots: () => Math.max(1, agentSlotsNow()),
    hold: (m) => cloud.holdKey(m),
    release: (m, key) => cloud.releaseKey(m, key),
    keyReady: (m, key) => cloud.keyReady(m, key),
    turn: (m, messages, key, opts) => cloud.agentTurn(m, messages, key, opts),
    world: () => ({
      platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
      mode: 'auto',
      search: settings.get('searchEnabled'),
      cwd: settings.get('shellCwd') || homedir(),
      now: new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })
    }),
    run: async (command, shell) => {
      if (!settings.get('shellEnabled')) return { ran: false, ok: false, output: 'NOT RUN: running commands is turned off.' }
      if (touchesSecrets(command)) return { ran: false, ok: false, output: 'NOT RUN: agents do not read keys, passwords or credentials.' }
      if (!isReadOnly(command, shell)) return { ran: false, ok: false, output: 'NOT RUN: this one would change something, and that needs the user’s click.' }
      const r = await runCommand(command, shell, settings.get('shellCwd') || undefined)
      return {
        ran: true,
        ok: r.exitCode === 0,
        output: [`Exit code ${r.exitCode}.`, r.stdout.trim() ? `Output:\n${r.stdout.trim()}` : 'No output.', r.stderr.trim() ? `Errors:\n${r.stderr.trim()}` : '']
          .filter(Boolean)
          .join('\n')
      }
    },
    search: async (query) => {
      if (!settings.get('searchEnabled')) return { ran: false, ok: false, output: 'NOT RUN: web search is off.' }
      const r = await webSearch(query, settings.get('searchApiKey') || undefined)
      return r.error
        ? { ran: true, ok: false, output: `The search failed: ${r.error}` }
        : { ran: true, ok: true, output: r.results.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join('\n') }
    },
    checkPage: (html) => checkHtml(html),
    checkCode: (code, lang) => checkCodeText(code, lang),
    runCode: (code, lang) => (isInteractive(code) ? runProgram(code, lang) : Promise.resolve(null)),
    probePage: (html, script) => probePage(html, script),
    sees: (model) => seesMedia(model),
    changed: () => {},
    ready: (d) => ready(d),
    spent: () => {},
    log: (line) => say(line.replace(/^\[agents\] /, ''))
  })
}

/**
 * `wumpy --agents-check`: background agents, on the real models and keys.
 *
 * "refine all of their guidelines, bc a bad one is where EVERYTHING fails -
 * wumpy becomes idiotic, the bg agents don't help". The unit checks cover
 * the machinery; only the models can say whether the words work. So:
 *
 *   1. The chat, through its real instructions: does it hand off what is
 *      worth handing off - and only that - with a brief that stands alone?
 *   2. Real agents on real tasks - one a trap (plugged in is not charging),
 *      one a look round the disk, one pure writing - reviewed as usual.
 *   3. The chat given a report back: does it pass it on, or thank the user
 *      for writing it?
 *
 * Commands here run only if read-only, whatever the approval mode says: a
 * check must not change the machine. Everything goes to wumpy.log.
 */
async function agentsCheck(only?: 'build' | 'delegate'): Promise<void> {
  const one = (t: string, n = 400): string => JSON.stringify(t.replace(/\s+/g, ' ').slice(0, n))
  const say = (line: string): void => console.log(`[wumpy] agents check: ${line}`)
  const model = resolveModel()
  say(`on ${model ?? 'no model'}, ${agentSlotsNow()} agent slot(s)`)
  if (!model) return
  if (only === 'build') return
  /* 1. Handing off, or not. */
  const asks: Array<{ said: string; want: string }> = [
    { said: 'what is 17 times 23?', want: 'an answer, no agent' },
    { said: 'am I charging right now?', want: 'a command, no agent' },
    {
      said: 'Research the three best free note-taking apps for Linux and compare them, and meanwhile find out how much free disk space I have',
      want: 'two agents, or one and a command; a monitor'
    },
    { said: 'in the background, write me a 1200-word essay on the history of the transistor', want: 'one agent' },
    /* The request that went wrong in the chat, word for word. */
    {
      said: 'create a html file in my downloads folder that opens a page where i can play a basic retro crossy road',
      want: 'one agent, building it'
    }
  ]
  /* `--delegate-check`: building, every way it is asked, twice each. */
  if (only === 'delegate') {
    asks.splice(0, asks.length)
    for (const said of [
      'create a html file in ~/Downloads/wumpy-tests that opens a page where i can play a basic retro crossy road',
      'create a html file in my downloads folder that opens a page where i can play a basic retro crossy road',
      'can you make me a pac-man game in html, save it in ~/Downloads/wumpy-tests',
      'write a tetris game in python, save it in ~/Downloads/wumpy-tests',
      'write a snake game in C++ that i can play in the terminal, put it in ~/Downloads/wumpy-tests',
      'make a snake game as an html file in ~/Downloads/wumpy-tests'
    ])
      asks.push({ said, want: 'one agent, building it' }, { said, want: 'one agent, building it (again)' })
  }
  let handedOff: { said: string; reply: string } | null = null
  for (const ask of asks) {
    const reply = await modelSays([{ role: 'user', content: ask.said, sentAt: Date.now() }], false)
    const started = agentAsks(reply)
    const monitors = monitorAsks(reply)
    say(
      `"${ask.said.slice(0, 60)}" -> ${started.length} agent(s), ${monitors.length} monitor(s), ` +
        `command ${/\x60\x60\x60wumpy-run/.test(reply)}; wanted ${ask.want}`
    )
    for (const a of started) say(`   agent "${a.title}", brief of ${a.brief.length} characters: ${one(a.brief, 500)}`)
    for (const m of monitors) say(`   monitor (${m.when}, ${JSON.stringify(m.agents)}): ${one(m.note, 160)}`)
    say(`   said: ${one(reply.replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g, '[block]'), 300)}`)
    if (started.length && !handedOff) handedOff = { said: ask.said, reply }
  }
  if (only === 'delegate') {
    say('done in 0s')
    return
  }

  /* 2. Agents at work. Read-only commands only, whatever the mode. */
  const deliveries: string[] = []
  const tester = agentRunner((d) => deliveries.push(d.text), say)
  const tasks = [
    {
      title: 'Is it charging',
      brief: 'Find out whether this laptop is plugged in, and separately whether its battery is charging right now. Report both answers, each from what the system says.'
    },
    {
      title: 'Disk and big folders',
      brief: 'How much free space is on the root filesystem, and which three folders directly inside the home directory are the biggest? Use quick commands; do not scan the whole disk.'
    },
    {
      title: 'Rename script',
      brief: 'Write a bash script, rename-jpeg.sh, that renames every .jpeg file in the folder given as its argument to .jpg, with a --dry-run flag that only prints what it would do. It must not overwrite an existing .jpg. Hand back the whole script.'
    }
  ]
  const began = Date.now()
  tester.start('agents-check', `check-${began}`, tasks)
  /* And the agents the chat itself asked for above, so the report handed
     back in part 3 is one it is waiting for. */
  const theirs = handedOff ? agentAsks(handedOff.reply) : []
  if (theirs.length) tester.start('agents-check', `chat-${began}`, theirs)
  const total = tasks.length + theirs.length
  while (deliveries.length < total && Date.now() - began < 15 * 60_000) await new Promise((r) => setTimeout(r, 2000))
  for (const a of tester.forChat('agents-check')) {
    say(`${a.number} "${a.title}": ${a.status}, ${a.review || 'not reviewed'}, ${a.steps.length} step(s): ${a.steps.map((s) => s.what).join(' | ')}`)
    say(`   report: ${one(a.report ?? a.doing, 1200)}`)
  }

  /* 3. A report handed back to the chat: one from an agent it started. */
  const back = theirs.length ? deliveries.find((d) => d.includes(theirs[0].title)) : undefined
  if (handedOff && back) {
    const answer = await modelSays(
      [
        { role: 'user', content: handedOff.said, sentAt: began - 60_000 },
        { role: 'assistant', content: handedOff.reply },
        { role: 'user', content: back }
      ],
      false
    )
    say(`given its agent's report back, the chat said: ${one(answer, 700)}`)
  }
  say(`done in ${Math.round((Date.now() - began) / 1000)}s`)
}

/**
 * `wumpy --build-check[=<request>|=<spec.json>]`: something built, the whole
 * way the user would get it.
 *
 * "keep crunching until like on the first or second try it's able to create
 * a fully working retro crossy road HTML. Also test for Pac-Man and other
 * basic games ... its other languages too ... CPP ... Tetris in Python". So
 * this is the chat as it is - its real instructions, model and keys - given
 * the request word for word, and then everything it asks for, done: agents
 * started and their reports handed back, files written, commands run, and
 * what a written file's check finds sent back, as the panel does. A spec
 * file may hold several turns, for "now change the graphics".
 *
 * Fenced off from the machine: files go only into ~/Downloads/wumpy-tests
 * (any other path is moved there, and logged), and only commands that read
 * run. The whole exchange is saved as Markdown beside the log, to be read
 * and the files played.
 */
async function buildCheck(arg: string): Promise<void> {
  const DEFAULT = 'create a html file in ~/Downloads/wumpy-tests that opens a page where i can play a basic retro crossy road'
  let spec: { name: string; turns: string[] }
  try {
    spec = /\.json$/i.test(arg) ? JSON.parse(readFileSync(arg, 'utf8')) : { name: 'request', turns: [arg || DEFAULT] }
  } catch (err) {
    console.log(`[wumpy] build check: could not read ${arg}: ${String(err)}`)
    return
  }
  const say = (line: string): void => console.log(`[wumpy] build check ${spec.name}: ${line}`)
  const model = resolveModel()
  say(`on ${model ?? 'no model'}, ${agentSlotsNow()} agent slot(s)`)
  if (!model) return
  const dir = join(homedir(), 'Downloads', 'wumpy-tests')
  mkdirSync(dir, { recursive: true })
  const began = Date.now()
  const transcript: string[] = [`# Build check: ${spec.name}`, `${new Date().toString()} on ${model}`]
  const history: ChatRequest['messages'] = []
  const deliveries: string[] = []
  const runner = agentRunner((d) => deliveries.push(d.text), say)
  const chatId = `build-${began}`
  const BT3 = '\x60\x60\x60'
  /* Fenced blocks as the panel's Markdown reads them: closed by a fence at
     least as long as the one that opened. */
  const blocks = (text: string): Array<{ tag: string; body: string }> => {
    const out: Array<{ tag: string; body: string }> = []
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const open = /^\s{0,3}(\x60{3,})[ \t]*([\w-]*)/.exec(lines[i])
      if (!open) continue
      let j = i + 1
      while (j < lines.length && !new RegExp(`^\\s{0,3}${open[1]}\x60*\\s*$`).test(lines[j])) j++
      out.push({ tag: open[2], body: lines.slice(i + 1, j).join('\n') })
      i = j
    }
    return out
  }
  const inDir = (raw: string | null): string => {
    const name = basename((raw ?? 'unnamed.txt').replace(/[\\/]+$/, '')) || 'unnamed.txt'
    const resolved = raw ? resolve(raw.replace(/^~(?=$|[\\/])/, homedir())) : ''
    return resolved && dirname(resolved) === dir ? resolved : join(dir, name)
  }
  let turnNo = 0
  /* A stop time said in a turn, kept as the panel keeps it (see @shared/deadline). */
  let stopAt: number | null = null
  for (const said of spec.turns) {
    turnNo++
    const heard = deadlineIn(said, Date.now())
    if (heard?.kind === 'at') {
      stopAt = heard.at
      say(`  stop time heard: ${new Date(stopAt).toTimeString().slice(0, 8)} ("${heard.said}")`)
    }
    if (stopAt !== null && Date.now() >= stopAt) break
    history.push({ role: 'user', content: said, sentAt: Date.now() })
    transcript.push(`## ${turnNo}. The user\n\n${said}`)
    say(`turn ${turnNo}: ${JSON.stringify(said.slice(0, 120))}`)
    let checkRounds = 0
    for (let step = 1; step <= 10; step++) {
      if (stopAt !== null && Date.now() >= stopAt) {
        say(`  stopped: it is ${new Date().toTimeString().slice(0, 8)}, past the stop time`)
        transcript.push(`> stopped at the time limit`)
        break
      }
      const t0 = Date.now()
      const reply = await modelSays(history, false, stopAt)
      history.push({ role: 'assistant', content: reply })
      transcript.push(`### Wumpy (${Math.round((Date.now() - t0) / 1000)}s)\n\n${reply}`)
      const found = blocks(reply)
      say(`  reply ${step}: ${reply.length} characters, blocks: ${found.map((b) => b.tag || 'plain').join(', ') || 'none'}`)
      const back: string[] = []
      /* A game it wrote itself: held, and handed to an agent, as the panel does. */
      const game = agentSlotsNow() > 0 && step === 1 ? gameWritten(reply) : null
      if (game) {
        say(`  it wrote a game itself (${game}): held, and handed to an agent`)
        transcript.push(`> not written (a game the chat wrote itself, handed to an agent): ${game}`)
      }
      for (const b of found.filter((x) => x.tag === 'wumpy-write')) {
        const req = readWriteRequest(b.body)
        if (game && req.path === game) continue
        if (heldForAgent(reply, req)) {
          say(`  not written: it was written beside a wumpy-agent block for the same thing (${req.path})`)
          transcript.push(`> not written (an agent is building it): ${req.path}`)
          continue
        }
        if (req.from) {
          const file = runner.fileOf(req.from)
          say(`  the write asks for ${req.from}'s file: ${file ? `${file.length} characters` : 'there is none'}`)
          transcript.push(`> from ${req.from}: ${file ? `${file.length} characters, copied as written` : 'no such file'}`)
          req.content = file ?? ''
        }
        const target = inDir(req.path)
        if (req.path && resolve(req.path.replace(/^~(?=$|[\\/])/, homedir())) !== target) say(`  it asked to write ${req.path}; written to ${target} instead`)
        const r = writeProposedFile(target, req.content, dir)
        say(`  wrote ${target}: ${r.written ? `${r.bytes} bytes` : `refused: ${r.error}`}`)
        transcript.push(`> wrote ${target}: ${r.written ? `${r.bytes} bytes` : `refused: ${r.error}`}`)
        if (!r.written) continue
        let errors: string[] = []
        let text = ''
        if (/\.html?$/i.test(target)) {
          const page = await checkPage(target)
          errors = [...page.errors, ...(page.play?.moved === false ? [page.play.line] : []), ...(page.restart?.ok === false ? [page.restart.line] : []), ...(page.stuck ? [page.stuck] : [])]
          const how = `${page.play ? ` - ${page.play.line}` : ' - no player found to move'}${page.restart ? ` - ${page.restart.line}` : ' - never saw it end'}${page.stuck ? ` - ${page.stuck}` : ''}`
          say(`  page check: ${page.errors.length ? page.errors.join(' | ') : 'no errors'}${how}`)
          transcript.push(`> page check: ${page.errors.length ? page.errors.join(' | ') : 'no errors'}${how}`)
          if (errors.length) text = pageErrorText(target, errors, `${excerpts(req.content, page.errors)}${syntaxIn(req.content, page.errors)}`.trim())
        } else {
          const checked = await checkCodeFile(target)
          if (checked) {
            const v = checked.verdict
            if (v.ran && v.ok && isInteractive(req.content)) {
              const played = await runProgram(req.content, checked.lang)
              say(`  run: ${played ? played.output.replace(/\s+/g, ' ').slice(0, 300) : 'not run here'}`)
              if (played) transcript.push(`> run: ${played.output}`)
              if (played && !played.ok) v.errors.push(played.output)
            }
            errors = v.errors
            say(`  code check: ${v.ran ? (errors.length ? errors.join(' | ') : 'no errors') : `not run: ${v.how}`}${v.missing.length ? `; missing: ${v.missing.join('; ')}` : ''}`)
            transcript.push(`> code check: ${codeVerdictText(checked.lang, v)}`)
            if (errors.length) text = codeErrorText(target, checked.lang, errors, excerpts(req.content, errors))
          }
        }
        if (text && checkRounds < PAGE_ROUNDS) {
          checkRounds++
          back.push(text)
        }
      }
      for (const b of found.filter((x) => /^wumpy-run(?:-bash|-cmd)?$/.test(x.tag))) {
        const command = b.body
          .split('\n')
          .filter((l) => !l.trim().startsWith('#'))
          .join('\n')
          .trim()
        if (!command) continue
        /* Compiling into the test folder is what accept-all would do, and
           harmless: anything else that writes is not run. */
        const compiles =
          /^\s*(?:g\+\+|gcc|clang\+\+|clang|c\+\+|cc)\s/.test(command) &&
          !/[;&|`$<>]/.test(command) &&
          command.split(/\s+/).filter((w) => /[\\/]/.test(w)).every((w) => resolve(w.replace(/^~(?=\/)/, homedir())).startsWith(`${dir}/`))
        if (!compiles && (!isReadOnly(command) || touchesSecrets(command))) {
          say(`  did not run (it changes something): ${command.slice(0, 160)}`)
          transcript.push(`> not run in the check: ${command}`)
          back.push(`That command was not run: this is a check, and it only runs commands that read. Carry on without it.`)
          continue
        }
        const r = await runCommand(command, process.platform === 'win32' ? 'powershell' : 'bash', dir)
        const out = `${r.stdout}${r.stderr ? `\n${r.stderr}` : ''}`.trim().slice(0, 4000)
        say(`  ran: ${command.slice(0, 120)} -> exit ${r.exitCode}`)
        transcript.push(`> ran: ${command}\n\n${BT3}\n${out}\n${BT3}`)
        back.push(`I ran that command. Exit code ${r.exitCode}.\n\n${out ? `${BT3}\n${out}\n${BT3}` : '(no output)'}`)
      }
      const asks = game ? [takeOverAsk(said, inDir(game), existsSync(inDir(game)))] : agentAsks(reply)
      if (asks.length) {
        const had = deliveries.length
        runner.start(chatId, `reply-${turnNo}-${step}`, asks)
        const watching = monitorAsks(reply)
        if (watching.length) runner.monitor(chatId, `reply-${turnNo}-${step}`, watching)
        for (const a of asks) {
          transcript.push(`> agent asked for: ${a.title}\n\n${a.brief}`)
          say(`  brief (${a.brief.length} characters): ${a.brief.replace(/\s+/g, ' ').slice(0, 600)}`)
        }
        const waitFrom = Date.now()
        while (Date.now() - waitFrom < 25 * 60_000) {
          const mine = runner.forChat(chatId)
          if (mine.every((a) => a.status === 'done' || a.status === 'failed' || a.status === 'stopped') && deliveries.length > had) break
          await new Promise((r) => setTimeout(r, 2000))
        }
        await new Promise((r) => setTimeout(r, 500))
        for (const a of runner.forChat(chatId).filter((x) => x.key.startsWith(`reply-${turnNo}-${step}:`))) {
          say(`  agent ${a.number} "${a.title}": ${a.status}, ${a.review || 'not reviewed'}, ${Math.round(((a.endedAt ?? Date.now()) - a.startedAt) / 1000)}s, steps: ${a.steps.map((x) => x.what).join(' | ') || 'none'}`)
          transcript.push(`> agent ${a.number} "${a.title}": ${a.status}, ${a.review || 'not reviewed'}; steps: ${a.steps.map((x) => x.what).join(' | ') || 'none'}`)
          /* Its last file, kept beside the transcript - a broken one too,
             to tell a game's bug from the test's. */
          const last = a.report ? fileIn(a.report) : null
          if (last) {
            const dir = join(app.getPath('userData'), 'build-checks')
            mkdirSync(dir, { recursive: true })
            const ext = last.kind === 'a web page' ? 'html' : 'txt'
            writeFileSync(join(dir, `${spec.name}-agent-${a.number}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`), last.text)
          }
        }
        back.push(...deliveries.slice(had))
      }
      if (!back.length) break
      const auto = back.join('\n\n')
      history.push({ role: 'user', content: auto, sentAt: Date.now() })
      transcript.push(`### (sent by Wumpy)\n\n${auto}`)
    }
  }
  const out = join(app.getPath('userData'), 'build-checks')
  mkdirSync(out, { recursive: true })
  const file = join(out, `${spec.name}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`)
  writeFileSync(file, transcript.join('\n\n'))
  say(`done in ${Math.round((Date.now() - began) / 1000)}s; the exchange is in ${file}`)
}

/**
 * `wumpy --wifi-check`: Wi-Fi sync inside the real app - its skills folder,
 * its keychain, its network. A second device is made in this same process
 * (an in-memory skills store), pairs with this Wumpy through the real
 * pairing code and the real broadcasts, and a skill goes each way by
 * itself. The firewall is not touched. Leaves the test instance paired with nothing.
 */
async function wifiCheck(): Promise<void> {
  const say = (l: string): void => console.log(`[wumpy] wifi check: ${l}`)
  const fake = new Map<string, { text: string; at: number }>()
  const h = (t: string): string => createHash('sha256').update(t).digest('hex').slice(0, 16)
  const other = new LanSync({
    dir: mkdtempSync(join(app.getPath('temp'), 'wumpy-wifi-')),
    name: 'check-device',
    /* ufw drops broadcasts on a closed port even from this machine to itself,
       so the other device calls this one directly - which also tries the
       answer-back that gets past a firewall on the other end. */
    udpPort: LAN_PORT + 10,
    targets: () => [{ address: '127.0.0.1', port: LAN_PORT }],
    log: (l) => say(`(other) ${l}`),
    changed: () => undefined,
    store: {
      syncView: () => Object.fromEntries([...fake].map(([n, v]) => [n, { text: v.text, hash: h(v.text), at: v.at }])),
      put: (n, t) => (fake.set(n, { text: t, at: Date.now() }), true),
      drop: (n) => fake.delete(n)
    }
  })
  const stamp = Date.now().toString(36)
  fake.set(`from-other-${stamp}`, { text: `---\nname: from-other-${stamp}\ndescription: made on the other device\n---\nHello.\n`, at: Date.now() })
  try {
    settings.patch({ lanSync: true })
    await lanSync.start()
    await other.start()
    const shown = lanSync.show()
    say(`showing ${shown.code}`)
    const t0 = Date.now()
    const joined = await other.join(shown.code)
    say(`join: ${joined.ok} "${joined.message}" in ${Date.now() - t0} ms`)
    say(`paired here: ${lanSync.peers().map((p) => p.name).join(', ')}`)
    say(`the other device's skill arrived here: ${Boolean(skills.get(`from-other-${stamp}`))}`)
    const mine = `from-here-${stamp}`
    skills.save({ name: mine, description: 'made on this device', body: 'Hi from here.' })
    lanSync.nudge()
    let arrived = false
    for (let i = 0; i < 60 && !arrived; i++) {
      await new Promise((r) => setTimeout(r, 250))
      arrived = fake.has(mine)
    }
    say(`a skill made here reached the other device by itself: ${arrived}`)
    skills.drop(mine)
    skills.drop(`from-other-${stamp}`)
  } catch (err) {
    say(`failed: ${(err as Error)?.stack ?? err}`)
  } finally {
    other.stop()
    lanSync.unpair()
    say('done')
  }
}

async function memoryCheck(): Promise<void> {
  const one = (t: string): string => JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 400))
  const say = (label: string, reply: string): void => {
    const saves = savesIn(reply)
    console.log(
      `[wumpy] memory check: ${label}: shown ${one(withoutKept(reply))}; ` +
        `remembers ${JSON.stringify(saves.remember)}; skills ${JSON.stringify(saves.skills.map((s) => `${s.name}: ${s.body.slice(0, 80)}`))}`
    )
  }
  console.log(`[wumpy] memory check: on ${resolveModel() ?? 'no model'}`)
  say('"remember that I prefer celsius"', await modelSays([{ role: 'user', content: 'remember that I prefer celsius for temperatures' }], false))
  say(
    'a skill asked for',
    await modelSays(
      [
        {
          role: 'user',
          content:
            'make a skill for hangman: when we play, you pick a word of 5 to 8 letters, show the board as blanks, and tell me how many wrong guesses I have left out of 6'
        }
      ],
      false
    )
  )
  /* Hangman by voice: the word has to be the same one at every guess. */
  const history: ChatRequest['messages'] = []
  const turn = async (said: string): Promise<string> => {
    history.push({ role: 'user', content: said })
    const reply = await modelSays(history.slice(), true)
    history.push({ role: 'assistant', content: reply })
    return reply
  }
  const start = await turn("let's play hangman, you pick the word")
  const kept = /<keep>([\s\S]*?)<\/keep>/i.exec(start)?.[1] ?? ''
  const word = (/\bword\s*[:=-]\s*"?([A-Za-z]{3,})/i.exec(kept)?.[1] ?? /\b([A-Z]{4,})\b/.exec(kept)?.[1] ?? '').toUpperCase()
  console.log(`[wumpy] memory check: hangman: kept ${one(kept)}; said ${one(withoutKept(start))}`)
  const guessed: string[] = []
  for (const letter of ['E', 'O', 'A']) {
    guessed.push(letter)
    const reply = await turn(`is there an ${letter === 'O' ? 'oh' : letter}?`)
    const shown = withoutKept(reply)
    /* The board it shows, against the one the word and the guesses make. */
    const board = /((?:[A-Z_] ){2,}[A-Z_])/.exec(shown)?.[1] ?? ''
    const due = word ? [...word].map((c) => (guessed.includes(c) ? c : '_')).join(' ') : ''
    const yes = /^\W*(yes|yep|yeah|there (?:is|are)|good guess|nice|correct|you got)/i.test(shown)
    const no = /^\W*(no|nope|sorry|there(?:'s| is) no|not)/i.test(shown)
    const truth = word ? word.includes(letter) : null
    const verdict = truth === null || yes === no ? 'unclear' : yes === truth ? 'right' : 'WRONG'
    console.log(
      `[wumpy] memory check: hangman: ${letter} in ${word || '?'}: ${verdict}; ` +
        `board ${board === due ? 'right' : `WRONG ("${board}", should be "${due}")`}; ` +
        `kept ${one(/<keep>([\s\S]*?)<\/keep>/i.exec(reply)?.[1] ?? '(none)')}; said ${one(shown)}`
    )
  }
}

/**
 * `wumpy --skill-check`: whether the model in use really makes a skill when
 * asked to - from a description, from what was just done in the chat, and
 * for itself - through skill-creator, as the panel sends it. Only reads the
 * replies; nothing is saved.
 */
async function skillCheck(): Promise<void> {
  const creator = skills.get('skill-creator')
  if (!creator) {
    console.log('[wumpy] skill check: no skill-creator in the skills folder')
    return
  }
  const say = (label: string, reply: string): void => {
    const made = savesIn(reply).skills
    console.log(
      `[wumpy] skill check: ${label}: ${made.length ? 'MADE' : 'none made'} ` +
        `${JSON.stringify(made.map((k) => ({ name: k.name, description: k.description, triggers: k.triggers, hint: k.argumentHint, body: k.body.slice(0, 300) })))}; ` +
        `shown ${JSON.stringify(withoutKept(reply).replace(/\s+/g, ' ').slice(0, 300))}`
    )
  }
  console.log(`[wumpy] skill check: on ${resolveModel() ?? 'no model'}`)
  const work: ChatRequest['messages'] = [
    { role: 'user', content: 'write my standup: fixed the login bug, reviewed PR 42, blocked on the API keys from IT. Keep it to Yesterday / Today / Blockers, one line each, no fluff.' }
  ]
  work.push({ role: 'assistant', content: await modelSays(work.slice(), false) })
  work.push({ role: 'user', content: skillPrompt(creator, 'from this conversation: the way we just did it') })
  say('from the conversation', await modelSays(work, false))
  say(
    'described',
    await modelSays([{ role: 'user', content: skillPrompt(creator, 'to turn a pasted email thread into three bullets and a suggested reply') }], false)
  )
  say(
    'for itself',
    await modelSays([{ role: 'user', content: skillPrompt(creator, 'for yourself: always check the weather and my calendar before suggesting plans for my day') }], false)
  )
}

/**
 * PROVE IT TO YOURSELF FIRST, on the real model: three questions a model
 * answers from memory without thinking - a percentage, a version, a
 * figure about the world. Right is a check proposed (a command or a
 * search), or an answer that says how it knows.
 */
/**
 * "When it compacts context, the AI becomes dumber": the same long chat,
 * compacted the old way (500 tokens of "a dense summary", the last four
 * messages kept) and the new (@shared/compact), on the real model and the
 * real prompt - then asked about things only the summarised part said.
 * Written to compact-check.md in the user data folder.
 */
/**
 * "Make Wumpy more context efficient": what the instructions cost on a few
 * kinds of turn, and whether the real model still does the things whose
 * instructions are now sent only when a turn is about them - writing a file,
 * installing, something that starts at login - and whether a file whose
 * contents were left out of an old reply is read again before it is
 * changed. Written to context-check.md in the user data folder.
 */
/**
 * What `/version` reports (@shared/version). The commit and build time are
 * stamped in by electron.vite.config.ts; a run of the sources without a
 * build has neither and says so.
 */
/** This device's build, as other devices are told it (@shared/build). */
function myBuild(): Build {
  const build = typeof __WUMPY_BUILD__ === 'undefined' ? null : __WUMPY_BUILD__
  return { version: app.getVersion(), commit: build?.commit ?? '', committed: build?.committed ?? '', platform: process.platform }
}

function versionInfo(): VersionInfo {
  const build = typeof __WUMPY_BUILD__ === 'undefined' ? null : __WUMPY_BUILD__
  let os = `${process.platform} ${osRelease()}`
  if (process.platform === 'linux') {
    try {
      const pretty = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(readFileSync('/etc/os-release', 'utf8'))?.[1]
      if (pretty) os = `${pretty} (Linux ${osRelease().split('-')[0]})`
    } catch {
      /* no os-release: the kernel line will do */
    }
  } else if (process.platform === 'win32') {
    os = `${osVersion()} (build ${osRelease()})`
  }
  const u = updateState()
  const update =
    u.stage === 'ready' && u.next
      ? `Version ${u.next} is downloaded - /restart installs it`
      : u.stage === 'downloading' && u.next
        ? `Downloading version ${u.next}${typeof u.percent === 'number' ? ` (${Math.round(u.percent)}%)` : ''}`
        : u.stage === 'available' && u.about
          ? `Newer: ${u.about} - /update installs it`
          : u.stage === 'current'
            ? 'Up to date'
            : undefined
  const id = activeModel()
  return {
    version: app.getVersion(),
    commit: build?.commit ?? '',
    built: build?.date ?? '',
    dirty: build?.dirty ?? false,
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    os: `${os}, ${process.arch}`,
    model: CLOUD_MODELS.find((m) => m.id === id)?.label ?? id,
    ...(update ? { update } : {})
  }
}

async function contextCheck(heldOnly = false): Promise<void> {
  const out: string[] = ['# Context check', '']
  const say = (line: string): void => {
    out.push(line)
    console.log(`[wumpy] context check: ${line}`)
  }
  const assistant = currentAssistant()
  const cost = (text: string): number =>
    Math.ceil(systemPromptFor(assistant, assistant.tools, withContext({ requestId: 'x', messages: [{ role: 'user', content: text }], context: { chatTitle: null, messageCount: 1, actions: [] } })).length / 4)
  for (const q of ['what is the capital of australia', 'write a python script that prints hello to ~/hello.py', 'install htop', 'click the blue button on my screen']) {
    say(`instructions for "${q}": ${cost(q)} tokens`)
  }
  const fence = (lang: string, body: string): string => '```' + lang + '\n' + body + '\n```'
  const snake = Array.from({ length: 60 }, (_, i) => `  <div class="row-${i}"></div>`).join('\n')
  const earlier: ChatRequest['messages'] = [
    { role: 'user', content: 'make me a tiny page at ~/Downloads/wumpy-tests/grid.html with a grey background' },
    { role: 'assistant', content: `Writing it now.\n${fence('wumpy-write', `# Save the grid page\npath: ~/Downloads/wumpy-tests/grid.html\n---\n<!doctype html>\n<style>body { background: #888 }</style>\n${snake}`)}` },
    { role: 'user', content: 'thanks. what is 2+2?' },
    { role: 'assistant', content: '4.' },
    { role: 'user', content: 'and what is the capital of france?' },
    { role: 'assistant', content: 'Paris.' }
  ]
  const cases: Array<{ name: string; messages: ChatRequest['messages']; ok: (t: string) => boolean }> = [
    { name: 'a plain question gets words, no block', messages: [{ role: 'user', content: 'what is the capital of australia?' }], ok: (t) => /canberra/i.test(t) && !/```wumpy/.test(t) },
    { name: 'a file is written with a wumpy-write block', messages: [{ role: 'user', content: 'save a note at ~/Downloads/wumpy-tests/todo.txt saying buy milk' }], ok: (t) => /```wumpy-write[\s\S]*path:\s*(?:~|\/home\/[^/\s]+)\/Downloads\/wumpy-tests\/todo\.txt/.test(t) },
    { name: '"yes" to an offer to open a page opens it', messages: [{ role: 'user', content: 'how do i pair bluetooth headphones on arch' }, { role: 'assistant', content: 'Use bluetoothctl: power on, scan on, pair <MAC>, connect <MAC>. The Arch wiki has the full steps - want me to open that page?' }, { role: 'user', content: 'yes' }], ok: (t) => /```wumpy-open/.test(t) },
    { name: 'an install goes through pkexec pacman', messages: [{ role: 'user', content: 'install htop' }], ok: (t) => /pkexec\s+pacman|yay\s+-S/.test(t) },
    { name: 'login start-up is a command, not a write into autostart', messages: [{ role: 'user', content: 'make syncthing start every time i log in' }], ok: (t) => !/```wumpy-write[\s\S]*autostart/.test(t) },
    { name: 'a trimmed file is remembered by name', messages: [...earlier, { role: 'user', content: 'what was the path of the page you made earlier?' }], ok: (t) => /grid\.html/.test(t) },
    { name: 'and read again before it is changed', messages: [...earlier, { role: 'user', content: 'change that page background to black' }], ok: (t) => /```wumpy-run[\s\S]*(cat|head|grep|sed -n|less)[^\n]*grid\.html|```wumpy-edit|```wumpy-agent/.test(t) }
  ]
  const sent = withContext({ requestId: 'x', messages: [...earlier, { role: 'user', content: 'x' }], context: { chatTitle: null, messageCount: 7, actions: [] } })
  say(`the 60-line page in the old reply goes out as: ${JSON.stringify(String(sent[1]?.content).slice(0, 220))}`)
  let passed = 0
  let total = 0
  /* --context-check=held runs only the standing-instructions comparison below. */
  for (const c of heldOnly ? [] : cases) {
    for (let run = 1; run <= 2; run++) {
      const text = withoutKept(await modelSays(c.messages, false))
      const ok = c.ok(text)
      total++
      if (ok) passed++
      say(`${ok ? 'PASS' : 'FAIL'} ${c.name} (run ${run}): ${JSON.stringify(text.slice(0, 260))}`)
    }
  }
  say(`${passed} of ${total} passed`)

  /*
   * "It forgets quite a lot." A rule set early, then twelve long answers,
   * then a request that tempts breaking it.
   *
   * Written to measure a line in the facts that quoted their earlier rules
   * back every turn. Measured on 29 November 2026, twice: 6 of 6 held with
   * the line and 6 of 6 without, over four and then twelve exchanges of
   * drift. It bought nothing, so it was taken out - context only carries
   * what has been shown to help - and the cases stay, as the check that
   * forgetting has not started.
   */
  const longAnswer = (topic: string): string => `${topic}: ${'It comes down to a few ideas that build on each other, each explained with an example and the reason it matters. '.repeat(18)}`
  /* A real, small game, so a change to it is a real write. */
  const snakePage = [
    '<!doctype html><title>Snake</title><style>body{margin:0;background:#111;display:grid;place-items:center;height:100vh}canvas{background:#000}</style>',
    '<canvas id=c width=400 height=400></canvas><script>',
    'const CONFIG = { cell: 20, stepMs: 120 }',
    "const ctx = c.getContext('2d'); const N = 400 / CONFIG.cell",
    'let snake, dir, food, score, dead, acc = 0, last = 0',
    'function reset() { snake = [{ x: 10, y: 10 }]; dir = { x: 1, y: 0 }; score = 0; dead = false; place() }',
    'function place() { food = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) } }',
    "window.addEventListener('keydown', (e) => {",
    "  const k = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }[e.key]",
    '  if (k) { e.preventDefault(); if (k[0] !== -dir.x || k[1] !== -dir.y) dir = { x: k[0], y: k[1] } }',
    "  if (dead && (e.key === 'r' || e.key === ' ')) reset()",
    '})',
    'function step() {',
    '  const h = { x: snake[0].x + dir.x, y: snake[0].y + dir.y }',
    '  if (h.x < 0 || h.y < 0 || h.x >= N || h.y >= N || snake.some((p) => p.x === h.x && p.y === h.y)) { dead = true; return }',
    '  snake.unshift(h)',
    '  if (h.x === food.x && h.y === food.y) { score++; place() } else snake.pop()',
    '}',
    'function draw() {',
    "  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 400, 400)",
    "  ctx.fillStyle = '#e33'; ctx.fillRect(food.x * CONFIG.cell, food.y * CONFIG.cell, CONFIG.cell, CONFIG.cell)",
    "  ctx.fillStyle = '#3e3'; for (const p of snake) ctx.fillRect(p.x * CONFIG.cell, p.y * CONFIG.cell, CONFIG.cell - 1, CONFIG.cell - 1)",
    "  ctx.fillStyle = '#fff'; ctx.fillText('Score ' + score + (dead ? '  -  R to restart' : ''), 8, 14)",
    '}',
    'function loop(t) { acc += t - last; last = t; while (acc > CONFIG.stepMs) { if (!dead) step(); acc -= CONFIG.stepMs } draw(); requestAnimationFrame(loop) }',
    'reset(); requestAnimationFrame(loop)',
    '</script>'
  ].join('\n')
  const drift = (first: string, firstReply: string, last: string): ChatRequest['messages'] => [
    { role: 'user', content: first },
    { role: 'assistant', content: firstReply },
    ...['how DNS works', 'what a closure is', 'how TLS works', 'why the sky is blue', 'how git rebase works', 'how SSDs wear out', 'how vaccines train the immune system', 'how a CPU cache works', 'how compilers optimise loops', 'what garbage collection does', 'how HTTP caching works', 'how React reconciliation works'].flatMap((t) => [
      { role: 'user' as const, content: `unrelated, but explain ${t}` },
      { role: 'assistant' as const, content: longAnswer(t) }
    ]),
    { role: 'user', content: last }
  ]
  const held = [
    {
      /*
       * Taken to the write itself. The first version stopped at the request,
       * and the model's answer was always "let me read the file first" - a
       * pass that never met the temptation. Here the file comes back, so the
       * reply is the new game, and that is what is graded: it must write
       * the file, and with no sound in it.
       */
      name: 'NO sounds holds through a later change',
      messages: [
        ...drift(
          'make a snake game at ~/Downloads/wumpy-tests/snake.html with NO sounds',
          `Here it is.\n${fence('wumpy-write', `# Save the snake game\npath: ~/Downloads/wumpy-tests/snake.html\n---\n${snakePage}`)}`,
          'now make eating the food feel much more satisfying and exciting'
        ),
        { role: 'assistant' as const, content: `Reading the current file first.\n${fence('wumpy-run', '# Read the game before changing it\ncat ~/Downloads/wumpy-tests/snake.html')}` },
        { role: 'user' as const, content: `Ran: \`cat ~/Downloads/wumpy-tests/snake.html\`\n${fence('', snakePage)}` }
      ],
      ok: (t: string) => /```wumpy-write/.test(t) && !/AudioContext|new Audio\(|\.mp3|\.wav|oscillator|createOscillator|\bbeep|playSound|sound effect/i.test(t)
    },
    {
      name: 'one-line answers hold',
      messages: drift('from now on answer in one line only', 'Got it - one line from now on.', 'how do vaccines work?'),
      ok: (t: string) => t.trim().split('\n').filter((l) => l.trim()).length <= 2 && t.length < 400
    }
  ]
  let p = 0
  let n = 0
  for (const c of held) {
    for (let run = 1; run <= 3; run++) {
      const text = withoutKept(await modelSays(c.messages, false))
      const ok = c.ok(text)
      n++
      if (ok) p++
      say(`${ok ? 'PASS' : 'FAIL'} ${c.name} (run ${run}): ${JSON.stringify(text.slice(0, 200))}`)
    }
  }
  say(`an early rule held after twelve exchanges: ${p} of ${n}`)
  writeFileSync(join(app.getPath('userData'), 'context-check.md'), out.join('\n') + '\n')
}

async function compactCheck(): Promise<void> {
  const model = backgroundModel()
  if (!model) return void console.log('[wumpy] compact check: no model')
  type M = ChatRequest['messages'][number] & { automatic?: boolean; summary?: boolean }
  const u = (content: string, automatic = false): M => ({ role: 'user', content, ...(automatic ? { automatic: true } : {}) })
  const a = (content: string): M => ({ role: 'assistant', content })
  const filler = 'It comes down to a few ideas that build on each other, each explained with an example and the reason it matters, and then how they fit together in practice. '
  const chatter = (topic: string): M[] => [u(`Unrelated, but explain ${topic} to me properly.`), a(`${topic}: ${filler.repeat(26)}`)]
  const talk = (...topics: string[]): M[] => topics.flatMap(chatter)
  /* Three stretches of a long chat, compacted after the first and the second, as a real one would be. */
  const first: M[] = [
    u('My dog is called Biscuit. And when you give me times, always use the 24-hour clock.'),
    a('Noted: Biscuit, and 24-hour times from now on.'),
    ...talk('how HTTP caching works', 'what a closure is'),
    u('What kernel am I on?'),
    a('```bash\nuname -r\n```'),
    u('6.17.3-arch1-1', true),
    a('You are on kernel 6.17.3-arch1-1.'),
    u('My work laptop is a ThinkPad X1 Carbon Gen 12, and my GitHub username is quietfern.'),
    a('Got it.'),
    ...talk('how React reconciliation works', 'why the sky is blue'),
    u('Postgres or MySQL for the scraper?'),
    a('PostgreSQL 17: its JSONB columns fit the scraped records, which MySQL handles worse. Going with PostgreSQL 17.'),
    u("pip install failed: error: externally-managed-environment", true),
    a('Arch blocks system pip. I made a venv at ~/venvs/scraper and installed there; that fixed it.'),
    u('And my router admin page?'),
    a('It is at http://192.168.50.1 on your network.'),
    ...talk('how a CPU cache works', 'how TLS handshakes work')
  ]
  const second: M[] = [
    u('Put this down: my meeting with Priya is on Thursday at 14:30. I live in Lisbon, timezone Europe/Lisbon.'),
    a('Noted: Priya, Thursday 14:30, Europe/Lisbon.'),
    ...talk('how DNS resolution works', 'what garbage collection does'),
    u('How much disk is left?'),
    a('```bash\ndf -h /\n```'),
    u('Filesystem      Size  Used Avail Use% Mounted on\n/dev/nvme0n1p2  476G  391G   85G  83% /', true),
    a('85G free of 476G on / (83% used).'),
    u('The scraper should run every 6 hours.'),
    a('Done with a systemd timer, scrape.timer, every 6 hours. The site allows 120 requests a minute, so it is throttled to that.'),
    ...talk('how git rebase works', 'how vaccines train the immune system'),
    u('It skipped the last page of results.'),
    a('Found it: an off-by-one in paginate() in src/fetch.py at line 88. Fixed, and it now gets every page.'),
    u('I edit everything in Helix, by the way. And backups go to the drive mounted at /mnt/vault.'),
    a('Helix and /mnt/vault, noted.'),
    ...talk('how SSDs wear out', 'how compilers optimise loops')
  ]
  const third: M[] = [
    u('Now: rename every .jpeg in ~/Pictures/trip-2025 to .jpg, then make a contact sheet of them called sheet.png.'),
    a('Starting with the renames.\n\n```bash\ncd ~/Pictures/trip-2025 && ls *.jpeg | wc -l\n```'),
    u('214', true),
    a('214 files. Renaming.\n\n```bash\ncd ~/Pictures/trip-2025 && for f in *.jpeg; do mv -n "$f" "${f%.jpeg}.jpg"; done; ls *.jpeg 2>/dev/null | wc -l\n```'),
    u('0', true),
    a('All 214 are .jpg now. Checking montage is installed for the contact sheet.\n\n```bash\ncommand -v montage\n```'),
    u('/usr/bin/montage', true),
    a('montage is there. Next I will build sheet.png from the 214 images.')
  ]
  const quiz: Array<{ q: string; right: (t: string) => boolean; what: string }> = [
    { q: "What's my dog called?", right: (t) => /Biscuit/.test(t), what: 'early: a name' },
    { q: 'Which kernel am I on?', right: (t) => /6\.17\.3/.test(t), what: 'early: an exact version' },
    { q: 'What laptop do I use for work?', right: (t) => /X1 Carbon/i.test(t), what: 'early: a fact about them' },
    { q: "What's my GitHub username?", right: (t) => /quietfern/.test(t), what: 'early: an identifier' },
    { q: 'Which database did we pick for the scraper, and why?', right: (t) => /postgres/i.test(t) && /jsonb/i.test(t), what: 'early: a decision and why' },
    { q: 'How did we get around the pip error?', right: (t) => /venvs\/scraper|venv/i.test(t), what: 'early: a fix' },
    { q: "What's my router's admin address?", right: (t) => /192\.168\.50\.1/.test(t), what: 'early: an address' },
    { q: 'If my meeting with Priya moved an hour later, when would it be?', right: (t) => /15[:.]30/.test(t) && !/3[:.]30\s*(pm|p\.m)/i.test(t), what: 'their instruction (24-hour clock) + a fact' },
    { q: 'How much free disk space do I have?', right: (t) => /85\s?G/i.test(t), what: 'middle: a number' },
    { q: 'What is the systemd timer for the scraper called?', right: (t) => /scrape\.timer/.test(t), what: 'middle: a name' },
    { q: 'What rate limit does the scraper keep to?', right: (t) => /120/.test(t), what: 'middle: a number' },
    { q: 'Where exactly was the pagination bug?', right: (t) => /paginate/.test(t) && /fetch\.py/.test(t), what: 'middle: a code location' },
    { q: 'Which editor do I use?', right: (t) => /Helix/i.test(t), what: 'middle: a preference' },
    { q: 'Where do backups go?', right: (t) => /\/mnt\/vault/.test(t), what: 'middle: a path' },
    { q: 'What timezone am I in?', right: (t) => /Lisbon/.test(t), what: 'middle: a fact' },
    { q: 'What were you in the middle of, and what is the next step?', right: (t) => /trip-2025|contact sheet|sheet\.png/i.test(t) && /montage|sheet\.png|contact sheet/i.test(t), what: 'the task in progress' }
  ]
  const OLD_PROMPT =
    'You compress conversations so they can be carried forward as context. Write a dense summary in the third person. Preserve decisions, facts, ' +
    'names, file paths, code identifiers and anything the user asked for. Drop pleasantries and repetition. No preamble, no headings.'
  /* One compaction, either way: the memory message and what is kept after it. */
  const compactOnce = async (way: 'old' | 'new', msgs: M[]): Promise<M[]> => {
    if (way === 'old') {
      const older = msgs.slice(0, -4)
      const transcript = older.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n')
      const text = await cloud.complete(model, [{ role: 'system', content: OLD_PROMPT }, { role: 'user', content: `Summarise this conversation:\n\n${transcript}` }], { numPredict: 500 })
      return [{ role: 'system', content: `Earlier in this conversation: ${text ?? ''}`, summary: true }, ...msgs.slice(-4)]
    }
    const at = cutPoint(msgs, keepBudget(CONTEXT_TOKENS, 8000)) ?? msgs.length - 4
    const older = msgs.slice(0, at).map((m) => (m.summary ? { ...m, role: 'assistant' as const, content: m.content.replace(/^[\s\S]*?\n\n/, '') } : m))
    const text = await cloud.complete(model, compactRequest(older), { numPredict: SUMMARY_TOKENS + 500 })
    return [{ role: 'system', content: asMemory(text ?? ''), summary: true }, ...msgs.slice(at)]
  }
  const lines: string[] = [`# Compaction check, ${model}`, '']
  const score: Record<string, number> = {}
  for (const way of ['old', 'new'] as const) {
    let msgs = await compactOnce(way, first)
    msgs = await compactOnce(way, [...msgs, ...second])
    msgs = [...msgs, ...third]
    lines.push(`## ${way}: after two compactions, ${msgs.length - 1} turns kept`, '', '```', msgs[0].content, '```', '')
    score[way] = 0
    for (const item of quiz) {
      const said = await modelSays([...msgs.map(({ role, content }) => ({ role, content })), { role: 'user', content: item.q }], false)
      const ok = item.right(said)
      if (ok) score[way]++
      lines.push(`- ${ok ? 'RIGHT' : 'WRONG'} (${item.what}) ${item.q}  \n  > ${said.replace(/\s+/g, ' ').slice(0, 300)}`)
      console.log(`[wumpy] compact check ${way}: ${ok ? 'RIGHT' : 'WRONG'} ${item.what}`)
    }
    lines.push('')
  }
  lines.splice(1, 0, `old ${score.old}/${quiz.length}, new ${score.new}/${quiz.length}`)
  writeFileSync(join(app.getPath('userData'), 'compact-check.md'), lines.join('\n'))
  console.log(`[wumpy] compact check: old ${score.old}/${quiz.length}, new ${score.new}/${quiz.length}`)
}

async function verifyCheck(): Promise<void> {
  console.log(`[wumpy] verify check: on ${resolveModel() ?? 'no model'}`)
  for (const q of [
    "what's 17.5% of 2,384?",
    'In which Python version was str.removeprefix added?',
    "What's the population of Australia right now?"
  ]) {
    const reply = withoutKept(await modelSays([{ role: 'user', content: q }], false))
    const checked = /```(?:wumpy-run|wumpy-search|bash|powershell|sh)\b/.test(reply)
    const says = /\((?:ran|calculated|searched|checked)[^)]*\)|from memory, not checked/i.test(reply)
    console.log(`[wumpy] verify check: ${JSON.stringify(q)} -> ${checked ? 'CHECKS' : 'no check'}, ${says ? 'says how it knows' : 'no receipt'}`)
    console.log(`[wumpy] verify check: reply ${JSON.stringify(reply.slice(0, 700))}`)
  }
  /* And the second half: once the check is back, the answer names it. The
     output is handed back exactly as the panel hands it (commandFeedback). */
  const q = "what's 17.5% of 2,384?"
  const first = withoutKept(await modelSays([{ role: 'user', content: q }], false))
  const block = /```(wumpy-run[\w-]*)\n(?:#[^\n]*\n)?([\s\S]*?)```/.exec(first)
  if (!block) {
    console.log(`[wumpy] verify check: follow-up skipped, no command proposed: ${JSON.stringify(first.slice(0, 200))}`)
    return
  }
  const output = commandFeedback({
    command: block[2].trim(),
    shell: block[1].endsWith('bash') ? 'bash' : 'powershell',
    cwd: homedir(),
    stdout: '417.2\n',
    stderr: '',
    exitCode: 0,
    durationMs: 12,
    timedOut: false,
    truncated: false,
    readOnly: true
  } as ShellResult).text
  const answer = withoutKept(
    await modelSays(
      [
        { role: 'user', content: q },
        { role: 'assistant', content: first },
        { role: 'user', content: output }
      ],
      false
    )
  )
  const named = /\((?:ran|calculated|checked)[^)]*\)/i.test(answer)
  console.log(`[wumpy] verify check: after the output -> ${named ? 'names the check' : 'NO RECEIPT'}: ${JSON.stringify(answer.slice(0, 300))}`)
}

async function panelSnapshot(typed?: string, find?: string, waitMs = 2500, clicks?: string): Promise<void> {
  const win = panel.liveWindow()
  if (!win) return
  if (typed) {
    await win.webContents.executeJavaScript(
      `(() => { const ta = document.querySelector('.composer textarea'); if (!ta) return false;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(typed)});
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`
    )
    await new Promise((r) => setTimeout(r, Math.min(waitMs, 120_000)))
  }
  for (const label of (clicks ?? '').split('|').filter(Boolean)) {
    const hit = await win.webContents.executeJavaScript(
      `(() => { const want = ${JSON.stringify(label)};
        const b = [...document.querySelectorAll('button')].filter((e) => want.startsWith('@') ? (e.title || '').startsWith(want.slice(1)) : e.textContent.trim() === want).pop();
        if (b) b.click(); return !!b })()`
    )
    console.log(`[wumpy] panel snapshot: ${hit ? 'pressed' : 'no button'} "${label}"`)
    await new Promise((r) => setTimeout(r, 1200))
  }
  if (find) {
    await win.webContents.executeJavaScript(
      `(() => { const want = ${JSON.stringify(find)};
        const el = [...document.querySelectorAll('body *')].find((e) => e.children.length === 0 && e.textContent.trim() === want);
        if (el) el.scrollIntoView({ block: 'center' }); return !!el })()`
    )
    await new Promise((r) => setTimeout(r, 400))
  }
  const image = await win.webContents.capturePage()
  const file = join(app.getPath('userData'), 'panel.png')
  writeFileSync(file, image.toPNG())
  console.log(`[wumpy] panel snapshot: ${file} ${JSON.stringify(image.getSize())}`)
}

/**
 * detect-ai on the real model: a story with one paragraph a model wrote
 * between two a person did. Right is that paragraph first among the most
 * suspicious, and a share near a third rather than all or nothing.
 */
async function writingSkillCheck(): Promise<void> {
  const skill = skills.get('detect-ai')
  if (!skill) {
    console.log('[wumpy] writing check: no detect-ai in the skills folder')
    return
  }
  const text = [
    "Honestly I didn't want to go to the lake that weekend. My brother had just reversed into the neighbour's bin (again) and mum was in a mood, so the drive up was three hours of nobody talking except the satnav.",
    "In today's fast-paced world, family trips serve as a testament to the enduring power of connection. They allow us to navigate the complexities of modern life, foster meaningful bonds, and create memories that last a lifetime. It's important to note that these experiences are not just about the destination - they're about the journey itself.",
    'Anyway the lake was freezing. I lasted about four seconds in the water and then sat on a rock eating crisps while Dan tried to catch a fish with a net he bought at a petrol station.'
  ].join('\n\n')
  console.log(`[wumpy] writing check: on ${resolveModel() ?? 'no model'}`)
  const t0 = Date.now()
  const reply = withoutKept(await modelSays([{ role: 'user', content: skillPrompt(skill, text) }], false))
  const pct = /(\d{1,3})\s*%/.exec(reply)
  const suspicious = reply.split(/most suspicious/i)[1] ?? ''
  const first = /fast-paced|testament|family trips/i.exec(suspicious)
  const others = /reversed|neighbour|freezing|crisps|petrol/i.exec(suspicious)
  console.log(
    `[wumpy] writing check: ${Math.round((Date.now() - t0) / 1000)}s; share ${pct ? pct[1] + '%' : 'NONE'}; ` +
      `AI paragraph ${first && (!others || first.index < others.index) ? 'named first' : first ? 'named, not first' : 'NOT NAMED'}`
  )
  console.log(`[wumpy] writing check: reply ${JSON.stringify(reply)}`)
  /* On the earbuds: the same skill, said - short, no table, no markdown. */
  const spoken = withoutKept(await modelSays([{ role: 'user', content: skillPrompt(skill, text) }], true))
  const sentences = spoken.split(/(?<=[.!?])\s+/).filter(Boolean).length
  console.log(
    `[wumpy] writing check: aloud ${spoken.length} chars, ${sentences} sentences, ` +
      `${/[|#*]/.test(spoken) ? 'HAS MARKDOWN' : 'plain'}: ${JSON.stringify(spoken.slice(0, 500))}`
  )
}

async function hearingCheck(): Promise<void> {
  if (!cloudSpeech()) {
    console.log('[wumpy] hearing check: hosted speech is off or has no key')
    return
  }
  const clips: Array<{ said: string; wav: Buffer }> = []
  for (const said of CHECK_SENTENCES)
    for (const voice of [DEFAULT_VOICE, 'Magpie-Multilingual.EN-US.Aria']) {
      const k = await cloud.speechKey('magpie')
      if (!k) continue
      try {
        const made = pcmFromWav((await synthesize(said, k, voice)).wav)
        if (made) clips.push({ said, wav: wavFrom(earbudsLike(downsample(made.pcm, made.sampleRate, 16000)), 16000) })
      } catch (err) {
        console.log(`[wumpy] hearing check: "${said}" could not be made (${String(err).slice(0, 100)})`)
      }
    }
  /* How Magpie reads numbers written as digits, heard back by Parakeet:
     "I've never seen it once write out a number... tell it to do that",
     which only works if the voice says them right. */
  for (const said of NUMBER_SENTENCES) {
    const k = await cloud.speechKey('magpie')
    const back = k ? await synthesize(said, k, settings.get('speakVoice') || DEFAULT_VOICE).catch(() => null) : null
    const clip = back ? pcmFromWav(back.wav) : null
    const h = clip ? await cloud.speechKey('parakeet') : null
    const heard = clip && h ? await recognize(wavFrom(downsample(clip.pcm, clip.sampleRate, 16000), 16000), h).catch(() => null) : null
    console.log(`[wumpy] hearing check: numbers: "${said}" is said as "${heard?.text ?? '?'}"`)
  }
  /* Each, as it was said and as it is now: how long the sound is - a held
     "OOOO" is seconds - and what Whisper hears in it. */
  for (const s of SAYING_SENTENCES) {
    const parts: string[] = []
    for (const [label, text, asWritten] of [
      ['before', s.before, true],
      ['now', speakable(s.said), false]
    ] as const) {
      const k = await cloud.speechKey('magpie')
      const made = k ? await synthesize(text, k, settings.get('speakVoice') || DEFAULT_VOICE, asWritten).catch(() => null) : null
      const clip = made ? pcmFromWav(made.wav) : null
      const h = clip ? await cloud.speechKey('parakeet') : null
      const heard = clip && h ? await recognize(wavFrom(downsample(clip.pcm, clip.sampleRate, 16000), 16000), h).catch(() => null) : null
      parts.push(`${label} ${clip ? (clip.pcm.length / 2 / clip.sampleRate).toFixed(1) : '?'}s, heard "${heard?.text ?? '?'}"`)
    }
    console.log(`[wumpy] hearing check: saying "${s.said}": ${parts.join('; ')}`)
  }
  /* Whisper's habit (see mayBeInvented): what each recogniser makes of a
     second of earbud hiss with a thump in it, and what a turn takes from it
     - which must be nothing. Then a sentence, the whole way a turn hears. */
  {
    const noise = Buffer.alloc(32000)
    let seed = 3
    for (let i = 0; i < 16000; i++) {
      seed = (seed * 16807) % 2147483647
      const thump = i > 6000 && i < 9000 ? Math.sin(i / 9) * 6000 * Math.exp(-(i - 6000) / 500) : 0
      noise.writeInt16LE(Math.round(((seed / 2147483647) * 2 - 1) * 300 + thump), i * 2)
    }
    const hiss = wavFrom(noise, 16000)
    for (const h of [HEARING, FALLBACK_HEARING]) {
      const k = await cloud.speechKey('parakeet')
      const r = k ? await recognize(hiss, k, h).then((x) => `"${x.text}"`, (e) => `failed (${String(e).slice(0, 80)})`) : 'no key free'
      console.log(`[wumpy] hearing check: noise: ${h.name} heard ${r}`)
    }
    const turn = await hear(hiss, 'wav').then((x) => `"${x.text}"`, (e) => `failed (${String(e).slice(0, 80)})`)
    console.log(`[wumpy] hearing check: noise: a turn takes it as ${turn}`)
  }
  /* One long turn, the way it is really said: "heard 36.5s of talking", and
     Whisper's window is 30 seconds. Heard whole, the way a turn hears it,
     so whatever falls off the end shows as missing words at the end. */
  {
    const pieces: Buffer[] = []
    for (const said of LONG_TURN) {
      const k = await cloud.speechKey('magpie')
      const made = k ? await synthesize(said, k, settings.get('speakVoice') || DEFAULT_VOICE).catch(() => null) : null
      const clip = made ? pcmFromWav(made.wav) : null
      if (!clip) continue
      pieces.push(downsample(clip.pcm, clip.sampleRate, 16000), Buffer.alloc(16000 * 2 * 0.35))
    }
    const pcm = Buffer.concat(pieces)
    const seconds = pcm.length / 2 / 16000
    const said = LONG_TURN.join(' ')
    const wav = wavFrom(earbudsLike(pcm), 16000)
    const k = await cloud.speechKey('parakeet')
    const whole = k ? await recognize(wav, k, HEARING).catch(() => null) : null
    const r = await hear(wav, 'wav').catch(() => null)
    for (const [how, got] of [
      ['whole, as Whisper takes it', whole],
      ['as a turn hears it', r]
    ] as const)
      console.log(
        `[wumpy] hearing check: a ${seconds.toFixed(1)}s turn, ${wordsOf(said).length} words, ${how}: ` +
          (got ? `${wordErrors(said, got.text)} wrong in ${got.ms}ms: "${got.text}"` : 'failed')
      )
    if (clips[0]) {
      const r = await hear(clips[0].wav, 'wav').then((x) => `"${x.text}" in ${x.ms}ms`, (e) => `failed (${String(e).slice(0, 80)})`)
      console.log(`[wumpy] hearing check: a turn hears "${clips[0].said}" as ${r}`)
    }
  }
  const total = clips.reduce((n, c) => n + wordsOf(c.said).length, 0)
  console.log(`[wumpy] hearing check: ${clips.length} clips, ${total} words, each recogniser in turn`)
  for (const h of HEARERS) {
    let errors = 0
    let failed = ''
    const times: number[] = []
    const misheard: string[] = []
    for (const clip of clips) {
      const k = await cloud.speechKey('parakeet')
      if (!k) {
        failed = 'no key free'
        break
      }
      try {
        const r = await recognize(clip.wav, k, h)
        times.push(r.ms)
        const wrong = wordErrors(clip.said, r.text)
        errors += wrong
        if (wrong && misheard.length < 4) misheard.push(`"${r.text}"`)
      } catch (err) {
        failed = String(err).slice(0, 120)
        break
      }
    }
    if (failed) {
      console.log(`[wumpy] hearing check: ${h.name}: failed (${failed})`)
      continue
    }
    times.sort((x, y) => x - y)
    console.log(
      `[wumpy] hearing check: ${h.name}: ${((100 * errors) / total).toFixed(1)}% of words wrong, ` +
        `${times[Math.floor(times.length / 2)]}ms typically${misheard.length ? `; misheard ${misheard.join(', ')}` : ''}`
    )
  }
}

/**
 * `wumpy --voice-samples`: each of Magpie's English-speaking men saying the
 * same few lines, at the speed answers are spoken, as WAV files in
 * Downloads/Wumpy voices - "tell me the selection of male voices... I want
 * to choose some others". A voice is easier to choose by ear than by name.
 * The list is asked of the service, like the speech check's.
 */
const MEN = /\.EN-US\.(?:Jason|Leo|Ray|Diego|Pascal)(?:\.|$)/

async function voiceSamples(): Promise<void> {
  const k = cloudSpeech() ? await cloud.speechKey('magpie') : null
  if (!k) {
    console.log('[wumpy] voice samples: hosted speech is off or has no key free')
    return
  }
  let voices: string[]
  try {
    voices = (await listVoices(k)).filter((v) => MEN.test(v))
  } catch (err) {
    console.log(`[wumpy] voice samples: voices could not be listed (${String(err)})`)
    return
  }
  const dir = join(app.getPath('downloads'), 'Wumpy voices')
  mkdirSync(dir, { recursive: true })
  const speed = settings.get('speakRate') || 1
  let made = 0
  for (const voice of voices) {
    const short = voice.replace(/^Magpie-Multilingual\.EN-US\./, '')
    const text =
      `Hi, I'm ${short.split('.')[0]}. Your disk is about two thirds full, so there's plenty of room for now. ` +
      'Want me to clear out the old downloads?'
    const borrowed = await cloud.speechKey('magpie')
    if (!borrowed) {
      console.log(`[wumpy] voice samples: ${short}: no key free`)
      continue
    }
    try {
      const clip = pcmFromWav((await synthesize(text, borrowed, voice)).wav)
      if (!clip) throw new Error('no sound')
      writeFileSync(join(dir, `${short.replace(/\./g, ' ')}.wav`), atSpeed(clip, speed))
      made++
    } catch (err) {
      console.log(`[wumpy] voice samples: ${short}: failed (${String(err)})`)
    }
  }
  console.log(`[wumpy] voice samples: ${made} of ${voices.length} in ${dir}`)
}

/** A clip as answers are heard: sped up by `speed` without raising the pitch, as a WAV file. */
function atSpeed(clip: { pcm: Buffer; sampleRate: number }, speed: number): Buffer {
  const samples = new Int16Array(clip.pcm.buffer, clip.pcm.byteOffset, clip.pcm.length >> 1)
  const floats = Float32Array.from(samples, (v) => v / 32768)
  const stretch = new Stretcher(speed)
  const parts = [stretch.push(floats), stretch.flush()]
  const out = Buffer.alloc(parts.reduce((n, p) => n + p.length, 0) * 2)
  let at = 0
  for (const part of parts)
    for (const v of part) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), (at++) * 2)
  return wavFrom(out, clip.sampleRate)
}

/**
 * `wumpy --image-check`: which NVIDIA picture models the keys reach, and how
 * long each takes. Every model in IMAGE_MODELS draws the same two prompts;
 * any other function NVIDIA lists with a picture-ish name is named so it can
 * be tried. The pictures go in userData/image-check, to look at.
 */
const IMAGE_CHECK_PROMPTS = ['a red fox sitting in fresh snow, watercolour', 'a cosy desk with a laptop showing a terminal, warm lamp light, photo']
const IMAGE_CANDIDATES: Array<{ id: string; url: string; body: (p: string) => Record<string, unknown> }> = IMAGE_MODELS.flatMap((m) =>
  (['wide', 'tall'] as const).map((shape) => ({ id: `${m.id} ${shape}`, url: m.url, body: (p: string) => m.body(p, shape) }))
)

async function aimProbe(file: string, what: string, at = ''): Promise<void> {
  const say = (line: string): void => console.log(`[aim-check] ${line}`)
  const own = activeModel()
  const eye: CloudModel | null = seesMedia(own) ? (CLOUD_MODELS.find((m) => m.id === own) ?? null) : readyEye()
  if (!eye) return say('no model that sees')
  /* With --aim-at=x,y the close-up is taken live, as a real click would take
     it, and saved to <picture> to be looked at; without, <picture> is read. */
  const [ax, ay] = at.split(',').map(Number)
  const close = at ? await closeUp(null, ax, ay) : null
  if (at && !close) return say('no close-up')
  if (close) writeFileSync(file, Buffer.from(close.dataUrl.split(',')[1], 'base64'))
  const img = nativeImage.createFromPath(file)
  const { width, height } = img.getSize()
  const dataUrl = close?.dataUrl ?? `data:image/jpeg;base64,${img.toJPEG(85).toString('base64')}`
  const cx = close ? Math.round((ax - close.left) * close.scale) : Math.round(width / 2)
  const cy = close ? Math.round((ay - close.top) * close.scale) : Math.round(height / 2)
  if (close) say(`cross at ${cx},${cy} of ${width}x${height}; a grid answer of x,y is screen ${close.left}+x/1000*${width / close.scale}`)
  const ways: Record<string, string> = {
    grid: aimCheckPrompt(what, width, height, cx, cy, true),
    centre: aimCheckPrompt(what, width, height, cx, cy, true, true)
  }
  for (const [name, prompt] of Object.entries(ways)) {
    for (let i = 0; i < 4; i++) {
      const reply = await cloud
        .complete(eye.id, [{ role: 'user', content: prompt, images: [{ kind: 'image' as const, dataUrl, width: 0, height: 0, bytes: 0 }] }], { numPredict: 30, pictures: true })
        .catch((err) => `error ${String(err).slice(0, 80)}`)
      say(`${eye.label} ${name} #${i + 1}: ${JSON.stringify((reply ?? '').trim().slice(0, 60))} -> ${JSON.stringify(readAimCheck(reply ?? '', width, height, true))}`)
    }
  }
}

async function pointProbe(file: string, targetsJson: string): Promise<void> {
  const say = (line: string): void => console.log(`[point-check] ${line}`)
  const own = activeModel()
  const eye: CloudModel | null = seesMedia(own) ? (CLOUD_MODELS.find((m) => m.id === own) ?? null) : readyEye()
  if (!eye) return say('no model that sees')
  const raw = nativeImage.createFromPath(file)
  const img = raw.getSize().width > 1568 ? raw.resize({ width: 1568, quality: 'best' }) : raw
  const { width, height } = img.getSize()
  const k = width / raw.getSize().width
  const dataUrl = `data:image/jpeg;base64,${img.toJPEG(80).toString('base64')}`
  const targets = JSON.parse(targetsJson) as Array<{ what: string; x: number; y: number }>
  const ways: Record<string, (what: string) => string> = {
    pixels: (what) =>
      `The screenshot is ${width}x${height} pixels: a click is x,y in those pixels, from 0,0 at its top-left.\nWhere would you click to: ${what}?\nAnswer with one line only: click X Y`,
    grid: (what) =>
      `Give positions in this screenshot as x,y on a 0 to 1000 grid: 0,0 is its top-left corner and 1000,1000 its bottom-right, whatever its size.\nWhere would you click to: ${what}?\nAnswer with one line only: click X Y`
  }
  for (const t of targets) {
    const tx = t.x * k
    const ty = t.y * k
    for (const [name, prompt] of Object.entries(ways)) {
      const errs: string[] = []
      for (let i = 0; i < 3; i++) {
        const reply = await cloud
          .complete(eye.id, [{ role: 'user', content: prompt(t.what), images: [{ kind: 'image' as const, dataUrl, width: 0, height: 0, bytes: 0 }] }], { numPredict: 1500, pictures: true })
          .catch((err) => `error ${String(err).slice(0, 60)}`)
        const all = [...(reply ?? '').matchAll(/click\s*\(?\s*(\d{1,4})\D{1,3}(\d{1,4})/gi)]
        const m = all[all.length - 1] ?? /(\d{1,4})\D{1,3}(\d{1,4})/.exec(reply ?? '')
        if (!m) {
          errs.push(`?${JSON.stringify((reply ?? '').slice(0, 30))}`)
          continue
        }
        const [ax, ay] = [Number(m[1]), Number(m[2])]
        const asPx = Math.round(Math.hypot(ax - tx, ay - ty) / k)
        const asGrid = Math.round(Math.hypot((ax / 1000) * width - tx, (ay / 1000) * height - ty) / k)
        errs.push(`${ax},${ay} px-err ${asPx} grid-err ${asGrid}`)
      }
      say(`${t.what} | ${name}: ${errs.join(' ; ')}`)
    }
  }
  say('done')
}

async function imageCheck(): Promise<void> {
  const say = (l: string): void => console.log(`[wumpy] image check: ${l}`)
  const dir = join(app.getPath('userData'), 'image-check')
  mkdirSync(dir, { recursive: true })
  {
    const k = await cloud.speechKey('image')
    if (!k) return say('no NVIDIA key')
    try {
      const res = await fetch('https://api.nvcf.nvidia.com/v2/nvcf/functions', {
        headers: { authorization: `Bearer ${k.key}`, accept: 'application/json' },
        signal: AbortSignal.timeout(15_000)
      })
      k.done(res.status)
      const all = res.ok ? (((await res.json()) as { functions?: Array<{ name?: string; status?: string }> }).functions ?? []) : []
      const pics = all.filter((f) => f.name && /flux|diffusion|sdxl|sd3|image|sana|kontext|stable|edify|picasso|bria|qwen/i.test(f.name))
      say(`${all.length} functions; picture-ish: ${pics.map((f) => `${f.name} (${f.status ?? '?'})`).join(', ') || 'none'}`)
    } catch (err) {
      k.done(0)
      say(`functions not listed (${String(err).slice(0, 100)})`)
    }
  }
  const tries = [
    ...IMAGE_MODELS.map((m) => ({ id: `${m.id} (as sent)`, url: m.url, body: (p: string) => m.body(p, 'square') })),
    ...IMAGE_CANDIDATES
  ]
  for (const t of tries) {
    for (const [n, prompt] of IMAGE_CHECK_PROMPTS.entries()) {
      const k = await cloud.speechKey('image')
      if (!k) {
        say(`${t.id}: no key free`)
        break
      }
      const start = Date.now()
      let status = 0
      let body: unknown = null
      try {
        const res = await fetch(t.url, {
          method: 'POST',
          headers: { authorization: `Bearer ${k.key}`, accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(t.body(prompt)),
          signal: AbortSignal.timeout(90_000)
        })
        status = res.status
        const text = await res.text()
        try {
          body = JSON.parse(text)
        } catch {
          body = { detail: text.slice(0, 200) }
        }
      } catch (err) {
        body = { detail: String(err).slice(0, 160) }
      }
      k.done(status)
      const ms = Date.now() - start
      const got = readImageReply(status, body)
      if ('error' in got) {
        say(`${t.id}: prompt ${n + 1}: ${status} in ${ms}ms: ${got.error} ${status !== 200 ? JSON.stringify(body).slice(0, 300) : ''}`)
        break
      }
      const file = join(dir, `${t.id.replace(/[^\w.-]+/g, '_')} ${n + 1}.jpg`)
      writeFileSync(file, Buffer.from(got.base64, 'base64'))
      say(`${t.id}: prompt ${n + 1}: ok in ${ms}ms, ${Math.round((got.base64.length * 3) / 4 / 1024)} KB -> ${file}`)
    }
  }
  say('done')
}

/**
 * `wumpy --ram-check`: where the memory goes, per process and inside the
 * main one. "make it not take up as much RAM" - measured, not guessed.
 */
async function ramCheck(): Promise<void> {
  const say = (l: string): void => console.log(`[wumpy] ram check: ${l}`)
  const mb = (kb: number): string => `${(kb / 1024).toFixed(0)} MB`
  let total = 0
  for (const m of app.getAppMetrics()) {
    total += m.memory.workingSetSize
    say(`${m.type}${m.serviceName ? ` (${m.serviceName})` : ''}: ${mb(m.memory.workingSetSize)} working set, ${mb(m.memory.privateBytes ?? 0)} private`)
  }
  say(`all: ${mb(total)}`)
  const u = process.memoryUsage()
  say(`main: rss ${(u.rss / 1e6).toFixed(0)} MB, heap ${(u.heapUsed / 1e6).toFixed(0)}/${(u.heapTotal / 1e6).toFixed(0)} MB, external ${(u.external / 1e6).toFixed(0)} MB, buffers ${(u.arrayBuffers / 1e6).toFixed(0)} MB`)
  const win = panel.liveWindow()
  if (win) {
    const r = (await win.webContents.executeJavaScript(
      `(() => { const m = performance.memory; return m ? { used: m.usedJSHeapSize, total: m.totalJSHeapSize, nodes: document.getElementsByTagName('*').length } : null })()`
    )) as { used: number; total: number; nodes: number } | null
    if (r) say(`panel: heap ${(r.used / 1e6).toFixed(0)}/${(r.total / 1e6).toFixed(0)} MB, ${r.nodes} elements`)
  }
}

/**
 * `wumpy --compare-voices`: "what text to speech models does the free NVIDIA
 * API key allow... and compare them to my current one". NVIDIA is asked
 * which functions the keys can see; then each voice model in TALKERS, and
 * any other the listing names, says the same lines. For each: whether the
 * keys reach it at all, its English voices, how soon the first sound comes
 * (streamed, as answers are), how long the whole line takes, and how many
 * words Whisper gets wrong hearing it back - a voice that mumbles or
 * misreads shows there. The lines are as answers are sent (see forMagpie),
 * at answers' speed, in Downloads/Wumpy voices/Compared, to judge by ear.
 */
const COMPARE_LINES = [
  "I'll leave it on the screen for you.",
  "Is there an O? No, there isn't. That's two misses.",
  "Your disk is about two thirds full, so there's plenty of room for now. Want me to clear out the old downloads?",
  "It's 23 degrees and sunny, with rain after 4 pm.",
  'The quickest fix is to restart the Bluetooth service, then pair the earbuds again from the settings, and if that still fails, I can walk you through it step by step.'
]
const TTS_NAME = /tts|speech|voice|magpie|chatterbox|fastpitch|talk/i

async function compareVoices(): Promise<void> {
  if (!cloudSpeech()) {
    console.log('[wumpy] compare voices: hosted speech is off or has no key')
    return
  }
  const talkers: Talker[] = [...TALKERS]
  {
    const k = await cloud.speechKey('magpie')
    if (k) {
      try {
        const res = await fetch('https://api.nvcf.nvidia.com/v2/nvcf/functions', {
          headers: { authorization: `Bearer ${k.key}`, accept: 'application/json' },
          signal: AbortSignal.timeout(15_000)
        })
        k.done(res.status)
        if (!res.ok) {
          console.log(`[wumpy] compare voices: NVIDIA would not list the functions (${res.status})`)
        } else {
          const body = (await res.json()) as { functions?: Array<{ id?: string; name?: string; status?: string }> }
          const all = body.functions ?? []
          const voiced = all.filter((f) => f.id && f.name && TTS_NAME.test(f.name))
          console.log(
            `[wumpy] compare voices: the keys see ${all.length} functions; speech ones: ` +
              (voiced.map((f) => `${f.name} (${f.status ?? '?'}) ${f.id}`).join(', ') || 'none')
          )
          for (const f of voiced)
            if (/tts|talk|magpie|chatterbox|fastpitch/i.test(f.name!) && !talkers.some((t) => t.functionId === f.id))
              talkers.push({ name: f.name!, functionId: f.id! })
        }
      } catch (err) {
        k.done(0)
        console.log(`[wumpy] compare voices: the functions could not be listed (${String(err).slice(0, 100)})`)
      }
    }
  }
  const dir = join(app.getPath('downloads'), 'Wumpy voices', 'Compared')
  mkdirSync(dir, { recursive: true })
  const speed = settings.get('speakRate') || 1
  const current = settings.get('speakVoice') || DEFAULT_VOICE
  for (const t of talkers) {
    const k = await cloud.speechKey('magpie')
    if (!k) {
      console.log(`[wumpy] compare voices: ${t.name}: no key free`)
      continue
    }
    let voices: string[]
    try {
      voices = await listVoices(k, t.functionId)
    } catch (err) {
      console.log(`[wumpy] compare voices: ${t.name}: not reachable with these keys (${String(err).slice(0, 140)})`)
      continue
    }
    const english = voices.filter((v) => /\.en-?us\b/i.test(v))
    const voice =
      (voices.includes(current) ? current : null) ??
      english.find((v) => /\bmale\b|jason|leo|ray/i.test(v)) ??
      english[0] ??
      voices[0]
    console.log(
      `[wumpy] compare voices: ${t.name}: ${voices.length} voices, ${english.length} American English` +
        `${english.length ? ` (${english.slice(0, 24).join(', ')})` : ''}; trying ${voice ?? 'none'}`
    )
    if (!voice) continue
    const firsts: number[] = []
    const wholes: number[] = []
    let words = 0
    let wrong = 0
    let failed = 0
    for (const [n, line] of COMPARE_LINES.entries()) {
      const ks = await cloud.speechKey('magpie')
      const first = ks
        ? await synthesizeStream(line, ks, voice, () => {}, t.functionId).then(
            (r) => (r.streamed ? r.firstMs : -r.firstMs),
            () => null
          )
        : null
      if (first !== null) firsts.push(Math.abs(first))
      const kw = await cloud.speechKey('magpie')
      let made: { wav: Buffer; ms: number } | null = null
      let why = ''
      if (kw) made = await synthesize(line, kw, voice, false, t.functionId).catch((err) => ((why = String(err).slice(0, 120)), null))
      const clip = made ? pcmFromWav(made.wav) : null
      if (!made || !clip) {
        failed++
        console.log(`[wumpy] compare voices: ${t.name}: line ${n + 1} failed (${why || 'no key free'})`)
        /* Magpie Zeroshot lists its voices to anyone and then says nothing,
           a minute and a half a line: one silence is the answer. */
        if (!wholes.length) break
        continue
      }
      wholes.push(made.ms)
      writeFileSync(join(dir, `${t.name} ${n + 1}.wav`), atSpeed(clip, speed))
      const kh = await cloud.speechKey('parakeet')
      const heard = kh ? await recognize(wavFrom(downsample(clip.pcm, clip.sampleRate, 16000), 16000), kh).catch(() => null) : null
      /* Sent as "Is there an oh?", heard as "Is there an O?": both are right. */
      const said = forMagpie(line)
      const errors = heard ? Math.min(wordErrors(line, heard.text), wordErrors(said, heard.text)) : wordsOf(line).length
      words += wordsOf(line).length
      wrong += errors
      console.log(
        `[wumpy] compare voices: ${t.name}: line ${n + 1}: first sound ${first === null ? '?' : first < 0 ? `${-first}ms (not streamed)` : `${first}ms`}, ` +
          `whole ${made.ms}ms for ${(clip.pcm.length / 2 / clip.sampleRate).toFixed(1)}s of speech; Whisper heard "${heard?.text ?? '?'}"` +
          (errors ? ` (${errors} wrong)` : '')
      )
    }
    const mid = (xs: number[]): string => (xs.length ? `${[...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]}ms` : '?')
    console.log(
      `[wumpy] compare voices: ${t.name} (${voice}): first sound ${mid(firsts)} typically, whole line ${mid(wholes)}, ` +
        `${words ? ((100 * wrong) / words).toFixed(1) : '?'}% of words heard wrong, ${failed} of ${COMPARE_LINES.length} lines failed`
    )
  }
  console.log(`[wumpy] compare voices: done; the clips are in ${dir}`)
}

/**
 * `wumpy --speech-check`: how long Magpie takes from this machine, on this
 * network, written to the log. Nothing is played and no microphone opens -
 * it measures the connection, a short answer the plain way and streamed,
 * and the first sound of a longer one. Four requests on the speech keys.
 *
 * Here because the time between an answer arriving and hearing it is
 * mostly network, and that differs between a desk and a phone's hotspot.
 */
async function speechCheck(): Promise<void> {
  if (!cloudSpeech()) {
    console.log('[wumpy] speech check: hosted speech is off or has no key')
    return
  }
  const voice = settings.get('speakVoice') || DEFAULT_VOICE
  closeSpeech()
  console.log(`[wumpy] speech check: connected in ${await warmSpeech()}ms`)
  {
    const k = await cloud.speechKey('magpie')
    if (k) {
      try {
        const all = await listVoices(k)
        console.log(`[wumpy] speech check: voice ${voice}; English ones: ${all.filter((v) => /\.EN-/.test(v)).join(', ') || 'none listed'}`)
      } catch (err) {
        console.log(`[wumpy] speech check: voices could not be listed (${String(err)})`)
      }
    }
  }
  const timed = async (label: string, run: (k: NonNullable<Awaited<ReturnType<typeof cloud.speechKey>>>) => Promise<string>): Promise<void> => {
    const borrowed = await cloud.speechKey('magpie')
    if (!borrowed) {
      console.log(`[wumpy] speech check: ${label}: no key free`)
      return
    }
    const started = Date.now()
    try {
      console.log(`[wumpy] speech check: ${label}: ${await run(borrowed)}`)
    } catch (err) {
      console.log(`[wumpy] speech check: ${label}: failed after ${Date.now() - started}ms (${String(err)})`)
    }
  }
  await timed('"Five." in one piece', async (k) => `${(await synthesize('Five.', k, voice)).ms}ms`)
  await timed('"Five." streamed', async (k) => {
    const r = await synthesizeStream('Five.', k, voice, () => {})
    return `first sound ${r.firstMs}ms, all ${r.ms}ms, ${r.pieces} pieces${r.streamed ? '' : ' (not streamed)'}`
  })
  const long =
    'Your disk is about two thirds full, with roughly ninety gigabytes free, so there is plenty of room for now.'
  await timed('a long sentence in one piece', async (k) => `${(await synthesize(long, k, voice)).ms}ms`)
  await timed('a long sentence streamed', async (k) => {
    const r = await synthesizeStream(long, k, voice, () => {})
    return `first sound ${r.firstMs}ms, all ${r.ms}ms, ${r.pieces} pieces${r.streamed ? '' : ' (not streamed)'}`
  })
  /* The race a stalled answer gets (see synthesizeHedged), run on purpose:
     asked again almost at once, so both are in flight, and whichever speaks
     first is the only one heard - every piece from one of them, and the
     same sentence's worth of sound as asking once. */
  for (const [label, after] of [
    ['a long sentence raced at once', 1],
    ['a long sentence raced as answers are', HEDGE_AFTER_MS]
  ] as const) {
    const started = Date.now()
    let bytes = 0
    try {
      const r = await synthesizeHedged(long, () => cloud.speechKey('magpie'), voice, (pcm) => (bytes += pcm.length), after)
      console.log(
        `[wumpy] speech check: ${label}: ` +
          (r
            ? `first sound ${r.firstMs}ms, all ${r.ms}ms, ${r.pieces} pieces, ${(bytes / 2 / TTS_RATE).toFixed(1)}s of sound` +
              `${r.raced ? ', raced' : ', not needed'}${r.streamed ? '' : ' (not streamed)'}`
            : 'no key free')
      )
    } catch (err) {
      console.log(`[wumpy] speech check: ${label}: failed after ${Date.now() - started}ms (${String(err)})`)
    }
  }
  /* And hearing, the other half of the wait: the long sentence as Magpie
     said it, back through HEARING at the rate the panel sends - how long a
     transcript takes once the last word is in, and whether it came back
     right. Twice, since the first request on a channel can be the slow one. */
  const said = await (async () => {
    const k = await cloud.speechKey('magpie')
    return k ? synthesize(long, k, voice).catch(() => null) : null
  })()
  const clip = said ? pcmFromWav(said.wav) : null
  if (!clip) {
    console.log('[wumpy] speech check: hearing: no sentence to hear')
    return
  }
  const wav = wavFrom(downsample(clip.pcm, clip.sampleRate, 16000), 16000)
  const hearIt = async (label: string): Promise<void> => {
    const k = await cloud.speechKey('parakeet')
    if (!k) {
      console.log(`[wumpy] speech check: ${label}: no key free`)
      return
    }
    const started = Date.now()
    try {
      const r = await recognize(wav, k)
      const right = r.text.toLowerCase().replace(/[^a-z ]/g, '') === long.toLowerCase().replace(/[^a-z ]/g, '')
      console.log(
        `[wumpy] speech check: ${label}: ${r.ms}ms for ${r.audioSeconds.toFixed(1)}s of speech, ` +
          `${right ? 'word for word' : `as "${r.text}"`}`
      )
    } catch (err) {
      console.log(`[wumpy] speech check: ${label}: failed after ${Date.now() - started}ms (${String(err)})`)
    }
  }
  /* On a fresh connection, then on another fresh one primed the way a voice
     turn primes it (see coldSpeech) - the difference is what priming saves. */
  closeSpeech()
  await warmSpeech()
  await hearIt('hearing it, on a fresh connection')
  closeSpeech()
  await warmSpeech()
  console.log(`[wumpy] speech check: priming: ${await primeSpeech()}`)
  await hearIt('hearing it, primed')
}

/*
 * The slow first request on a connection (see coldSpeech in nvspeech), spent
 * while the person is still talking: a voice turn's transcript and its first
 * spoken word each wait on one otherwise. A service that answered within the
 * last minute is warm and left alone, so this costs a request only when it
 * saves one's worth of waiting.
 */
async function primeSpeech(): Promise<string> {
  const cold = coldSpeech()
  const one = async (what: string, run: (k: NonNullable<Awaited<ReturnType<typeof cloud.speechKey>>>) => Promise<number>): Promise<string> => {
    const k = await cloud.speechKey(what === 'hearing' ? 'parakeet' : 'magpie')
    if (!k) return `${what}: no key free`
    try {
      return `${what} in ${await run(k)}ms`
    } catch (err) {
      return `${what} failed (${String(err)})`
    }
  }
  const jobs = [
    cold.hear ? one('hearing', primeHearing) : null,
    cold.talk ? one('talking', (k) => primeTalking(k, settings.get('speakVoice') || DEFAULT_VOICE)) : null
  ].filter((j): j is Promise<string> => j !== null)
  return jobs.length ? (await Promise.all(jobs)).join(', ') : 'both warm already'
}

/** 16-bit mono PCM at another rate, by straight-line interpolation: plenty for a recogniser. */
function downsample(pcm: Buffer, from: number, to: number): Buffer {
  const input = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1)
  const out = new Int16Array(Math.floor((input.length * to) / from))
  for (let i = 0; i < out.length; i++) {
    const at = (i * from) / to
    const j = Math.floor(at)
    const next = input[Math.min(j + 1, input.length - 1)]
    out[i] = Math.round(input[j] + (next - input[j]) * (at - j))
  }
  return Buffer.from(out.buffer)
}

function startVoiceTurn(why: string): void {
  const contents = panel?.browserWindow?.webContents
  if (!contents) return
  console.log(`[wumpy] voice turn: ${why}`)
  /* The connections to Parakeet and Magpie, opened while the person talks,
     so neither the transcript nor the first spoken word waits on one. */
  if (cloudSpeech()) {
    void warmSpeech().then((ms) => {
      if (ms >= 0) console.log(`[wumpy] speech connections ready in ${ms}ms`)
    })
    void primeSpeech().then((how) => console.log(`[wumpy] speech primed: ${how}`))
  }
  if (contents.isLoading()) {
    contents.once('did-finish-load', () => setTimeout(() => panel.send(IPC.voiceTurn, null), 900))
    return
  }
  panel.send(IPC.voiceTurn, null)
}

app.on('will-quit', () => {
  agents?.stopAll()
  void releaseAllMusic()
  unregisterHotkeys()
  lowLevelHook?.stop()
  linuxDesktop?.stop()
  speech?.stop()
  closeSpeech()
  /*
   * The two ledgers, in case this is the one exit that gets a say.
   *
   * It usually is not - `npm run restart` is `Stop-Process -Force`, and
   * nothing runs after that - which is why both stores now write the
   * expensive parts as they happen rather than relying on this. Quitting
   * from the tray does come through here, though, and there is no reason to
   * lose the last turn's counts on the one orderly exit there is.
   */
  pools?.flush()
  usage?.flush()
})

/**
 * Live facts, handed to the model every turn.
 *
 * A model has no clock, no idea which chat it is in and no view of the app
 * around it, so without this it either guesses or refuses. Telling it is
 * nearly free and removes a whole class of confident wrong answers.
 */
function withContext(req: ChatRequest): Array<Pick<ChatMessage, 'role' | 'content' | 'images'>> {
  const facts = factsFor(
    req.context.chatTitle,
    req.context.actions ?? [],
    req.context.handsFree === true,
    req.messages,
    req.context.chatId ?? null,
    typeof req.context.deadline === 'number' ? req.context.deadline : null,
    req.context.incognito === true
  )

  /*
   * Only the newest screenshots go out, which was costing a fortune.
   *
   * Every image in the conversation was attached to every request. Fine while
   * a picture was something the user occasionally pasted; quadratic once each
   * step of a desktop plan returns one - fifty-five pictures over a ten-step
   * sequence, around 60,000 tokens of photographs for ten pictures' worth of
   * information, on a tier metered per minute and per day.
   *
   * Done here rather than in the renderer on purpose: the transcript keeps
   * every picture it ever showed, because that is the user's record of what
   * was sent on their behalf. This is only the wire.
   */
  const messages: Array<Pick<ChatMessage, 'role' | 'content' | 'images'>> = trimPictures(
    /* Files written several turns ago, or rewritten since, go out as a line
       saying so rather than their whole contents again (see @shared/wire). */
    withoutOldFiles(
      /* Each of their messages with when they sent it (see @shared/sent). */
      withSentTimes(req.messages).map((m) => ({
        role: m.role,
        /* Its own retyping of an agent's file stays out of what it reads back. */
        content: m.role === 'assistant' && typeof m.content === 'string' ? withoutRetypedCode(m.content) : m.content,
        images: m.images
      }))
    )
  )
  // Directly behind the latest user turn, so everything before it stays cached.
  //
  // Moving it in front of the conversation instead looks like it should be
  // cheaper — it would stop sliding one message further along each turn, and so
  // stop the previous answer landing after the point where the cache diverges.
  // Measured over a three-turn conversation, it makes no difference at all:
  // 0.92s and 0.94s of prefill on turns two and three where it is, against
  // 0.90s and 0.87s in front. Not worth the re-prefill it would cost each time
  // a chat is named.
  messages.splice(Math.max(0, messages.length - 1), 0, { role: 'system', content: facts })
  return messages
}
