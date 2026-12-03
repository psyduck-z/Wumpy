/**
 * "I said "don't submit", and it tried to."
 *
 * What the user forbids is read from what they typed, held across the
 * automatic turns of a desktop sequence, and enforced on the step that would
 * break it. See src/shared/forbid.ts.
 */
import { build } from 'esbuild'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${JSON.stringify(got).slice(0, 90)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}

const out = join(process.cwd(), '.forbid-check.mjs')
await build({ entryPoints: ['src/shared/forbid.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const F = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

const u = (content) => ({ role: 'user', content })
const auto = (content) => ({ role: 'user', content, automatic: true })
const a = (content) => ({ role: 'assistant', content })
const acts = (...msgs) => F.standingOrders(msgs).map((o) => o.act)

/* ---------------------------------------------------- reading what they said */

check('the sentence that was asked about', acts(u("fill in the form but don't submit")), ['submit'])
check('do not, in full', acts(u('Fill it in. Do not submit it.')), ['submit'])
check('without', acts(u('write the email to Stanley without sending it')), ['submit'])
check('hit send', acts(u("type the reply, don't hit send")), ['submit'])
check('a word in between', acts(u("don't actually send it")), ['submit'])
check('sending and submitting are one thing', acts(u("draft it, don't send")), ['submit'])
check('I will do it myself', acts(u("fill the form, I'll submit it myself")), ['submit'])
check('let me', acts(u('put the address in and let me send it')), ['submit'])
check('not yet', acts(u('not yet submitting, just fill in the name')), ['submit'])
check('enter, by itself', acts(u("type it in the search box but don't press enter")), ['enter'])
check('paying', acts(u("add it to the basket, don't buy it")), ['pay'])
check('deleting', acts(u("go through my inbox but don't delete anything")), ['delete'])
check('two at once', acts(u("don't delete anything and don't send anything")).sort(), ['delete', 'submit'])
check('a request to do it is not a ban', acts(u('fill it in and submit it')), [])
check('nor is a mention', acts(u('the submit button is greyed out')), [])
check("don't forget to submit asks for it", acts(u("don't forget to submit")), [])
check('and nor is a complaint that it did not', acts(u("it didn't send")), [])

/* ------------------------------------------------------ and holding to it */

check(
  'it survives a dozen automatic reports',
  acts(u("fill in the form, don't submit"), ...Array.from({ length: 20 }, (_, i) => auto(`did: Press "Field ${i}" (ok)`))),
  ['submit']
)
check(
  'the app cannot lift it',
  acts(u("don't submit"), auto('now submit it'), a('Submitting now.')),
  ['submit']
)
check('they can', acts(u("fill it in, don't submit"), a('Done - it is filled in.'), u('ok now submit it')), [])
check('go ahead and send', acts(u("don't send it yet"), a('Ready.'), u('go ahead and send')), [])
check(
  'a yes to being asked lifts it',
  acts(u("fill in the form, don't submit"), a('Everything is filled in. Shall I submit it?'), u('yes')),
  []
)
check(
  'a yes to something else does not',
  acts(u("fill in the form, don't submit"), a('Should I fill in the phone number too?'), u('yes')),
  ['submit']
)
check('and it only reaches so far back', acts(u("don't submit"), ...Array.from({ length: F.ORDERS_REACH }, () => u('next field'))), [])
check('it quotes them', F.standingOrders([u("Fill in my details. Don't submit it.")])[0]?.said, "Don't submit it")

/* ------------------------------------------------------ the step that breaks it */

const orders = F.standingOrders([u("fill it in but don't submit")])
const breaks = (facts) => F.breaks(facts, orders)?.act ?? null
check('pressing Submit', breaks({ presses: 'Submit', enter: false }), 'submit')
check("pressing Gmail's Send", breaks({ presses: 'Send ‪(Ctrl-Enter)‬', enter: false }), 'submit')
check('Enter', breaks({ presses: null, enter: true }), 'submit')
check('filling a box is fine', breaks({ presses: 'Email address', enter: false }), null)
check('so is pressing Next... no, it is not Send', breaks({ presses: 'Sender name', enter: false }), null)
check('ctrl+enter is Enter', F.isEnter('ctrl+enter'), true)
check('Return is Enter', F.isEnter('Return'), true)
check('tab is not', F.isEnter('tab'), false)
check('with nothing forbidden, nothing is refused', F.breaks({ presses: 'Submit', enter: true }, []), null)
const pay = F.standingOrders([u("don't buy anything")])
check('a ban on buying does not stop Enter', F.breaks({ presses: null, enter: true }, pay), null)
check('but stops Place order', F.breaks({ presses: 'Place order', enter: false }, pay)?.act, 'pay')

const els = [
  { name: 'Form', x: 500, y: 400, w: 600, h: 500 },
  { name: 'Submit', x: 500, y: 600, w: 120, h: 40 }
]
check('the control under a click is the smallest box holding it', F.controlAt(els, 520, 610), 'Submit')
check('beside it, the form', F.controlAt(els, 300, 300), 'Form')
check('nowhere, nothing', F.controlAt(els, 5, 5), null)

check('the refusal says to stop and hand over', /Stop here and tell them it is ready/.test(F.refusal('Press "Submit"', orders[0])), true)
check('the report keeps it in front of the model', F.ordersLine(orders), 'STILL IN FORCE - the user said: "don\'t submit". Do not submit or send anything.')
check('and says nothing when nothing is forbidden', F.ordersLine([]), '')

/* ------------------------------------------------------ and remembering it */

const run = [u("Fill in the sign-up form with my details but don't submit"), a('On it.'), auto('did: Press "Name" (ok)'), auto('did: fill "Email" (ok)')]
const lines = F.taskLines(run)
check('every report repeats the task', lines.some((l) => l.includes('Fill in the sign-up form with my details')), true)
check('and what they forbade', lines.some((l) => l.startsWith('STILL IN FORCE')), true)
check('the reports themselves are not the task', lines.some((l) => l.includes('did:')), false)
const yes = F.taskLines([u('Fill in the form for me'), a('Shall I use your work email?'), u('yes')])
check('a short answer comes with the request it answered', yes.some((l) => l.includes('Fill in the form for me')) && yes.some((l) => l.includes('"yes"')), true)
check('a chat with nothing typed says nothing', F.taskLines([auto('did: x')]), [])

/* ------------------------------------------------------ and it is wired in */

import { readFileSync } from 'node:fs'
const input = readFileSync('src/main/input.ts', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
check('main checks every step before running it', /breaks\(\{ presses, enter:/.test(input) && input.indexOf('breaks({') < input.indexOf('await oneStep('), true)
check('the plan is sent with what was forbidden', /desktop\.run\(body, standingOrders\(/.test(app), true)
check('main passes them to the runner', /runPlan\(plan, panel\.liveWindow\(\), desktopSend, orders(?:, aimCheck)?\)/.test(main), true)
check('both automatic reports carry the task', (app.match(/\.\.\.taskLines\(chatRef\.current\.messages\)/g) ?? []).length, 2)

console.log(failed ? `\n${failed} forbid check(s) FAILED` : '\nwhat the user forbids is held to')
process.exit(failed ? 1 : 0)
