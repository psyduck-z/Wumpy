import { withoutKept } from '@shared/kept'
import { memo, useEffect, useState, type ReactNode } from 'react'
import type {
  Attachment,
  DesktopResult,
  ChatMessage,
  LinkResult,
  SearchResult,
  ShellKind,
  ShellResult,
  WriteResult,
  WriteTarget
} from '@shared/types'
import type { LinkApproval } from '@shared/links'
import { sizeLabel } from '@shared/attach'
import { inlineCode } from '@shared/notify'
import { foldLabel, foldWorking } from '@shared/working'
import { claimsBeforeRunning, NOT_YET_LINE } from '@shared/finished'
import { Markdown } from './Markdown'
import { AskCard } from './AskCard'
import { useSmoothText } from '../hooks/useSmoothText'
import { copyText } from '../copy'

/**
 * Memoised on purpose.
 *
 * Every arriving token updates the message array, which re-rendered every
 * message in the chat. In a long conversation that is a lot of markdown
 * re-parsing per token, competing with the model for the same cores.
 */
export const Message = memo(function Message({
  message,
  streaming,
  showReasoning,
  smoothText,
  canAutoRun,
  onGrow,
  onRunCommand,
  onCommandResult,
  onAnswer,
  onSearch,
  onSearchResults,
  onCaptureScreen,
  onScreenCaptured,
  onDesktop,
  onDesktopDone,
  onOpenLink,
  onOpenSearch,
  onOpened,
  onWriteFile,
  onCheckWrite,
  onWritten,
  autoWrite,
  linkMode,
  searchEngine,
  onCommand,
  onAppCommand,
  looseFences,
  onEdit
}: {
  message: ChatMessage
  streaming: boolean
  /** When false the scratchpad is collapsed behind a disclosure. */
  showReasoning: boolean
  /** Reveal character by character rather than token by token. */
  smoothText: boolean
  /**
   * Whether a command this message proposes may run unattended. Omitted for
   * messages that were not generated in this session, so reopening a saved chat
   * never re-runs what it contains.
   */
  canAutoRun?: (command: string, messageId: string) => boolean
  /** Called as revealed text grows, so the transcript can stay pinned. */
  onGrow?: () => void
  /** Supplied only when Wumpy may propose commands. */
  onRunCommand?: (command: string, shell: ShellKind, runId?: string) => Promise<ShellResult | null>
  onCommandResult?: (result: ShellResult, unattended: boolean, messageId?: string) => void
  /** Called when the user picks an option from a question the model asked. */
  onAnswer?: (messageId: string, option: string) => void
  /** Supplied when Wumpy may search the web. */
  onWriteFile?: (path: string, content: string) => Promise<WriteResult>
  onCheckWrite?: (path: string, content?: string) => Promise<WriteTarget>
  onWritten?: (result: WriteResult, messageId: string, content?: string) => void
  autoWrite?: boolean
  onCaptureScreen?: () => Promise<Attachment>
  onScreenCaptured?: (shot: Attachment) => void
  onDesktop?: (body: string) => Promise<DesktopResult>
  onDesktopDone?: (result: DesktopResult, after: Attachment | null) => void
  onOpenLink?: (url: string, browser?: string) => Promise<LinkResult>
  onOpenSearch?: (query: string, browser?: string) => Promise<LinkResult>
  onOpened?: (result: LinkResult, messageId: string) => void
  linkMode?: LinkApproval
  searchEngine?: string
  /** Runs one of Wumpy's own commands, when an answer offers one. */
  onCommand?: (command: string) => void
  /** Runs a Wumpy command the model proposed, once approved. See AppCard. */
  onAppCommand?: (command: string) => void
  /** This model writes ```powershell instead of ```wumpy-run. */
  looseFences?: boolean
  onSearch?: (
    query: string
  ) => Promise<{ results: SearchResult[]; provider: string; error?: string }>
  onSearchResults?: (
    query: string,
    results: SearchResult[],
    provider: string,
    error?: string
  ) => void
  /**
   * Their own message, changed and sent again: everything after it goes and
   * the edited one is asked in its place. Only on what they typed.
   */
  onEdit?: (messageId: string, text: string) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(showReasoning)
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const isUser = message.role === 'user'

  /* The model's private note (see @shared/kept) is for the model alone. */
  const visible = isUser ? message.content : withoutKept(message.content)

  const copy = (): void => {
    /* Through the main process: the page's own clipboard needs document focus
       and this panel often does not have it. The badge now follows what
       actually happened rather than the attempt. */
    void copyText(visible).then((ok) => {
      if (!ok) return
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    })
  }

  // Reveal the answer smoothly rather than in the lumps the tokens arrive in.
  const [shown, catchingUp] = useSmoothText(visible, streaming, smoothText)
  const animating = streaming || catchingUp

  // Follow the global preference when it changes, but let a click override it
  // for this message.
  useEffect(() => setOpen(showReasoning), [showReasoning])

  useEffect(() => {
    onGrow?.()
  }, [shown, onGrow])

  // A question Wumpy is asking directly, with no model involved.
  if (message.localAsk) {
    return (
      <div className="msg msg-assistant">
        <AskCard
          groups={[{ question: message.localAsk.question, options: message.localAsk.options }]}
          answered={message.answered ?? null}
          onAnswer={(option) => onAnswer?.(message.id, option)}
          aloud={{
            say: message.localAsk.say,
            spoken: message.localAsk.spoken,
            aliases: message.localAsk.aliases,
            unavailable: message.localAsk.unavailable,
            ranked: message.localAsk.ranked,
            said: message.localAsk.said,
            confirm: message.localAsk.kind === 'confirm'
          }}
          askedAt={message.createdAt}
        />
      </div>
    )
  }

  /*
   * What Wumpy just did, in its own voice.
   *
   * The hand-back it belongs to is sent and not shown, so this is the only
   * line in the transcript for a command that ran - and the only place the
   * repeat count can go. Quieter than a notice: a notice is something the
   * model must act on, this is a receipt.
   */
  if (message.notification) {
    return (
      <div className="msg msg-notice">
        <span className="notice-chip is-receipt">
          <Chip text={message.content} repeat={message.repeat} />
        </span>
      </div>
    )
  }

  // An app-generated fact, e.g. "you can now run commands".
  if (message.notice) {
    return (
      <div className="msg msg-notice">
        <span className={`notice-chip ${message.aside ? 'is-aside' : ''}`}>
          <Chip text={message.content} repeat={message.repeat} />
        </span>
      </div>
    )
  }

  // A compaction summary standing in for earlier turns.
  if (message.summary) {
    return (
      <div className="msg msg-summary">
        <button type="button" className="summary-chip" onClick={() => setOpen((v) => !v)}>
          <span className={`caret-glyph ${open ? 'is-open' : ''}`}>&#9656;</span>
          Compacted {message.summarised ?? 0} earlier message
          {message.summarised === 1 ? '' : 's'}
        </button>
        {open && (
          <div className="summary-body">
            <Markdown text={message.content} />
          </div>
        )}
      </div>
    )
  }

  if (isUser && editing && onEdit) {
    const send = (): void => {
      const text = draft.trim()
      if (!text && !message.images?.length) return
      setEditing(false)
      if (text !== message.content.trim()) onEdit(message.id, text)
    }
    return (
      <div className="msg msg-user is-editing">
        <textarea
          className="msg-edit"
          value={draft}
          autoFocus
          rows={Math.min(10, Math.max(2, draft.split('\n').length))}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.setSelectionRange(draft.length, draft.length)}
          onKeyDown={(e) => {
            /* Their keys while editing: Esc must not also close the panel. */
            e.stopPropagation()
            if (e.key === 'Escape') setEditing(false)
            else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
          aria-label="Edit your message"
        />
        <div className="msg-edit-actions">
          <span>What came after this is replaced.</span>
          <button type="button" className="btn btn-quiet" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="button" className="btn btn-accent" onClick={send}>
            Send
          </button>
        </div>
      </div>
    )
  }

  if (isUser) {
    return (
      <div className="msg msg-user">
        {/* "when i try to copy the prompt i previously gave it" they got the
            answer: the only Copy button was the answer's, and it sat at the
            answer's top-right corner - right under their own message. */}
        {message.content.trim() && (
          <span className="msg-copy msg-copy-user msg-user-tools">
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  setDraft(message.content)
                  setEditing(true)
                }}
                title="Change this and ask again"
              >
                Edit
              </button>
            )}
            <button type="button" onClick={copy} title="Copy what you wrote">
              {copied ? 'Copied' : 'Copy'}
            </button>
          </span>
        )}
        {/* Above the text, the way they were above the box when it was sent.
            A message can be an image and nothing else. */}
        {message.images?.length ? (
          <div className="msg-images">
            {message.images.map((img, i) =>
              img.kind === 'video' ? (
                // Controls, unlike the composer chip: once it is sent this
                // is the record of what was asked, and worth replaying.
                <video key={i} src={img.dataUrl} controls preload="metadata" />
              ) : img.kind === 'audio' ? (
                <audio key={i} src={img.dataUrl} controls preload="metadata" />
              ) : img.kind === 'image' ? (
                <img key={i} src={img.dataUrl} alt={img.name ?? 'Attached image'} />
              ) : (
                /*
                 * A file that went up as characters, or as a line saying it
                 * could not. It is in the record because what was attached is
                 * part of what was asked - and because "why did it answer
                 * about the wrong file" is unanswerable without it.
                 */
                <span
                  key={i}
                  className={`msg-file${img.kind === 'opaque' ? ' is-unread' : ''}`}
                  title={
                    img.kind === 'opaque'
                      ? `${sizeLabel(img.bytes)} — attached, but this format could not be read`
                      : `${(img.chars ?? 0).toLocaleString()} characters${img.truncated ? ', partly sent' : ''}`
                  }
                >
                  {img.name ?? 'attached file'}
                  {img.kind === 'text' && img.truncated ? ' (part)' : ''}
                  {img.kind === 'opaque' ? ' (not read)' : ''}
                </span>
              )
            )}
          </div>
        ) : null}
        {message.content ? <div className="msg-body">{message.content}</div> : null}
        {message.spoken ? (
          <span className="msg-spoken" title="Said through the earbuds">
            <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
              <path
                d="M3 9V8a5 5 0 0 1 10 0v1M3 9h2v4H4a1 1 0 0 1-1-1zM13 9h-2v4h1a1 1 0 0 0 1-1z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            earbuds
          </span>
        ) : null}
      </div>
    )
  }

  const waiting = !shown && !message.error

  return (
    <div className="msg msg-assistant">
      {/* Code blocks could always be copied; the answer around them could not. */}
      {!animating && !message.error && visible.trim() && (
        <button type="button" className="msg-copy" onClick={copy} title="Copy this answer">
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}

      {message.thinking && (
        <div className="thinking">
          <button type="button" onClick={() => setOpen((v) => !v)}>
            <span className={`caret-glyph ${open ? 'is-open' : ''}`}>&#9656;</span>
            {open ? 'Hide' : 'Show'} reasoning
            {streaming && !message.content ? ' · thinking…' : ''}
          </button>
          {open && <pre>{message.thinking}</pre>}
        </div>
      )}

      {/* While streaming, `is-streaming` draws the caret as a pseudo-element on
          the last block so it flows inline after the final character rather than
          dropping onto a line of its own. */}
      {message.error ? (
        <div className="msg-error">{message.error}</div>
      ) : (
        <div className={`msg-body ${animating && !waiting ? 'is-streaming' : ''}`}>
          {/* One <Markdown> per segment, which is one segment unless the
              answer turned into a search. See shared/working.ts. */}
          {foldWorking(shown).map((segment, i) => {
            const body = (
              <Markdown
                text={segment.body}
                complete={!animating}
                canAutoRun={canAutoRun}
                messageId={message.id}
                onRunCommand={onRunCommand}
                onCommandResult={onCommandResult}
                onAnswer={onAnswer ? (option) => onAnswer(message.id, option) : undefined}
                answered={message.answered ?? null}
                askedAt={message.createdAt}
                onSearch={onSearch}
                onSearchResults={onSearchResults}
                onWriteFile={onWriteFile}
                onCheckWrite={onCheckWrite}
                onWritten={onWritten}
                autoWrite={autoWrite}
                onCaptureScreen={onCaptureScreen}
                onScreenCaptured={onScreenCaptured}
                onDesktop={onDesktop}
                onDesktopDone={onDesktopDone}
                onOpenLink={onOpenLink}
                onOpenSearch={onOpenSearch}
                onOpened={onOpened}
                linkMode={linkMode}
                searchEngine={searchEngine}
                onCommand={onCommand}
                onAppCommand={onAppCommand}
                looseFences={looseFences}
              />
            )
            return segment.working ? (
              <Working key={i} lines={segment.lines}>
                {body}
              </Working>
            ) : (
              <div key={i}>{body}</div>
            )
          })}
          {waiting && !message.thinking && (
            <span className="dots" role="status" aria-label="Thinking">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
      )}

      {/* An answer that stopped rather than finished. Said here, under the
          text it belongs to, because everything else about the end of a turn
          is identical either way — the dots go, the runtime prints, and half
          a sentence reads as all there was to say. */}
      {message.cutOff && !message.error && !animating && (
        <div className="msg-cutoff">
          {message.cutOff === 'content_filter'
            ? 'The provider stopped this answer part-way.'
            : /* No output cap any more - the request asks for whatever the
                 window has left - so reaching the end of one means the
                 context is full, which is a different thing to say and a
                 different thing to do about it. */
              'This ran out of room in the context and stopped part-way. ' +
              '`/compact` to make room, then say “carry on”.'}
        </div>
      )}

      {/* A message that proposes a command and then says it worked.
          Reported three times: "it still falsely claims that it's finished
          when it's not ... when it's still running like a code". The words
          after a block are written before the block runs, so the claim is
          false at the moment it appears - and the prompt asking the model
          not to has not been enough. Shown once the message is complete,
          because a sentence half-arrived is not yet a claim. */}
      {!message.error && !animating && message.role === 'assistant' && claimsBeforeRunning(shown) && (
        <div className="msg-cutoff">{NOT_YET_LINE}</div>
      )}
    </div>
  )
})

/**
 * A chip's text, with `a command` set as code and a count on the end.
 *
 * The chips were plain text, so every backtick Wumpy wrote was a backtick on
 * screen - "Ran `x` - succeeded, no output" has been saying that since the
 * day it was added. Not the markdown renderer: that is a react-markdown tree
 * per chip for one span of code inside a 10px line.
 *
 * The count appears only on a repeat, and it is the whole point of the chip
 * being one message rather than six: the same command running four times is
 * one line reading four, not four lines reading one.
 */
function Chip({ text, repeat }: { text: string; repeat?: number }): React.JSX.Element {
  const times = repeat ?? 1
  return (
    <>
      {inlineCode(text).map((part, i) =>
        part.code ? <code key={i}>{part.text}</code> : <span key={i}>{part.text}</span>
      )}
      {times > 1 && (
        <span className="chip-count" title={`This happened ${times} times`}>
          &#215;{times}
        </span>
      )}
    </>
  )
}

/**
 * A run of attempts, behind one line.
 *
 * Asked an analogy question and then an anagram, Wumpy listed out every
 * possibility it could think of and then hit the output cap part-way
 * through the list, so what arrived was the search and not the answer.
 * "At least compact it, saying like searching patterns."
 *
 * Shut by default and shut again each time the run grows, because the
 * point is not to watch it: the summary says how much is behind it, and
 * opening it is a decision rather than the default.
 */
function Working({ lines, children }: { lines: number; children: ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className={`working ${open ? 'is-open' : ''}`}>
      <button type="button" onClick={() => setOpen((v) => !v)}>
        <span className={`caret-glyph ${open ? 'is-open' : ''}`} aria-hidden="true">
          &#9656;
        </span>
        {foldLabel(lines)}
      </button>
      {open && <div className="working-body">{children}</div>}
    </div>
  )
}
