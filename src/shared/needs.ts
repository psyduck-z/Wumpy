/**
 * Which instructions this turn actually needs.
 *
 * The preamble is 13,341 tokens and every one of them goes out on every
 * request, into a 32,768 budget, on a free tier that is rate-limited per
 * minute whatever else it does or does not count. Measured section by
 * section:
 *
 *   3,834  who Wumpy is and how to answer
 *   3,503  running commands on this machine
 *   3,182  opening pages and apps, and telling an app from a CLI tool
 *   1,546  clicking and typing on the screen
 *     600  when to ask instead of guessing
 *     247  taking a screenshot
 *     243  closing an app properly
 *     175  quota, search, and what Wumpy cannot change
 *
 * "What is my key percentage" needs none of the middle four. It pays for all
 * of them anyway, and then the conversation competes for what is left of the
 * window with the compaction machinery - which exists because the window is
 * full, which it is partly because of this.
 *
 * So the two biggest OPTIONAL sections are sent in full when the turn is
 * about them and reduced to a couple of lines when it is not. Which is a
 * guess, so the guess is made the safe way round:
 *
 *   - the stub always NAMES the capability, so the model can never conclude
 *     it cannot do something. That was the only way this could go badly.
 *   - anything that looks remotely like the capability expands it. A false
 *     expansion costs tokens on one turn; a false stub costs a worse answer,
 *     and those are not the same price.
 *   - a screenshot in the window expands the desktop rules outright. Desktop
 *     work always begins by looking - the instructions insist on it - so the
 *     picture arrives one turn before the aiming does, and the rules arrive
 *     with it. The ladder is self-correcting rather than keyword-dependent.
 *   - whatever the last answer used stays expanded, so a sequence of steps
 *     does not lose its instructions halfway through.
 *
 * SHELL AND SCREEN ARE NEVER STUBBED. Not for lack of savings - shell is the
 * second biggest section - but because the failure is invisible: a model that
 * has not been told it can look at the machine answers from memory instead,
 * confidently, and the whole point of this app is that it does not do that.
 * A screenshot section is 247 tokens and not worth the risk of either.
 *
 * Pure, so the whole decision can be run over real transcripts in a check.
 */

/**
 * A section that can arrive in full or not at all.
 *
 * The first two are whole sections with a stub to stand in for them. The
 * other three are stretches INSIDE the shell rules, which stay otherwise: a
 * paragraph about what winget prints is not needed to answer a question
 * about a file, and 918 tokens of it went out on every turn.
 */
export type Capability = 'open' | 'desktop' | 'install' | 'picture' | 'write' | 'remember' | 'agents'

/** The message shape this needs: role, what was said, whether it has pictures. */
export interface Turn {
  role: string
  content: string
  images?: readonly unknown[]
}

/**
 * Words that mean a page, an app, or a question about what is installed.
 *
 * Generous on purpose, and it includes the words for ASKING about an app
 * ("installed", "do I have") because that section holds the rule for telling
 * a desktop app from a command-line tool - the one that had Wumpy reporting
 * Claude was not installed while running inside it.
 */
const OPEN_WORDS =
  /\b(open|opens|opened|launch|launches|start|starts|run|runs|website|web ?site|web ?page|url|link|https?|browser|chrome|edge|firefox|tab|google|youtube|wikipedia|github|reddit|amazon|spotify|maps|search (?:for|on|up)|look (?:it )?up|visit|browse|go to|take me to|download|installed|install|uninstall|app|apps|application|program|programme|software|\.com|\.org|\.net|store|shop|gmail|outlook|hotmail|drive|docs|sheets|slides|calendar|whatsapp|discord|slack|notion|netflix|twitter|instagram|facebook|linkedin|teams|zoom)\b/i

