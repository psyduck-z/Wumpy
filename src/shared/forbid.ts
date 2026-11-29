/**
 * What the user told Wumpy NOT to do on their screen, held to.
 *
 * Asked for after it went wrong: "sometimes its terrible at clicking things
 * and doesn't listen to my instruction. I said "don't submit", and it tried
 * to." The instruction was in the conversation, and a desktop sequence is a
 * dozen automatic turns long - each one a report and a screenshot that push
 * the sentence the user typed further up, until the model reads the form,
 * sees a Submit button, and finishes the job it thinks it was given.
 *
 * A prompt rule makes that less likely. It cannot make it impossible, and
 * submitting a form or sending an email is exactly the kind of thing that
 * cannot be taken back. So the prohibition is read out of what the user
 * typed, here, and main refuses a step that would break it before the step
 * runs - the same way it refuses a fourth click at the same spot. The model
 * is told why, and that it should stop and tell them it is ready.
 *
 * Read from the user's own typed messages only: never from the app's
 * reports, notices or the model's replies, which could otherwise forbid or
 * permit things on their behalf. A later message that asks for it ("now
 * submit it", "go ahead and send", or a "yes" to Wumpy asking whether to)
 * lifts it.
 *
 * Pure, for scripts/check-forbid.mjs.
 */

/** One thing they said not to do. */
export interface Order {
  /** Which family of action: see ACTS. */
  act: ActName
  /** Their words, quoted back to them and to the model. */
  said: string
}

export type ActName = 'submit' | 'pay' | 'delete' | 'enter'

interface Act {
  /** The verb as they would say it, in any form ("submit", "submitting", "submitted"). */
  said: RegExp
  /** A control whose name means doing it. */
  control: RegExp
  /** Whether Enter does it. */
  enter: boolean
  /** How it is put to the model. */
  words: string
}

/*
 * Sending and submitting are one family on purpose. "Fill it in, don't
 * submit" said of an email means the Send button, and "don't send it" said
 * of a form means its Submit: either way the user wants to be the one who
 * lets it go.
 */
const ACTS: Record<ActName, Act> = {
  submit: {
    said: /\b(?:submit|send|post|publish|tweet|reply|confirm|finali[sz]e)(?:s|ed|ing|ting|ted)?\b|\bsent\b|\bhit (?:go|send|submit)\b/i,
    control: /\b(?:submit|send|send now|post|publish|tweet|reply|confirm|finish|finali[sz]e|place order)\b/i,
    enter: true,
    words: 'submit or send anything'
  },
  pay: {
    said: /\b(?:pay|paid|paying|buy|bought|buying|purchas(?:e|ed|ing)|order(?:ed|ing)?|check(?:ing)? ?out|book(?:ed|ing)?)\b/i,
    control: /\b(?:pay|pay now|buy|buy now|purchase|place order|order now|checkout|check out|book now|confirm (?:and|&) pay)\b/i,
    enter: false,
    words: 'buy, pay for or order anything'
  },
  delete: {
    said: /\b(?:delet(?:e|ed|ing)|remov(?:e|ed|ing)|trash(?:ed|ing)?|eras(?:e|ed|ing)|discard(?:ed|ing)?)\b/i,
    control: /\b(?:delete|remove|trash|move to trash|bin|erase|discard|clear all|empty trash)\b/i,
    enter: false,
    words: 'delete or discard anything'
  },
  enter: {
    said: /\b(?:press|hit|use|push)(?:ing)? (?:the )?(?:enter|return)(?: key)?\b/i,
    control: /(?!)/,
    enter: true,
    words: 'press Enter'
  }
}

const NAMES = Object.keys(ACTS) as ActName[]

/*
 * The ways of saying "not that", each followed by a little room before the
 * verb: "don't submit", "do not hit send", "don't actually send it",
 * "without submitting", "never press enter", "stop before submitting",
 * "no submitting", "I'll submit it myself", "let me send it".
 */
const NOT =
  /\b(?:don'?t|do not|dont|never|without|stop before|before you|wait before|no|not yet|let me|i'?ll|i will)\s+/gi

