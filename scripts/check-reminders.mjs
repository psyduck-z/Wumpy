/**
 * Reminders ("remind me in 20 minutes to check the oven"), editing a sent
 * message, and the check a humanized rewrite gets for AI tells. See
 * @shared/reminders, main/reminders.ts, @shared/aitells and App.tsx.
 *
 * Run with: node scripts/check-reminders.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${JSON.stringify(got).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const R = await load('src/shared/reminders.ts', 'reminders-parse')
const T = await load('src/shared/aitells.ts', 'reminders-tells')
const M = await load('src/main/reminders.ts', 'reminders-store')

/* ------------------------------------------------------ reading the time */
/* Four in the afternoon, local time, on a Thursday. */
const now = new Date(2026, 11, 3, 16, 0, 0)
const MIN = 60_000
const read = (line) => {
  const body = R.reminderAsk(line)
  if (body === null) return 'not a reminder'
  const r = R.parseReminder(body, now)
  if (!r) return null
  const at = new Date(r.at)
  const day = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  return { day, time: `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`, text: r.text }
}
const inMin = (line) => {
  const r = R.parseReminder(R.reminderAsk(line) ?? '', now)
  return r ? Math.round((r.at - now.getTime()) / MIN) : null
}
check('in 20 minutes, before the thing', inMin('remind me in 20 minutes to check the oven'), 20)
check('and after it', read('remind me to check the oven in 20 minutes')?.text, 'check the oven')
check('an hour and a half', inMin('remind me in an hour and a half to leave'), 90)
check('half an hour', inMin('remind me in half an hour to take the bins out'), 30)
check('1h30m', inMin('remind me in 1h30m to stop gaming'), 90)
check('"I am" is not a minute', read('remind me that I am late in 5 min')?.text, 'I am late')
check('"a break" is not a duration', inMin('remind me to take a break in 10 minutes'), 10)
check('hey wumpy, can you remind me ... at 6', read('hey wumpy, can you remind me to call mum at 6'), { day: 0, time: '18:00', text: 'call mum' })
check('at 5:30pm', read('remind me at 5:30pm to stretch'), { day: 0, time: '17:30', text: 'stretch' })
check('tomorrow at 9am', read('remind me tomorrow at 9am about the standup'), { day: 1, time: '9:00', text: 'the standup' })
check('tomorrow alone is 9 in the morning', read('remind me tomorrow to pay rent'), { day: 1, time: '9:00', text: 'pay rent' })
check('tonight at 8', read('remind me tonight at 8 to watch the match'), { day: 0, time: '20:00', text: 'watch the match' })
check('"at 3", said after three, is 3 pm tomorrow, not 3 am', read('remind me at 3 to call the bank'), { day: 1, time: '15:00', text: 'call the bank' })
check('noon, after noon, is tomorrow', read('remind me at noon to eat'), { day: 1, time: '12:00', text: 'eat' })
check('in 2 days', read('remind me in 2 days to renew the passport')?.day, 2)
check('a number that is not a time is not a reminder', read('remind me about the 3 days off'), null)
check('no time at all is for the model', read('remind me to do stuff'), null)
check('"remind me what you said" is not a reminder', read('remind me what you said earlier'), null)
check('an ordinary message is not asking', read('what is the capital of france'), 'not a reminder')
check('/remind 20m tea', R.parseReminder('20m tea', now)?.text, 'tea')
check('a year and a day is too far', R.parseReminder('in 400 days renew it', now), null)

/* ------------------------------------------------------------ the store */
{
  const dir = mkdtempSync(join(tmpdir(), 'wumpy-reminders-'))
  const fired = []
  const store = new M.Reminders(dir, (r) => fired.push(r))
  store.start()
  check('a time already gone is refused', 'error' in store.add(Date.now() - 1000, 'late'), true)
  check('nothing to remind is refused', 'error' in store.add(Date.now() + 60_000, '   '), true)
  const soon = store.add(Date.now() + 300, 'kettle')
  store.add(Date.now() + 3_600_000, 'later')
  check('it is saved at once', existsSync(join(dir, 'reminders.json')), true)
  await new Promise((r) => setTimeout(r, 900))
  check('the due one fires, on time, not late', fired.map((r) => [r.text, r.late]), [['kettle', false]])
  check('and is gone from the list', store.all().map((r) => r.text), ['later'])
  store.stop()
  /* One whose time passed while Wumpy was closed: fires on the next start, late. */
  const saved = JSON.parse(readFileSync(join(dir, 'reminders.json'), 'utf8'))
  saved.push({ id: 'x', at: Date.now() - 600_000, text: 'missed it', createdAt: Date.now() - 900_000 })
  ;(await import('node:fs')).writeFileSync(join(dir, 'reminders.json'), JSON.stringify(saved))
  const fired2 = []
  const again = new M.Reminders(dir, (r) => fired2.push(r))
  again.start()
  check('a missed one fires at start, marked late', fired2.map((r) => [r.text, r.late]), [['missed it', true]])
  check('cancel by id', again.cancel(again.all()[0].id), 1)
  check('and the list is empty', again.all().length, 0)
  again.stop()
  check('soon had an id', typeof soon.id, 'string')
  rmSync(dir, { recursive: true, force: true })
}

