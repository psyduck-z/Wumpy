/**
 * Reminders: "remind me in 20 minutes to check the oven".
 *
 * Read here, in plain code, rather than by the model: a reminder is a time
 * and a few words, and getting the time wrong is the one failure that makes
 * the feature worse than useless. A parse that is not sure says so (null) and
 * the line goes to the model as an ordinary message.
 *
 * Kept by the main process (main/reminders.ts), so one set at night still
 * fires when the panel is closed, and one missed while Wumpy was not running
 * fires, marked as late, when it next starts.
 */

export interface Reminder {
  id: string
  /** When, in ms since the epoch. */
  at: number
  /** What to remind them of: "check the oven". */
  text: string
  createdAt: number
}

/** The longest a reminder may be set ahead: a year. */
export const MAX_AHEAD_MS = 366 * 24 * 3600 * 1000
/** Kept at most, so a runaway loop cannot fill the disk. */
export const MAX_REMINDERS = 200

const UNIT_MS: Record<string, number> = {
  s: 1000,
  sec: 1000,
  secs: 1000,
  second: 1000,
  seconds: 1000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
  'a couple of': 2,
  'a couple': 2,
  'a few': 3
}

const UNIT = '(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?)'
/* A number may touch its unit ("20m"); a word may not ("a m" is not a minute). */
const AMOUNT =
  '(?:(\\d+(?:\\.\\d+)?)\\s*|(a couple of|a couple|a few|forty-five|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|ninety)\\s+)'

function amount(digits: string | undefined, word: string | undefined): number {
  if (digits) return Number(digits)
  return NUMBER_WORDS[(word ?? '').toLowerCase()] ?? NaN
}

/** "in 20 minutes", "in an hour and a half", "in 1h30m", "20m" (only at the start). */
function readDuration(text: string): { ms: number; match: string } | null {
  const half = /\bin\s+(half an hour|a half hour|half a minute)\b/i.exec(text)
  if (half) return { ms: /minute/i.test(half[1]) ? 30_000 : 1_800_000, match: half[0] }
  const chain = new RegExp(
    `(?:^|\\b)(?<lead>in\\s+|after\\s+)?(?<chain>(?:${AMOUNT}${UNIT}(?=\\d|\\b)(?:\\s*(?:and|,)(?!\\s*a half)\\s*|\\s*)?)+)(?<half>and a half\\b)?`,
    'gi'
  )
  for (const m of text.matchAll(chain)) {
    /* Without "in" a bare "20m" only counts at the very start: "/remind 20m
       tea". "call mum about the 3 days off" is not a duration. */
    if (!m.groups?.lead && (m.index ?? 0) > 0) continue
    let ms = 0
    let lastUnit = 0
    for (const p of (m.groups?.chain ?? '').matchAll(new RegExp(`${AMOUNT}${UNIT}(?=\\d|\\b)`, 'gi'))) {
      const n = amount(p[1], p[2])
      const u = UNIT_MS[p[3].toLowerCase()]
      if (!Number.isFinite(n) || !u) {
        ms = 0
        break
      }
      ms += n * u
      lastUnit = u
    }
    if (m.groups?.half) ms += lastUnit / 2
    if (ms > 0) return { ms, match: m[0] }
  }
  return null
}