/* "don't forget to submit" asks for it. So does "don't hesitate to send". */
const ASKS_ANYWAY = /^(?:forget|hesitate|fail|neglect|be afraid|be shy)\b/i

/* A clause, so "fill it in, then submit" and "don't submit" in one message
   are read as the two separate things they are. */
const CLAUSE = /[.!?;\n]+|,\s*(?:and |but |then )?|\b(?:but|then|and)\b/i

function actsIn(clause: string): ActName[] {
  return NAMES.filter((name) => ACTS[name].said.test(clause))
}

/** Does this clause forbid the act, rather than ask for it? */
function forbids(clause: string, act: ActName): boolean {
  for (const m of clause.matchAll(NOT)) {
    const rest = clause.slice((m.index ?? 0) + m[0].length)
    if (ASKS_ANYWAY.test(rest)) continue
    /* The verb within three words of the negation: "don't actually hit send". */
    const head = rest.split(/\s+/).slice(0, 3).join(' ')
    if (ACTS[act].said.test(head)) return true
  }
  return false
}

/* "now submit it", "go ahead and send", "you can submit", "submit." - an
   instruction to do it, at the start of a clause. A sentence that only
   MENTIONS the verb ("the submit button is greyed out") is not one. */
const DO_IT =
  /^\s*(?:(?:ok(?:ay)?|yes|yeah|yep|right|great|good|perfect|thanks|now|please|go ahead(?: and)?|you can(?: now)?|feel free to|alright|all right|now you can|then|and)[\s,]+)*(?:\w+\s+){0,1}?$/i

function permits(clause: string, act: ActName): boolean {
  const m = ACTS[act].said.exec(clause)
  if (!m) return false
  if (forbids(clause, act)) return false
  const before = clause.slice(0, m.index)
  /* "sent" and "submitted" are reports, not requests. */
  if (/^(?:sent|submitted|posted|published|confirmed|paid|bought|ordered|deleted|removed)$/i.test(m[0])) return false
  return DO_IT.test(before)
}

/* "yes", "do it", "go ahead" - an answer, which means whatever it answers. */
const YES =
  /^\s*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go ahead|go for it|do it|please do|send it|submit it|go|confirm(?:ed)?)\b[\s.!]*(?:please|thanks|thank you)?[\s.!]*$/i

export interface Said {
  role: string
  content: string
  /** The app wrote it: a report, a hand-back. Not the user. */
  automatic?: boolean
  notice?: boolean
}

/** How far back a "don't" is still in force. A dozen of THEIR messages. */
export const ORDERS_REACH = 12

/**
 * The prohibitions still in force, oldest first.
 *
 * Walks the user's typed messages in order: a "don't" adds one, a later
 * request to do the same thing lifts it. A "yes" lifts what the reply just
 * before it asked about, so "It is filled in - shall I submit it?" / "yes"
 * works the way it reads.
 */
export function standingOrders(messages: readonly Said[]): Order[] {
  const typed: Array<{ index: number; m: Said }> = []
  messages.forEach((m, index) => {
    if (m.role === 'user' && !m.automatic && !m.notice && typeof m.content === 'string') typed.push({ index, m })
  })
  const live = new Map<ActName, Order>()
  for (const { index, m } of typed.slice(-ORDERS_REACH)) {
    const text = m.content.slice(0, 4000)
    if (YES.test(text) && live.size) {
      const asked = [...messages.slice(0, index)].reverse().find((p) => p.role === 'assistant')
      for (const act of [...live.keys()]) {
        if (asked && ACTS[act].said.test(asked.content.slice(-600)) && /\?/.test(asked.content.slice(-600))) {
          live.delete(act)
        }
      }
    }
    for (const clause of text.split(CLAUSE)) {
      if (!clause || !clause.trim()) continue
      for (const act of actsIn(clause)) {
        if (forbids(clause, act)) live.set(act, { act, said: quote(clause) })
        else if (permits(clause, act)) live.delete(act)
      }
    }
  }
  return [...live.values()]
}

function quote(clause: string): string {
  const t = clause.trim().replace(/\s+/g, ' ')
  return t.length > 80 ? `${t.slice(0, 77)}…` : t
}