/**
 * Words that mean acting on something already on the screen.
 *
 * The two lists overlap where the request does. "open spotify" is a launch
 * and reaches only the browser section; "open the file menu" reaches this one
 * through "menu"; and a named web application - gmail, docs, discord - is in
 * BOTH, because getting there and driving it are two different sets of rules
 * and anyone asking to compose an email needs each of them.
 *
 * AND THE WORDS FOR CHANGING SOMETHING THEY HAVE WRITTEN, which were the
 * hole here. "Correct it for me", "can you make the change" and "is this
 * apostrophe right" are a request to touch the screen, and not one of them
 * held a word from this list: the aiming rules were stubbed on the three
 * turns that most needed them. The editing verbs are narrowed to the ones
 * with an object - `fix this`, `change it` - because "fix" and "change"
 * alone are two of the commonest words in a conversation about code, and
 * WRITE_WORDS already covers editing a file.
 */
const DESKTOP_WORDS =
  /\b(click|clicks|clicked|press|presses|pressed|type|types|typed|typing|fill|fills|filled|enter|select|selects|choose|tick|check ?box|drag|drop|scroll|hover|button|menu|dialog|field|text ?box|form|dropdown|drop-?down|toolbar|ribbon|window|windows|tab|tabs|screen|desktop|keyboard|mouse|cursor|caret|sign ?in|sign ?up|log ?in|login|compose|reply|forward|send (?:it|this|the|an? )?(?:email|message|mail)|inbox|gmail|outlook|account|password|username|submit|save as|copy|paste|cut|undo|redo|minimi[sz]e|maximi[sz]e|close (?:the|that|this)|switch to|alt ?tab|shortcut|hotkey|keystroke|automate|do it for me|for me on|typo|typos|grammar|grammatical|spelling|misspel\w*|punctuation|apostrophe|proofread|reword|rewrite|retype|sentence|paragraph|highlight|(?:correct|fix|change|edit|amend|replace) (?:it|this|that|these|those|the|my|his|her|their|our)|make (?:the|that|this) (?:change|correction|edit|fix))\b/i

/**
 * Putting something on the machine, and knowing when it finished.
 *
 * The paragraph this gates is about reading winget's narration - "Exit code
 * 0 means the command returned, not that the program is on the machine".
 * Useless to a question about anything else, and the words that bring it on
 * are the plainest in the list.
 */
const INSTALL_WORDS =
  /\b(install|installs|installed|installing|installation|uninstall|reinstall|winget|choco|chocolatey|scoop|msi|npm i\b|npm install|pip install|cargo install|apt|brew|download|downloads|downloading|set ?up|setup|update|updates|upgrade|upgrades|package|packages)\b/i

/**
 * Pictures, in either direction: one they attached, or one they want made.
 *
 * Both paragraphs are here because they are two halves of the same subject -
 * that Wumpy can read a picture and cannot produce one - and a request about
 * either needs both, so that "no, but here is what I can do" is available in
 * the same breath as the refusal.
 *
 * AND THE FILE EXTENSIONS, which were the hole this had all along.
 *
 * The `wumpy-look` rules hang off this topic, and "what does the error in
 * D:\shots\build.png say" contains not one word from the list - no "image",
 * no "picture", no "screenshot", just a path. Measured before the fix: that
 * sentence returned no topics at all, and so did "read report.pdf". The one
 * turn that most needs the grammar for opening a picture was the one turn
 * that could not reach it.
 *
 * A name ending .png is naming a picture as plainly as the word is.
 */
const PICTURE_WORDS =
  /\b(picture|pictures|pic|pics|image|images|photo|photos|screenshot|screenshots|draw|drawing|sketch|render|illustration|illustrate|painting|poster|avatar|artwork|cartoon|imagine|diagram|chart|graph|logo|icon|wallpaper|video|videos|clip|recording|attached|attachment)\b|\.(png|jpe?g|gif|webp|bmp|tiff?|heic|svg|pdf)\b/i

