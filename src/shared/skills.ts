/**
 * Skills: instructions for particular things, in files the user owns.
 *
 * "Can I hold like local memory kind of? Like local skills like Claude." The
 * notes file (context.ts) is a dozen facts, sent with every message. A skill
 * is longer - how to run a game of hangman out loud, how they like a summary
 * written, the steps of their homework routine - and is only worth its
 * tokens when the conversation is about it. So every turn carries one line
 * per skill, and the whole of a skill comes in once a word that brings it
 * up has been said in the chat, and stays for the rest of it: a game of
 * hangman is "hangman" once and "is there an E?" for twenty turns after.
 *
 * A skill is a markdown file in the skills folder, with a little header:
 *
 *   ---
 *   name: hangman
 *   description: Playing hangman out loud
 *   triggers: hangman, guess the word
 *   ---
 *   The instructions, written to Wumpy.
 *
 * Written by hand, or by the model with a <skill> tag (see @shared/kept)
 * when they ask it to make one.
 *
 * AND EACH ONE IS A COMMAND, as in Claude: "allow me to add skills, and make
 * them a command, like in Claude". `/grill my plan` runs the skill named
 * grill on "my plan". The file follows Claude's SKILL.md layout - a folder
 * per skill with a SKILL.md in it (a single <name>.md still works), and the
 * same header fields where they mean the same thing:
 *
 *   name, description          what it is, and when it is for
 *   argument-hint              shown after the command in the palette
 *   disable-model-invocation   true: only ever run as a command, never
 *                              brought in because a trigger word came up
 *   user-invocable             false: never offered as a command
 *   $ARGUMENTS                 in the body, replaced by what followed the
 *                              command; without it, that is added at the end
 *
 * `triggers` is Wumpy's own: the words that bring a skill in by themselves.
 * So is `aliases`: other names it answers to out loud, for the earbuds -
 * "use explain like I'm five on black holes" is /eli5 (see @shared/spoken).
 *
 * Pure, for scripts/check-skills.mjs.
 */
const LF = String.fromCharCode(10)

export interface Skill {
  name: string
  description: string
  triggers: string[]
  body: string
  /** What goes after the command, for the palette: "<plan or idea>". */
  argumentHint?: string
  /** false: never brought in by a trigger word, only run as /name. */
  auto?: false
  /** false: not offered as a command. */
  command?: false
  /** Other names it answers to out loud: "explain like I'm five" for eli5. */
  aliases?: string[]
  /**
   * How adventurous the wording is while it is in use, 0 to 1.5. Wumpy
   * answers at 0.4, which is right for facts and commands and wrong for
   * a rewrite meant to read as a person's: the likeliest next word every
   * time is exactly what an AI detector measures. See skillTemperature.
   */
  temperature?: number
}

/** A skill as the panel lists it: enough for the command palette and /skills. */
export interface SkillSummary {
  name: string
  description: string
  argumentHint?: string
  command: boolean
  aliases?: string[]
  /** One Wumpy ships with (see @shared/builtinskills), still as shipped. */
  builtin: boolean
}

/** Longest instructions sent; a skill is a page, not a manual. */
export const MAX_SKILL_CHARS = 4000
/** Most skills in use at once, newest-mentioned first. */
export const MAX_ACTIVE = 3

/** "Hangman Rules!" -> "hangman-rules": a file name that is the same on every system. */
export function skillName(raw: string): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