/** "at 5pm", "at 5:30", "at 17:30", "at noon", "tomorrow at 9", "tonight at 8", "tomorrow". */
function readClock(text: string, now: Date): { at: number; match: string } | null {
  const re =
    /\b(?:(tomorrow|tonight|this evening|this afternoon|this morning)\s+)?(?:at|by|@)\s+(noon|midday|midnight|(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?)(?:\s+(tomorrow|tonight))?\b|\b(tomorrow)(?:\s+morning)?\b/i
  const m = re.exec(text)
  if (!m) return null
  const day = (m[1] || m[6] || m[7] || '').toLowerCase()
  let hour: number
  let minute = 0
  let meridiem = ''
  if (m[7] && !m[2]) {
    hour = 9
  } else if (/^(noon|midday)$/i.test(m[2])) {
    hour = 12
  } else if (/^midnight$/i.test(m[2])) {
    hour = 0
  } else {
    hour = Number(m[3])
    minute = m[4] ? Number(m[4]) : 0
    meridiem = (m[5] ?? '').replace(/\./g, '').toLowerCase()
    if (hour > 23 || minute > 59) return null
    if (meridiem && (hour < 1 || hour > 12)) return null
    if (meridiem === 'pm' && hour < 12) hour += 12
    if (meridiem === 'am' && hour === 12) hour = 0
  }
  const evening = /tonight|evening|afternoon/.test(day)
  if (!meridiem && evening && hour < 12) hour += 12
  /* "at 3" is three in the afternoon: nobody sets a reminder for 3 am
     without saying so. Up to 7; "at 8" or "at 11" can be either. */
  else if (!meridiem && !m[4] && day !== 'this morning' && hour >= 1 && hour <= 7) hour += 12

  const at = new Date(now)
  at.setSeconds(0, 0)
  at.setHours(hour, minute)
  if (day === 'tomorrow') {
    at.setDate(at.getDate() + 1)
  } else if (at.getTime() <= now.getTime()) {
    /* "at 5" at four in the afternoon is five this evening, not tomorrow
       morning: an hour with no am or pm is the next one of the two. */
    if (!meridiem && hour < 12 && at.getTime() + 12 * 3600_000 > now.getTime()) at.setHours(hour + 12)
    else at.setDate(at.getDate() + 1)
  }
  return { at: at.getTime(), match: m[0] }
}

/** What is left once the time is taken out: "to check the oven" -> "check the oven". */
function tidyWhat(rest: string): string {
  return rest
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;.-]+|[\s,;:-]+$/g, '')
    .replace(/^(?:to|that|about|of|for)\s+/i, '')
    .replace(/^(?:i\s+(?:need|have|want)\s+to|i\s+should)\s+/i, '')
    .replace(/[\s.!]+$/, '')
    .trim()
}

/**
 * The time and the thing in a reminder request, with "remind me" already
 * taken off the front (or never there, for `/remind`). Null when no time can
 * be read, or nothing is left to be reminded of.
 */
export function parseReminder(body: string, now = new Date()): { at: number; text: string } | null {
  const text = body.trim()
  if (!text) return null
  const clock = readClock(text, now)
  const span = clock ? null : readDuration(text)
  const found = clock ?? (span ? { at: now.getTime() + span.ms, match: span.match } : null)
  if (!found) return null
  if (found.at <= now.getTime() || found.at - now.getTime() > MAX_AHEAD_MS) return null
  const what = tidyWhat(text.replace(found.match, ' '))
  if (!what) return null
  return { at: found.at, text: what }
}

/**
 * "remind me in 20 minutes to check the oven", "hey wumpy, can you remind me
 * to call mum at 6": the part after "remind me", or null when the line is not
 * asking for a reminder.
 */
export function reminderAsk(line: string): string | null {
  const m =
    /^\s*(?:(?:hey|ok|okay)\s+)?(?:wumpy[\s,]+)?(?:please\s+|can you\s+|could you\s+|would you\s+)?(?:please\s+)?remind\s+me\b\s*([\s\S]*?)\s*(?:,?\s*please)?[?.!]?\s*$/i.exec(
      line
    )
  return m ? m[1] : null
}

/** "in 20 min", "at 5:30 pm", "tomorrow at 9:00 am", "on Fri 12 Dec at 9:00 am". */
export function whenLabel(at: number, now = Date.now()): string {
  const d = new Date(at)
  const ms = at - now
  const clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (ms < 60 * 60_000 && ms >= 0) {
    const min = Math.max(1, Math.round(ms / 60_000))
    return `in ${min} min (${clock})`
  }
  const today = new Date(now)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const same = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString()
  if (same(d, today)) return `at ${clock}`
  if (same(d, tomorrow)) return `tomorrow at ${clock}`
  return `on ${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} at ${clock}`
}