/**
 * Putting text into a file, which is the one thing with its own block.
 *
 * Generous to the point of bluntness: "file" alone brings it on. The format
 * of a wumpy-write block is 470 tokens and a model that guesses at it wastes
 * a whole turn, so the trigger is set to fire on anything in the
 * neighbourhood rather than to be clever.
 */
const WRITE_WORDS =
  /\b(write|writes|writing|wrote|save|saves|saving|create|creates|creating|make|makes|edit|edits|editing|append|appends|overwrite|rename|file|files|script|scripts|note|notes|document|readme|config|\.py|\.txt|\.md|\.json|\.ts|\.js|\.ps1|\.csv|\.html|\.css)\b/i

/**
 * Asking for something to be kept, or stating the kind of thing worth
 * keeping.
 *
 * TIGHTER THAN THE REST OF THIS FILE, DELIBERATELY, AND THE ASYMMETRY IS
 * THE OTHER WAY ROUND HERE.
 *
 * Everywhere above, a missed gate costs an answer - a model that was not
 * told it can click does not click. What this gates is the sentence naming
 * `/remember`, and the rule that has to stay true without it ("you cannot
 * save anything, never promise to remember it tomorrow") is ungated in the
 * paragraph above. So a miss costs one unmentioned command on one turn,
 * which is cheap enough to buy a trigger that does not fire on everything.
 *
 * Which matters because the obvious words for this are the commonest words
 * there are. "always", "never", "I am" and "I like" would match most turns
 * in a conversation about anything, and a gate that is always open is 90
 * tokens added to the always-sent half with extra steps. So: the verbs for
 * keeping something, and the few phrasings that are only ever used to state
 * a standing preference.
 */
/** Whether this is something to keep - "remember that...", "from now on", "I prefer". */
export function asksToKeep(text: string): boolean {
  return REMEMBER_WORDS.test(text) || CORRECTION_WORDS.test(text)
}

/**
 * Whether a message asks for something to be built - or something built to
 * be changed - which is a background agent's job. Said beside the message,
 * because the rule far above was not enough: asked for a Crossy Road, the
 * chat checked the folder existed, then wrote the game itself, with the up
 * arrow walking the chicken backwards.
 */
export function asksToBuild(text: string, built = false): 'make' | 'change' | null {
  const thing = /\b(games?|apps?|application|web ?page|website|html|program|script|tool|tetris|snake|pac-?man|pong|breakout|platformer|crossy|frogger|asteroids|invaders|minesweeper|sudoku|chess|2048|flappy)\b/i
  if (/\b(make|create|build|write|code|program|generate|develop|design)\b/i.test(text) && thing.test(text)) return 'make'
  if (/\b(change|restyle|redesign|update|improve|fix|add|make it|turn it)\b/i.test(text) && (thing.test(text) || /\b(graphics|colou?rs?|sprites?|high ?score|levels?|controls|sound|speed)\b/i.test(text))) return 'change'
  /*
   * Once something has been built in the chat, a change to how it plays
   * names no game at all: "make it so I die when I get hit by the cars, and
   * also space out the cars a little" went unnoticed, and the chat looked at
   * the page instead of handing the change to an agent.
   */
  if (
    built &&
    /* Words that ask for a change, and words about how a game plays. Not
       "want", "can you", "keys", "restart", "score", "background": those
       turned "I want to restart my computer" and "can you show my ssh
       keys" into a change to the game. */
    /\b(make it|make the|make them|make my|change|fix|add|remove|space|spread|slow|speed up|faster|slower|bigger|smaller|harder|easier|so (?:that )?(?:i|it|the|they))\b/i.test(text) &&
    /\b(cars?|trucks?|vehicles?|enemies|enemy|ghosts?|player|chicken|frog|snake|pieces?|blocks?|lanes?|logs?|rivers?|lives|die|dies|dying|death|dead|hit|crash|jump|levels?|maze|walls?|game over|food|apples?|dots?|pellets?|bullets?|shoot|wasd|arrow keys)\b/i.test(text)
  )
    return 'change'
  return null
}