/** What a step amounts to, for judging: its control's name if it has one, and whether it is Enter. */
export interface StepFacts {
  /** The control it presses: a `press` step's name, or the control under a click. */
  presses: string | null
  /** It is the Enter key, with or without modifiers. */
  enter: boolean
}

/** A chord that is Enter: "enter", "ctrl+enter", "Return", "kp_enter". */
export function isEnter(chord: string): boolean {
  return /(?:^|\+)\s*(?:enter|return|kp_?enter)\s*$/i.test(chord.trim())
}

/** The order this step would break, or null. */
export function breaks(facts: StepFacts, orders: readonly Order[]): Order | null {
  for (const order of orders) {
    const act = ACTS[order.act]
    if (facts.enter && act.enter) return order
    if (facts.presses && act.control.test(facts.presses)) return order
  }
  return null
}

/** Why the step did not run, for the report the model reads next. */
export function refusal(step: string, order: Order): string {
  return (
    `"${step}" was not run: the user said "${order.said}", so you must not ${ACTS[order.act].words}. ` +
    'This is their instruction, not a glitch - do not look for another way to do it ' +
    '(another button, Enter, a shortcut). Stop here and tell them it is ready for them to do themselves.'
  )
}

/** The orders as a line for each automatic report, so they stay in front of the model. */
export function ordersLine(orders: readonly Order[]): string {
  if (!orders.length) return ''
  return `STILL IN FORCE - the user said: ${orders.map((o) => `"${o.said}"`).join('; ')}. Do not ${orders
    .map((o) => ACTS[o.act].words)
    .join(', and do not ')}.`
}

/** The control under a point, from the list of named controls and their boxes. */
export function controlAt(
  elements: ReadonlyArray<{ name: string; x: number; y: number; w?: number; h?: number }>,
  x: number,
  y: number
): string | null {
  let best: { name: string; d: number } | null = null
  for (const e of elements) {
    const w = e.w ?? 0
    const h = e.h ?? 0
    const inside = w > 0 && h > 0 && Math.abs(x - e.x) <= w / 2 && Math.abs(y - e.y) <= h / 2
    const d = Math.hypot(x - e.x, y - e.y)
    /* Inside the box, or within a few pixels of a centre when there is no box. */
    if (!inside && !(w === 0 && d <= 12)) continue
    /* The smallest box that holds the point is the control; a form holds a button. */
    const size = inside ? w * h : 0
    if (!best || size < best.d) best = { name: e.name, d: size }
  }
  return best?.name ?? null
}

/** How much of their request each report repeats. */
export const REQUEST_CHARS = 400

/**
 * What they asked for and what they forbade, for the end of every automatic
 * report in a desktop sequence.
 *
 * "And it like forgets quite a lot too." A sequence is a dozen automatic
 * turns, each a report and a screenshot, and after a few of them the one
 * message the user actually typed is far up the conversation - or summarised
 * away by a compaction made in the middle of the run. Repeating it costs a
 * hundred tokens a step; losing it costs the task.
 */
export function taskLines(messages: readonly Said[]): string[] {
  const typed = messages.filter((m) => m.role === 'user' && !m.automatic && !m.notice && typeof m.content === 'string')
  const clip = (t: string): string => {
    const one = t.trim().replace(/\s+/g, ' ')
    return one.length > REQUEST_CHARS ? `${one.slice(0, REQUEST_CHARS - 1)}…` : one
  }
  const last = typed[typed.length - 1]
  /* "yes", "try again", "keep going" is not a task: the one before it is. */
  const short = last ? last.content.trim().split(/\s+/).length <= 4 : false
  const before = short ? typed[typed.length - 2] : undefined
  const orders = ordersLine(standingOrders(messages))
  if (!last && !orders) return []
  return [
    '',
    ...(before ? [`THE TASK, as the user asked it: "${clip(before.content)}"`, `and then they said: "${clip(last!.content)}"`] : []),
    ...(last && !before ? [`THE TASK, as the user asked it: "${clip(last.content)}"`] : []),
    ...(last ? ['Do that and only that, and stop when it is done.'] : []),
    ...(orders ? [orders] : [])
  ]
}