/* ---------------------------------------------------------- AI tells */
const tells = (t, o) => T.aiTells(T.rewrittenPart(t), o).map((x) => x.what)
check(
  'the rewrite that kept "not just X; it\'s Y" is caught',
  tells("Good communication is what makes a team work. It's not just about sharing information; it's about building real connections."),
  ['"not just X, it\'s Y" framing', 'semicolons']
)
check('split over two sentences too', tells('It is about more than productivity. It is about building a balanced life.'), ['"not just X, it\'s Y" framing'])
check('and turned round', tells('It means a life that fits together, not only a finished to-do list.'), ['"not just X, it\'s Y" framing'])
check('an em dash is caught', tells('We fixed it — eventually.'), ['em or en dashes'])
check('stock words are caught', tells('We leverage robust tools to foster growth.'), ['stock AI words'])
check(
  'a person writing plainly is left alone',
  tells("I tried the new bakery on Elm Street yesterday. Honestly? Overpriced. The croissant was fine, a bit greasy, but six bucks for it is a joke. My sister liked their sourdough though."),
  []
)
check('a word that is in the original is theirs', tells('Robust Statistics 101 starts on Monday.', 'robust statistics 101 starts monday'), [])
check('a semicolon they wrote may stay', tells('First the tests; then the release.', 'first tests; then release'), [])
check('the italic line of changes is not checked', T.rewrittenPart('Plain text here.\n\n*Removed the — dashes and delve.*'), 'Plain text here.')
check('the second pass names each tell', /“It's not just/.test(T.tellsNote(T.aiTells("It's not just a tool, it's a way of life."))), true)

/* ----------------------------------------------------------- wiring */
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const msg = readFileSync('src/renderer/src/components/Message.tsx', 'utf8')
const skill = readFileSync('skills/humanize/SKILL.md', 'utf8')
check('"remind me" is read before the model sees it', /reminderAsk\(text\)[\s\S]{0,200}addReminder\(remindBody, false\)/.test(app), true)
check('a due reminder lands in the chat', /reminders\.onDue\(/.test(app), true)
check('a humanize answer is checked, and sent back at most twice', /aiTells\(rewrite, original\)[\s\S]{0,3000}rounds >= 2/.test(app), true)
check('their message has an Edit button', /title="Change this and ask again"/.test(msg), true)
check('editing cuts the chat back to before it, then sends', /chat\.replace\(chat\.messages\.slice\(0, at\)\)\s*\n\s*onSend\(text, was\.images\)/.test(app), true)
check('no Edit while an answer is streaming', /onEdit=\{!streaming &&/.test(app), true)
check('Esc in the edit box does not close the panel', /e\.stopPropagation\(\)\s*\n\s*if \(e\.key === 'Escape'\) setEditing\(false\)/.test(msg), true)
check('search results from one answer go back as one turn', /batch\.parts\.length >= batch\.want\) flushSearches\(\)/.test(app), true)
check('and one refused while a turn runs is retried, not dropped', /if \(tries > 0\) window\.setTimeout\(\(\) => go\(tries - 1\), 400\)/.test(app), true)
check('the humanize skill has an example, not only a list of bans', /## Example[\s\S]*Before:[\s\S]*After:/.test(skill), true)
check('and its example passes its own check', tells(/After: "([^"]+)"/.exec(skill)?.[1] ?? 'x — y'), [])

console.log(failed ? `\n${failed} reminder checks FAILED` : '\nall reminder checks pass')
process.exit(failed ? 1 : 0)