/*
 * And a correction, which is a standing preference said crossly: "don't
 * mention the weather", "stop using emojis". Claude keeps those as memory,
 * and they asked for Wumpy to do the same.
 */
const CORRECTION_WORDS =
  /\b(?:don'?t|do not|never|stop|quit)\s+(?:ever\s+)?(?:mention(?:ing)?|say(?:ing)?|bring(?:ing)? up|talk(?:ing)? about|call(?:ing)? me|us(?:e|ing)|add(?:ing)?|ask(?:ing)? me|tell(?:ing)? me|suggest(?:ing)?|recommend(?:ing)?|put(?:ting)?|writ(?:e|ing)|end(?:ing)? with|start(?:ing)? with)\b/i

const REMEMBER_WORDS =
  /\b(remember|remembers|remembered|remembering|forget|forgets|forgot|memorise|memorize|keep in mind|bear in mind|from now on|going forward|in future|in the future|next time|every time|permanently|persist|preference|preferences|my name is|call me|i prefer|i'd prefer|i always|i never|note that|make a note|keep a note|take note)\b/i

/**
 * The fences, so a sequence keeps its instructions while it is running.
 *
 * `wumpy-screen` counts as a desktop fence, which it did not at first, and
 * the gap cost a real turn. Asked to correct a word in a document, the model
 * looked at the screen, described what it found, was asked three times to
 * make the change - and asked to look again instead, twice. By then the
 * screenshot that had expanded the aiming rules was further back than
 * LOOKBACK, nothing in "correct it for me" matched a keyword, and what the
 * model was reading was the stub: "the rules for aiming arrive with the
 * screenshot; never attempt a click without one". It was doing as it was
 * told. Looking IS the first step of desktop work, so a turn that asked to
 * look keeps the rules for acting on what comes back.
 */
const FENCES: Partial<Record<Capability, RegExp>> = {
  open: /```wumpy-open/,
  desktop: /```wumpy-do|```wumpy-screen/,
  write: /```wumpy-write/,
  /* A picture made: "make it bluer" next needs the rules for making one. */
  picture: /```wumpy-image/,
  agents: /```[ \t]*wumpy-(?:agent|monitor)/
}

/**
 * Background agents: asked about by name, or work said to be big, many or
 * at once - and a report coming back, which names them itself.
 */
const AGENT_WORDS =
  /\b(agents?|sub-?agents?|background|in parallel|parallel|at the same time|simultaneously|meanwhile|while (?:i|you)|delegate|hand (?:it |this |that )?off|monitors?|research|investigate|look into|compare|audit|review|draft|essay|long|several|multiple|lots of|many|all of (?:them|these|my)|each of|games?|apps?|website|web ?page|html|build|program|playable|play)\b/i

/**
 * How far back to look.
 *
 * Four turns is about two exchanges, which covers "look at the screen" ->
 * picture -> "now click the blue one" without keeping a capability expanded
 * for the rest of a long conversation because it came up once.
 */
export const LOOKBACK = 4

/** A message of theirs this short is an answer to the last reply, not a request of its own. */
export const FOLLOW_UP_WORDS = 4

/**
 * Which optional sections this turn should carry in full.
 *
 * Takes the messages as they will be SENT, not the whole transcript: a
 * screenshot that has already been trimmed out of the request is not a reason
 * to send the aiming rules.
 */
export function needsFor(messages: readonly Turn[]): Capability[] {
  const recent = messages.slice(-LOOKBACK)
  const needs = new Set<Capability>()

  /* A picture in the window means the screen is the subject, and that an
     attachment is being read - which is the other half of the picture
     rules. Not a reason to explain browsers. */
  if (recent.some((m) => m.images?.length)) {
    needs.add('desktop')
    needs.add('picture')
  }

  /* "yes", "do it", "go on": the request is the reply it answers, so that
     reply's words count as theirs this once. Without it, "Want me to open
     the Arch wiki page?" then "yes" arrived with only the stub for opening. */
  const last = recent[recent.length - 1]
  const before = [...recent.slice(0, -1)].reverse().find((m) => m.role === 'assistant')
  const followUp =
    last?.role === 'user' && before !== undefined && (last.content ?? '').trim().split(/\s+/).length <= FOLLOW_UP_WORDS
      ? before.content ?? ''
      : ''

  for (const message of [...recent, ...(followUp ? [{ role: 'user', content: followUp }] : [])]) {
    const text = message.content ?? ''
    if (!text) continue
    /*
     * The app's own messages are not the conversation. The facts block goes
     * out as one, directly before their message, and it names their
     * Documents, Pictures and Desktop folders and that commands run - so
     * every turn read as being about opening, installing, pictures and the
     * desktop, and carried every section, 11,410 tokens on a question about
     * the weather. Notices and the compaction memory are the app's too.
     */
    if (message.role === 'system') continue

    /* What the last answer actually did keeps its own instructions. A plan
       that runs over several turns must not lose them in the middle. */
    if (message.role === 'assistant') {
      for (const [capability, fence] of Object.entries(FENCES)) {
        if (fence.test(text)) needs.add(capability as Capability)
      }
      /* Only the fences from an assistant turn: its prose is Wumpy's own
         words and would match its own keywords on every turn. */
      continue
    }

    if (OPEN_WORDS.test(text)) needs.add('open')
    if (DESKTOP_WORDS.test(text)) needs.add('desktop')
    if (INSTALL_WORDS.test(text)) needs.add('install')
    if (PICTURE_WORDS.test(text)) needs.add('picture')
    if (WRITE_WORDS.test(text)) needs.add('write')
    if (asksToKeep(text)) needs.add('remember')
    if (AGENT_WORDS.test(text)) needs.add('agents')
  }

  /*
   * A file written earlier, and a message that asks for something changed:
   * the write rules, wherever the write was. They hold "READ THE FILE before
   * you answer", and a file whose contents were left out of an old reply
   * (@shared/wire) has to be read before it is changed. Without them, "change
   * that page background to black" was answered with a whole page made up
   * on the spot, over the real one.
   */
  if (!needs.has('write') && last?.role === 'user' && CHANGE_WORDS.test(last.content ?? '')) {
    if (messages.some((m) => m.role === 'assistant' && WROTE.test(m.content ?? ''))) needs.add('write')
  }

  return [...needs]
}

/** A reply that wrote a file, as written or as @shared/wire leaves it. */
const WROTE = /```wumpy-write|_\(Here Wumpy wrote /

/** Asking for something already made to be different. */
const CHANGE_WORDS =
  /\b(change|changes|changed|modify|update|fix|fixed|tweak|adjust|edit|add|remove|delete|replace|rename|make (?:it|that|this|the)|turn (?:it|that|the)|broken|bug|doesn'?t work|does not work|not working|isn'?t working|wrong|instead)\b/i

/**
 * The line that stands in for a section that was not sent.
 *
 * It states the capability and the exact fence, and nothing else. The point
 * is that the model knows what it can do and what to say to do it; if it
 * decides to, the words it used to decide will have expanded the real section
 * on this same turn, because those words are what `needsFor` reads.
 */
export const STUBS: Record<'open' | 'desktop', string> = {
  open: [
    'You can open a web page or an app in front of the user with a ```wumpy-open',
    'block, and you can check whether something is installed. The full rules for',
    'both arrive whenever the request is about opening, installing, or a website.'
  ].join('\n'),
  desktop: [
    'You can click and type on their screen with a ```wumpy-do block, after looking',
    'at it with ```wumpy-screen. The rules for aiming arrive with the screenshot;',
    'never attempt a click without one.'
  ].join('\n')
}