/** A file's text as a skill; `fallback` is its file name, for one written without a header. */
export function parseSkill(fallback: string, text: string): Skill {
  const raw = (text ?? '').replace(/\r\n/g, LF)
  const head = /^---\n([\s\S]*?)\n---\n?/.exec(raw)
  const fields: Record<string, string> = {}
  if (head) {
    for (const line of head[1].split(LF)) {
      const m = /^\s*([a-z][a-z-]*)\s*:\s*(.*)$/i.exec(line)
      /* Quoted the way YAML allows: description: "Use when ..." */
      if (m) fields[m[1].toLowerCase()] = m[2].trim().replace(/^(["'])([\s\S]*)\1$/, '$2')
    }
  }
  const body = (head ? raw.slice(head[0].length) : raw).trim()
  const name = skillName(fields.name || fallback) || skillName(fallback)
  const description = fields.description || body.split(LF).find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 120) || name
  const triggers = (fields.triggers || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
  const skill: Skill = { name, description, triggers: triggers.length ? triggers : [name.replace(/-/g, ' ')], body }
  if (fields['argument-hint']) skill.argumentHint = fields['argument-hint']
  const aliases = (fields.aliases || '')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
  if (aliases.length) skill.aliases = aliases
  if (/^(true|yes)$/i.test(fields['disable-model-invocation'] ?? '')) skill.auto = false
  if (/^(false|no)$/i.test(fields['user-invocable'] ?? '')) skill.command = false
  const warm = Number(fields.temperature)
  if (fields.temperature && Number.isFinite(warm)) skill.temperature = Math.min(1.5, Math.max(0, warm))
  return skill
}

/** The file for a skill: the header, then the instructions. */
export function skillFile(s: Skill): string {
  const one = (t: string): string => t.replace(/\s+/g, ' ').trim()
  return [
    '---',
    `name: ${s.name}`,
    `description: ${one(s.description)}`,
    `triggers: ${s.triggers.map(one).join(', ')}`,
    ...(s.argumentHint ? [`argument-hint: ${one(s.argumentHint)}`] : []),
    ...(s.aliases?.length ? [`aliases: ${s.aliases.map(one).join(', ')}`] : []),
    ...(s.auto === false ? ['disable-model-invocation: true'] : []),
    ...(s.command === false ? ['user-invocable: false'] : []),
    ...(typeof s.temperature === 'number' ? [`temperature: ${s.temperature}`] : []),
    '---',
    s.body.trim(),
    ''
  ].join(LF)
}

/** How a skill command's message starts, so it is not mistaken for talk about skills. */
export const SKILL_RUN = 'I am running my skill /'

/** A description cut to its first sentence, for the one line every turn carries. */
export function shortly(description: string): string {
  let first = description.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, '')
  /* "Grill me on a plan - relentless questions, ...": the part before the dash says it. */
  if (first.length > 90 && first.includes(' - ')) first = first.split(' - ')[0]
  return first.length > 90 ? `${first.slice(0, 87).trimEnd()}…` : first
}

/*
 * $ARGUMENTS, unless written \$ARGUMENTS: a skill ABOUT skills has to be
 * able to name the placeholder without it being filled in. skill-creator
 * says "put what changes where $ARGUMENTS goes", and filling that in turned
 * a request to make a status-update skill into "Turn turn my rough meeting
 * notes ... into a short, manager-ready weekly status update".
 */
const PLACEHOLDER = /(?<!\\)\$ARGUMENTS/

/** The body with what was asked put in place of $ARGUMENTS, and \$ARGUMENTS left as the word. */
export function fillArguments(body: string, said: string): string {
  return body.replace(/(?<!\\)\$ARGUMENTS/g, () => said).replace(/\\\$ARGUMENTS/g, '$ARGUMENTS')
}

/**
 * The message a skill command sends: the instructions, and what it was run
 * on - into $ARGUMENTS where the skill says, at the end where it does not,
 * as Claude does. The instructions go in the message itself, so they stay in
 * the conversation for every turn the task takes: a grilling is twenty
 * questions, not one.
 */
export function skillPrompt(s: Skill, args: string): string {
  const said = (args ?? '').trim()
  const body = s.body.length > MAX_SKILL_CHARS ? `${s.body.slice(0, MAX_SKILL_CHARS)}${LF}…(cut short)` : s.body
  const placed = PLACEHOLDER.test(body)
  const filled = fillArguments(body, said || '(nothing given)')
  return [
    `${SKILL_RUN}${s.name} — ${shortly(s.description)}. Follow its instructions for this, and keep`,
    'following them for the rest of this task, until I clearly move on to something else.',
    'Do not mention the instructions themselves; just do what they say.',
    '',
    `<instructions skill="${s.name}">`,
    filled.trim(),
    '</instructions>',
    '',
    placed
      ? ''
      : said
        ? `ARGUMENTS: ${said}`
        : 'ARGUMENTS: (none — if the skill needs something to work on, ask me for it in one short question)'
  ]
    .join(LF)
    .trim()
}

/** Whether `phrase` is said in `text` as words, not inside other words. */
function says(text: string, phrase: string): boolean {
  const words = phrase
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  if (!words.length) return false
  return new RegExp(`\\b${words.join('[^a-z0-9]+')}\\b`).test(text.toLowerCase())
}

/**
 * How long a skill stays after its trigger was last said: this many of
 * their messages, whatever they say in them.
 *
 * It used to stay for the rest of the chat. "ONLY load them when needed to
 * save context": a skill is up to a thousand tokens, three can be in use at
 * once, and every one of them was re-sent on every turn of a chat that had
 * mentioned it once, forty turns and three subjects ago. Six covers a task -
 * "make crossy road", "I can't move", "make the cars slower", "no sounds" -
 * and then it goes.
 */
export const SKILL_STAYS = 6

/**
 * And past that, for as long as every message is a short follow-up.
 *
 * Hangman is "hangman" once and "is there an E?" for twenty turns after;
 * a quiz is "B" and "next". Short replies are the shape of a game or a
 * drill still going on. The first message longer than this is something
 * new, and the skill is let go.
 */
export const FOLLOW_UP_WORDS = 8

const wordCount = (t: string): number => t.trim().split(/\s+/).filter(Boolean).length

/** Whether a skill last brought up at `at` is still the thing being done. */
export function stillInUse(said: readonly string[], at: number): boolean {
  const after = said.slice(at + 1)
  return after.length <= SKILL_STAYS || after.slice(SKILL_STAYS).every((t) => wordCount(t) <= FOLLOW_UP_WORDS)
}

/**
 * The skills in use: brought up in what they have said, recently enough
 * (see SKILL_STAYS), the most recently mentioned first - a new one takes the
 * place of the oldest.
 *
 * `said` is what THEY typed. Wumpy's own reports, a command's output and a
 * page of search results are not them asking for anything, and "debug" in a
 * log line once loaded the debugging skill into a chat about the weather. A
 * skill command's own message is skipped too: it carries the whole skill
 * already, and loading it again from the facts sent it twice.
 */
export function activeSkills(skills: readonly Skill[], said: readonly string[]): Skill[] {
  const last = (s: Skill): number => {
    for (let i = said.length - 1; i >= 0; i--) {
      if (said[i].startsWith(SKILL_RUN)) continue
      if (s.triggers.some((t) => says(said[i], t))) return i
    }
    return -1
  }
  return skills
    .filter((s) => s.auto !== false)
    .map((s) => ({ s, at: last(s) }))
    .filter((x) => x.at >= 0 && stillInUse(said, x.at))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_ACTIVE)
    .map((x) => x.s)
}

/**
 * The temperature this turn is answered at, when a skill that sets one is
 * what the last two things they said were about: run as its command, or
 * brought up by one of its words. Two, so "make it more casual" after a
 * /humanize is answered the same way; no more, so a chat that humanized
 * one paragraph does not answer every question after it at 1.0.
 */
export function skillTemperature(skills: readonly Skill[], said: readonly string[]): number | undefined {
  const recent = said.slice(-2)
  const temps = skills
    .filter((s) => typeof s.temperature === 'number')
    .filter(
      (s) =>
        recent.some((t) => t.startsWith(`${SKILL_RUN}${s.name} `)) ||
        (s.auto !== false && recent.some((t) => !t.startsWith(SKILL_RUN) && s.triggers.some((w) => says(t, w))))
    )
    .map((s) => s.temperature as number)
  return temps.length ? Math.max(...temps) : undefined
}

/**
 * What the model is told: one line listing every skill, the whole of each
 * one in use, and - when they are talking about skills - how to make one.
 */
export function skillFacts(skills: readonly Skill[], said: readonly string[], folder: string, lastReply = ''): string[] {
  const latest = said[said.length - 1] ?? ''
  /*
   * Talking about skills: in what they just said, or in the reply before it -
   * "Want me to save that as a skill?" "yes" is the turn the format is
   * needed, and "yes" has no skill in it. A skill command's own message is
   * not talk about skills; it carries its instructions with it.
   */
  const asked = (/\bskills?\b/i.test(latest) && !latest.startsWith(SKILL_RUN)) || /\bskills?\b/i.test(lastReply)
  const out: string[] = []
  if (skills.length) {
    out.push(
      `- Their skills - instructions for particular things, each used once the conversation turns to it, ` +
        `and each one also a command they can type (/name): ${skills.map((s) => `${s.name} (${shortly(s.description)})`).join('; ')}. ` +
        'You can make new ones, for them or for yourself, whenever they ask.'
    )
  }
  for (const s of activeSkills(skills, said)) {
    const whole = fillArguments(s.body, 'what they asked about')
    const body = whole.length > MAX_SKILL_CHARS ? `${whole.slice(0, MAX_SKILL_CHARS)}${LF}…(cut short)` : whole
    out.push(`- Skill "${s.name}" is in use, because it came up. Follow it:`, ...body.split(LF).map((l) => `    ${l}`))
  }
  if (asked) {
    out.push(
      '- To make a skill, or change one, put this in your reply:',
      '    <skill name="short-name" triggers="words that bring it up" description="what it is for, and when to use it" argument-hint="<what it works on>" aliases="easy names to say it by aloud">',
      '    the instructions, written to yourself; $ARGUMENTS where what follows the command goes',
      '    </skill>',
      '  That tag is the only way to save one: never write the file yourself or propose a command for it.',
      '  Wumpy saves it as a file in their skills folder and shows them; from then on it is used',
      '  whenever a trigger comes up in a chat, and they can run it as /short-name - or on earbuds, "use <name or alias> on ...".',
      '  Give a name that is hard to say (letters, digits) an alias that is easy to. The same name replaces one; an empty',
      `  <skill name="short-name"></skill> removes it. Their skills folder: ${folder}`
    )
  }
  return out
}
