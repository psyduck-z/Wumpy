/**
 * The marks of machine-written prose, found by plain code.
 *
 * "humanizer still writes AI texts": the humanize skill named every one of
 * these and the model wrote half of them back anyway - "It's not just about
 * sharing information; it's about building real connections", with the em
 * dash it was told to drop swapped for a semicolon. A model asked not to do
 * something it does by habit does it about as often as not. So the answer is
 * checked here, after it is written, and anything left is handed back once,
 * by name (see App.tsx checkHumanized). Same idea as a picture being looked
 * at before it is shown (main/images.ts reflect).
 *
 * Every test here is something a careful person rarely writes and a model
 * writes constantly. None is proof on its own; together they are a list of
 * exact sentences to fix, which is what a second pass needs.
 */

export interface Tell {
  /** What it is, in a few words: "em dashes". */
  what: string
  /** Where: the words as written, up to a few. */
  where: string[]
}

const STOCK = [
  'delve',
  'delves',
  'delving',
  'tapestry',
  'testament',
  'realm',
  'landscape',
  'navigate',
  'navigating',
  'leverage',
  'leveraging',
  'robust',
  'seamless',
  'seamlessly',
  'elevate',
  'elevates',
  'unlock',
  'unlocks',
  'foster',
  'fostering',
  'pivotal',
  'crucial',
  'vibrant',
  'cornerstone',
  'empower',
  'empowers',
  'empowering',
  'multifaceted',
  'ever-evolving',
  'fast-paced',
  'game-changer',
  'game changer',
  'harness',
  'harnessing',
  'embark',
  'paramount',
  'plethora',
  'myriad',
  'underscore',
  'underscores',
  'showcase',
  'showcases',
  'streamline',
  'holistic',
  'synergy',
  'transformative',
  'intricate',
  'meticulous',
  'meticulously',
  'invaluable',
  'resonate',
  'resonates',
  'bustling',
  'enhance',
  'enhances',
  'boasts',
  'nestled',
  'in today’s',
  "in today's",
  'pays dividends',
  'pay dividends',
  'more than ever',
  'a testament to',
  'deep dive',
  'ever-changing',
  'cutting-edge',
  'unwavering',
  'make the most of',
  'navigate the complexities'
]

const PADDING = [
  "it's important to note",
  'it’s important to note',
  'it is important to note',
  'it is worth noting',
  "it's worth noting",
  'it’s worth noting',
  'in conclusion',
  'in summary',
  'to sum up',
  'ultimately,',
  'overall,',
  'when it comes to',
  'at the end of the day',
  "let's dive",
  'let’s dive',
  'the key is',
  'the key takeaway',
  'in essence',
  'needless to say',
  'i hope this helps'
]

const LF = String.fromCharCode(10)

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"“‘'(])/)
    .map((s) => s.trim())
    .filter((s) => /[a-z]/i.test(s))
}

function phraseHits(text: string, phrases: readonly string[]): string[] {
  const low = text.toLowerCase()
  const hits: string[] = []
  for (const p of phrases) {
    const at = low.search(new RegExp(`(^|[^a-z])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`))
    if (at >= 0) hits.push(p.replace(/,$/, ''))
  }
  return [...new Set(hits)]
}

/**
 * The tells in `text`, worst first. `original`, when given, is what was
 * rewritten: a stock word that is a name or a term in the original ("Robust
 * Statistics 101") is theirs to keep, so it is not counted.
 */
