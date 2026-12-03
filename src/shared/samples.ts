/**
 * Samples: examples saved for a skill, given to it every time it runs.
 *
 * "allow me to give samples to the ai for grading". A marker who has never
 * seen what an A looks like at this level grades by guesswork, and a model
 * is that marker every time. With two or three marked pieces - "this got
 * an A*", "this got a C, the comments were about evidence" - it has the
 * standard in front of it, the way a teacher has the exam board's examples.
 *
 * Not only for /grade. A sample is kept for a skill by name, so the same
 * thing gives /humanize a few paragraphs the person really wrote, which is
 * the strongest thing there is for writing that sounds like them, and gives
 * a user's own skill whatever "an example of a good one" means to it.
 *
 *   /sample grade A*, AQA English Lit        + the essay attached or pasted
 *   /sample humanize my own writing           + a few paragraphs of theirs
 *   /samples                                  lists them all
 *   /samples grade                            lists the ones for /grade
 *   /samples remove grade 2 · clear grade     takes them away
 *
 * Kept by the main process in samples.json (main/samples.ts). Pure here, so
 * the checks can drive the choosing and the cutting with strings.
 */

export interface Sample {
  id: string
  /** The skill it is for, by name: "grade". */
  skill: string
  /** What they said about it: "A*, AQA English Lit, Macbeth essay". */
  note: string
  /** The words of it, cut to SAMPLE_KEEP_CHARS. */
  text: string
  /** The file it came from, when it came from one. */
  name?: string
  createdAt: number
}

/** Kept of one sample. An essay is ten to twenty thousand characters. */
export const SAMPLE_KEEP_CHARS = 24_000

/** Kept for one skill; the oldest goes past this. */
export const MAX_SAMPLES_PER_SKILL = 30

/**
 * How much of the samples goes with a run, all of them together.
 *
 * The window is 32k tokens and the instructions are a third of it, so the
 * samples get about two thousand tokens: three samples of 2,600 characters,
 * or one long one. The piece being worked on has to fit as well.
 */
export const SAMPLES_PROMPT_CHARS = 8_000

/** Of any one sample, so a single long one does not take the whole budget. */
export const SAMPLE_PROMPT_CHARS = 4_000

/** At most this many with one run. */
export const SAMPLES_PER_RUN = 3

const LF = String.fromCharCode(10)

/** The words of a sample's note and text that say what it is about. */
function words(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-z][a-z0-9*+'-]{2,}/g) ?? []).filter(
      (w) => !/^(the|and|for|with|this|that|was|are|from|have|has|but|not|you|your|they|their|what|which|about|into|than|then|its|it's|our|out|all|can|one|got|get)$/.test(w)
    )
  )
}

/**
 * The samples to send with a run of `skill` on `args`.
 *
 * The ones most like what is being worked on first - a Macbeth essay is
 * marked against the English samples, not the physics lab report - and then
 * the newest. Every one that fits, up to SAMPLES_PER_RUN, so a person who
 * saved an A and a C gets both: the range is the point.
 */
export function pickSamples(all: readonly Sample[], skill: string, args: string): Sample[] {
  const mine = all.filter((s) => s.skill === skill)
  if (!mine.length) return []
  const want = words(args.slice(0, 6000))
  const score = (s: Sample): number => {
    const have = words(`${s.note} ${s.name ?? ''} ${s.text.slice(0, 3000)}`)
    let n = 0
    for (const w of want) if (have.has(w)) n++
    return n
  }
  return [...mine]
    .map((s) => ({ s, n: score(s) }))
    .sort((a, b) => b.n - a.n || b.s.createdAt - a.s.createdAt)
    .slice(0, SAMPLES_PER_RUN)
    .map((x) => x.s)
}

/** A sample's text cut to `max`: the start and the end, which is where a marker's comments are. */
export function cutSample(text: string, max = SAMPLE_PROMPT_CHARS): string {
  const t = text.trim()
  if (t.length <= max) return t
  const tail = Math.floor(max * 0.3)
  const head = max - tail - 40
  return `${t.slice(0, head).trimEnd()}${LF}[… ${t.length - head - tail} characters left out …]${LF}${t.slice(-tail).trimStart()}`
}

/**
 * What goes after the skill's instructions: the samples, each with what they
 * said about it, inside the budget. Empty when there are none.
 */
export function samplesBlock(samples: readonly Sample[], skill: string, they = false): string {
  if (!samples.length) return ''
  const each = Math.min(SAMPLE_PROMPT_CHARS, Math.floor(SAMPLES_PROMPT_CHARS / samples.length))
  return [
    `<samples skill="${skill}">`,
    `${they ? 'Samples they saved' : 'Samples I saved'} for /${skill}, with what ${they ? 'they' : 'I'} said about each. They are the standard to work to - for`,
    'marking, what each grade looks like at this level; for writing, the voice to match. Do not mark, rewrite',
    'or quote them back; use them.',
    ...samples.flatMap((s, i) => [
      '',
      `Sample ${i + 1}${s.note ? ` — ${s.note}` : ''}${s.name ? ` (${s.name})` : ''}:`,
      '"""',
      cutSample(s.text, each),
      '"""'
    ]),
    '</samples>'
  ].join(LF)
}

/** One line per sample, numbered for /samples remove. */
export function sampleList(all: readonly Sample[], skill?: string): string[] {
  const mine = skill ? all.filter((s) => s.skill === skill) : all
  const bySkill = new Map<string, Sample[]>()
  for (const s of mine) bySkill.set(s.skill, [...(bySkill.get(s.skill) ?? []), s])
  const out: string[] = []
  for (const [name, list] of bySkill) {
    out.push(`**/${name}**`)
    list.forEach((s, i) => {
      const what = s.note || s.name || s.text.replace(/\s+/g, ' ').slice(0, 50)
      out.push(`${i + 1}. ${what} · ${Math.round(s.text.length / 100) / 10}k characters`)
    })
  }
  return out
}

/**
 * `/sample grade A*, English` read apart: the skill, the note on the first
 * line, and anything written under it as the sample itself.
 */
export function readSampleArg(arg: string): { skill: string; note: string; body: string } {
  const text = (arg ?? '').replace(/\r\n/g, LF).trim()
  const nl = text.indexOf(LF)
  const first = nl < 0 ? text : text.slice(0, nl)
  const body = nl < 0 ? '' : text.slice(nl + 1).trim()
  const m = /^\/?([a-z0-9][a-z0-9-]*)\s*[:,-]?\s*([\s\S]*)$/i.exec(first.trim())
  if (!m) return { skill: '', note: '', body }
  /* "/sample grade A*: the essay text..." on one line: a long note is the sample. */
  const note = m[2].trim()
  if (!body && note.length > 200) {
    const split = /^(.{1,80}?)[:\n]\s*([\s\S]{150,})$/.exec(note)
    if (split) return { skill: m[1].toLowerCase(), note: split[1].trim(), body: split[2].trim() }
    return { skill: m[1].toLowerCase(), note: '', body: note }
  }
  return { skill: m[1].toLowerCase(), note: note.slice(0, 200), body }
}
