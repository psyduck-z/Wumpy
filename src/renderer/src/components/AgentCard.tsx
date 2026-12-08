import { useEffect, useRef, useState } from 'react'
import type { AgentWork } from '@shared/types'
import { agentAsks, monitorAsks } from '@shared/agents'
import { agentFor, monitorFor, useAgentState } from '../agentstate'
import { KindMark } from './KindMark'

/**
 * A background agent, in the answer that started it: what it is doing, the
 * steps it took, and its report once there is one.
 *
 * Nothing to approve: it runs only what the approval mode would run without
 * a click. Stop is there for an agent that is not worth its minute.
 */
const BT = String.fromCharCode(96).repeat(3)

function since(from: number, to: number): string {
  const s = Math.max(0, Math.round((to - from) / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const STATUS: Record<string, string> = {
  queued: 'waiting for a key',
  working: 'working',
  reviewing: 'being reviewed',
  done: 'done',
  failed: 'failed',
  stopped: 'stopped'
}

export function AgentCard({
  body,
  messageId,
  complete
}: {
  body: string
  messageId: string
  complete: boolean
}): React.JSX.Element {
  const ask = agentAsks(`${BT}wumpy-agent\n${body}${BT}`)[0]
  const { agents } = useAgentState()
  const agent = ask ? agentFor(agents, messageId, ask.title) : undefined
  const [open, setOpen] = useState<'none' | 'brief' | 'report' | 'work'>('none')
  const live = agent && (agent.status === 'queued' || agent.status === 'working' || agent.status === 'reviewing')

  /* The clock ticks while it works, and only then. */
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live])

  const title = ask?.title ?? body.split('\n')[0].replace(/^#+\s*/, '')
  /*
   * Named after the file it works on, not its place in the chat: the agent
   * that built pacman.html and the one that restyled it are both
   * "pacman.html", where they were "Agent 1" and "Agent 2" - and the user
   * asked why the same job had changed hands.
   */
  const name = agent?.thing ?? 'Agent'
  const again =
    agent?.thing &&
    agents.some((a) => a.chatId === agent.chatId && a.id !== agent.id && a.thing === agent.thing && a.startedAt < agent.startedAt)
  return (
    <div data-family="runs" className={`cmd agent-card ${agent?.status === 'failed' ? 'is-failed' : ''}`}>
      <div className="cmd-head">
        <KindMark kind="run" />
        <span className="cmd-shell">{name}</span>
        <span className={`cmd-status ${agent?.status === 'done' ? 'is-ok' : agent?.status === 'failed' ? 'is-failed' : ''}`}>
          {agent
            ? `${STATUS[agent.status]}${agent.review ? ` · ${agent.review}` : ''} · ${since(agent.startedAt, agent.endedAt ?? now)}`
            : complete
              ? 'not running'
              : 'still writing…'}
        </span>
        <span className="spacer" />
        {live && (
          <button type="button" className="cmd-skip" onClick={() => void window.wumpy.agents.stop(agent.id)}>
            Stop
          </button>
        )}
      </div>
      <p className="cmd-reason">
        {title}
        {again ? ' - carries on from the last one' : ''}
      </p>
      {/* One line while it works: what it is doing changes every few seconds,
          and a line that wrapped to two and back made the card jump each time. */}
      {agent && live && (
        <p className="agent-doing is-live" title={agent.doing}>
          {agent.doing}
        </p>
      )}
      {agent && agent.status === 'failed' && <p className="agent-doing">{agent.doing}</p>}
      {agent && agent.steps.length > 0 && (
        <ol className="agent-steps">
          {agent.steps.map((s, i) => (
            <li key={i} className={s.ok ? '' : 'is-refused'}>
              {s.kind === 'page' || s.kind === 'code' ? (
                s.what
              ) : (
                <>
                  {s.kind === 'run' ? 'ran' : 'searched'} <code>{s.what}</code>
                  {s.ok ? '' : ' - not run or failed'}
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="agent-toggles">
        {agent && (
          <button type="button" className="cmd-toggle" onClick={() => setOpen(open === 'work' ? 'none' : 'work')}>
            {open === 'work' ? 'Hide its work' : 'Show its work'}
          </button>
        )}
        <button type="button" className="cmd-toggle" onClick={() => setOpen(open === 'brief' ? 'none' : 'brief')}>
          {open === 'brief' ? 'Hide the brief' : 'The brief'}
        </button>
        {agent?.report && (
          <button type="button" className="cmd-toggle" onClick={() => setOpen(open === 'report' ? 'none' : 'report')}>
            {open === 'report' ? 'Hide the report' : 'The report'}
          </button>
        )}
      </div>
      {open === 'work' && agent && <AgentWorkView id={agent.id} />}
      {open === 'brief' && <pre className="cmd-body agent-text">{ask?.brief ?? body}</pre>}
      {open === 'report' && agent?.report && <pre className="cmd-body agent-text">{agent.report}</pre>}
    </div>
  )
}

const WHO: Record<AgentWork['entries'][number]['who'], string> = {
  brief: 'Its brief',
  agent: 'It wrote',
  wumpy: 'Wumpy told it'
}

/**
 * "I kind of want to see what the background agent's doing. You can click
 * expand": its whole conversation - each reply, each command's output and
 * test result Wumpy gave back - and the reply it is writing, word by word.
 * Asked for every second while open and the agent works; once when it is done.
 */
function AgentWorkView({ id }: { id: string }): React.JSX.Element {
  const [work, setWork] = useState<AgentWork | null>(null)
  const box = useRef<HTMLDivElement>(null)
  /* Kept at the bottom while it is there, so the newest words stay in sight; left alone once scrolled up to read. */
  const pinned = useRef(true)
  useEffect(() => {
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = async (): Promise<void> => {
      const w = await window.wumpy.agents.work(id).catch(() => null)
      if (gone) return
      setWork(w)
      if (w?.live) timer = setTimeout(() => void look(), 1000)
    }
    void look()
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [id])
  useEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [work])
  if (!work) return <pre className="cmd-body agent-text">Loading…</pre>
  return (
    <div
      ref={box}
      className="cmd-body agent-text agent-work"
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
    >
      {work.entries.map((e, i) => (
        <div key={i} className={`agent-work-entry is-${e.who}`}>
          <div className="agent-work-who">{WHO[e.who]}</div>
          <pre>{e.text}</pre>
        </div>
      ))}
      {work.writing && (
        <div className="agent-work-entry is-agent is-live">
          <div className="agent-work-who">Writing now…</div>
          <pre>{work.writing}</pre>
        </div>
      )}
      {work.live && !work.writing && <div className="agent-work-who">Working…</div>}
    </div>
  )
}

/** A monitor: which agents it waits on, and the note the chat left itself. */
export function MonitorCard({ body, messageId }: { body: string; messageId: string }): React.JSX.Element {
  const ask = monitorAsks(`${BT}wumpy-monitor\n${body}${BT}`)[0]
  const { monitors, agents } = useAgentState()
  const monitor = ask ? monitorFor(monitors, messageId, ask.note) : undefined
  /* By the names their cards show: the cards no longer carry numbers. */
  const watched = monitor ? agents.filter((a) => a.chatId === monitor.chatId && monitor.agents.includes(a.number)) : []
  const named = watched.map((a) => a.thing).filter((t): t is string => Boolean(t))
  const which =
    watched.length && named.length === watched.length
      ? [...new Set(named)].join(', ')
      : watched.length === 1
        ? 'its agent'
        : watched.length
          ? `its ${watched.length} agents`
          : 'its agents'
  return (
    <div className="agent-monitor">
      <span className="agent-monitor-mark" aria-hidden="true" />
      <span>
        {monitor?.fired ? 'Woke the chat: ' : `Watching ${which} - when ${ask?.when === 'each' ? 'each is' : 'all are'} done: `}
        {ask?.note || 'report back'}
      </span>
    </div>
  )
}