export function aiTells(text: string, original = ''): Tell[] {
  const body = text.trim()
  if (!body) return []
  const out: Tell[] = []
  const add = (what: string, where: string[]): void => {
    if (where.length) out.push({ what, where: where.slice(0, 8) })
  }

  add('em or en dashes', (body.match(/[^\s]*\s?[—–]\s?[^\s]*/g) ?? []).map((s) => s.trim()))

  add(
    '"not just X, it\'s Y" framing',
    [
      ...body.matchAll(
        /\b(?:(?:it|this|that)(?:'|’)?s|is|are|was|isn(?:'|’)t|aren(?:'|’)t|wasn(?:'|’)t)\s+not\s+(?:just|only|merely|simply)\b[^.!?]{0,90}?[,;:]\s*(?:it|this|that|but|they)\b[^.!?]{0,40}/gi
      ),
      ...body.matchAll(/\bnot (?:just|only|merely) [^.!?,;]{1,60}, but\b[^.!?]{0,40}/gi),
      ...body.matchAll(/\bisn(?:'|’)t (?:just|only|merely|about)\b[^.!?]{0,80}?[.;,]\s*(?:it(?:'|’)s|it is)\b[^.!?]{0,40}/gi),
      /* Turned round: "a life that fits together, not only a finished to-do list". */
      ...body.matchAll(/[^.!?,;]{0,60},\s*not (?:just|only|merely|simply)\b[^.!?]{0,60}/gi),
      /* The same thing split in two: "It is about more than productivity. It is about a balanced life." */
      ...body.matchAll(/\b(?:it|this|that)(?:(?:'|’)s| is) (?:about )?more than\b[^.!?]{0,60}[.;,]\s*(?:it|this|that)(?:(?:'|’)s| is)\b[^.!?]{0,40}/gi)
    ].map((m) => m[0].trim())
  )

  const keep = original.toLowerCase()
  add(
    'stock AI words',
    phraseHits(body, STOCK).filter((w) => !new RegExp(`(^|[^a-z])${w}(?![a-z])`).test(keep) || /^in today|more than ever|pays? dividends/.test(w))
  )
  add('filler phrases', phraseHits(body, PADDING))

  /* Swapped in for the dashes they were told to drop. A person writing a
     casual paragraph almost never uses one. */
  add(
    'semicolons',
    (body.match(/[^\s;]+;\s*[^\s;]+/g) ?? []).filter(() => (original.match(/;/g) ?? []).length === 0)
  )

  /* A question asked only to be answered: "The result? Better work." */
  add(
    'set-up questions',
    [...body.matchAll(/(?:^|[.!]\s+)((?:The|And|So|But|What|Why|How)\b[^.?!]{0,40}\?)\s+[A-Z][^.?!]{0,50}[.!]/g)].map((m) =>
      m[1].trim()
    )
  )

  /* "fast, simple, and powerful" - once is a list; twice is a habit. */
  const triples = [...body.matchAll(/\b[\w’']+(?: [\w’']+){0,2}, [\w’']+(?: [\w’']+){0,2},? and [\w’']+(?: [\w’']+){0,2}/g)].map((m) => m[0])
  if (triples.length >= 2) add('lists of three, again and again', triples)

  /* "Additionally," "Moreover," at the head of a sentence: an essay
     template's joints. People join sentences with "and", "but", "so". */
  add(
    'linking words starting sentences',
    sentences(body)
      .map((x) => /^(Additionally|Moreover|Furthermore|Consequently|Thus|Hence|Notably|Importantly|Conversely|Subsequently|In addition|As a result|On the other hand),/.exec(x)?.[1] ?? '')
      .filter(Boolean)
  )

  /* Every sentence the same size: the metronome. What AI detectors call low
     burstiness, and the thing they weigh most after the words themselves. */
  const ss = sentences(body)
  if (ss.length >= 4) {
    const words = ss.map((s) => s.split(/\s+/).length)
    const mean = words.reduce((a, b) => a + b, 0) / words.length
    const sd = Math.sqrt(words.reduce((a, b) => a + (b - mean) ** 2, 0) / words.length)
    if (mean > 0 && sd / mean < 0.3) add('every sentence about the same length', [`${ss.length} sentences of about ${Math.round(mean)} words`])
    else if (ss.length >= 5 && Math.min(...words) > 7)
      add('no short sentences', [`the shortest of ${ss.length} sentences is ${Math.min(...words)} words`])
  }

  /* A paragraph that ends by summing itself up. */
  add(
    'a tidy moral at the end',
    body
      .split(/\n\s*\n/)
      .map((p) => sentences(p).pop() ?? '')
      .filter((last) => /^(In the end|Ultimately|In short|All in all|At its core|In the long run|That's why|This is why|Because in the end)\b/i.test(last))
  )

  return out
}

/** The rewrite itself: the answer without its closing italic "what changed" line. */
export function rewrittenPart(answer: string): string {
  const lines = answer.trim().split(LF)
  while (lines.length && (/^\s*$/.test(lines[lines.length - 1]) || /^\s*[*_].*[*_]\s*$/.test(lines[lines.length - 1]))) lines.pop()
  return lines.join(LF).trim()
}

/** What the second pass is told: each tell, with the words it was found in. */
export function tellsNote(tells: readonly Tell[]): string {
  return [
    'Wumpy checked your rewrite and it still reads as AI-written. Found:',
    ...tells.map((t) => `- ${t.what}: ${t.where.map((w) => `“${w}”`).join(', ')}`),
    '',
    'Rewrite it again with every one of these gone - restructure the sentence, do not swap one mark',
    'for another (a dash for a semicolon, "not just" for "more than"). For sentence length: make some',
    'sentences two to five words and let others run long. Keep every fact. Same format:',
    'the rewritten text, then one italic line. Do not mention this check.'
  ].join(LF)
}

/**
 * The rewrite in passages for the detector: runs of whole sentences of about
 * forty words or more, since it cannot judge one short sentence on its own
 * and a passage is what can be named and sent back. One passage when the
 * whole thing is short.
 */
export function passages(text: string, words = 40): string[] {
  const out: string[] = []
  let run: string[] = []
  let n = 0
  for (const s of sentences(text)) {
    run.push(s)
    n += s.split(/\s+/).length
    if (n >= words) {
      out.push(run.join(' '))
      run = []
      n = 0
    }
  }
  if (run.length) {
    if (out.length && n < words / 2) out[out.length - 1] += ` ${run.join(' ')}`
    else out.push(run.join(' '))
  }
  return out
}

/** Past this the detector calls it AI-written; under it, a person. */
export const DETECTOR_FLAG = 0.5

export const percent = (p: number): string => `${Math.round(p * 100)}%`

/**
 * What a pass the detector flagged is told: the score, the passages it
 * scores highest, and any tells, with how to write against a detector -
 * which is not a list of words but how predictable each next one is.
 */
export function detectorNote(score: number, worst: ReadonlyArray<{ text: string; score: number }>, tells: readonly Tell[]): string {
  return [
    `Wumpy ran your rewrite through an AI detector and it scores ${percent(score)} likely AI-written.`,
    ...(worst.length
      ? ['The passages it scores highest:', ...worst.map((w) => `- ${percent(w.score)}: “${w.text}”`)]
      : []),
    ...(tells.length ? ['Also still in it:', ...tells.map((t) => `- ${t.what}: ${t.where.map((w) => `“${w}”`).join(', ')}`)] : []),
    '',
    'A detector scores how predictable each next word is. Rewrite the whole thing again, hardest on those',
    'passages: keep the order of the argument, but not their wording or how their sentences are built:',
    '- Say each point the way a person would say it out loud, with the word they would pick, not the most likely one.',
    '- Change sentence shapes: a short blunt one, then a longer one with a "because" or an aside; start one with',
    '  "And", "But" or a time; join two the original kept apart.',
    '- Add nothing that is not true, but be specific where the original allows (a number, a name, an example it has).',
    '- Keep every fact and the register. Same format: the rewritten text, then one italic line. Do not mention this check.'
  ].join(LF)
}
