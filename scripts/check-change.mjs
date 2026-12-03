/**
 * Whether a click changed anything on screen (@shared/change), and whether
 * "open X and click Y" carries on past the open (@shared/links actsOnPage).
 *
 * Measured: a click ten pixels under "Learn more", the page exactly as it
 * was, and the model said "Done - the link was clicked". And: "open <url>
 * and click I'm not a robot" opened the page and stopped.
 *
 * Run with: node scripts/check-change.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${String(JSON.stringify(got)).slice(0, 60)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const C = await load('src/shared/change.ts', 'change')
const L = await load('src/shared/links.ts', 'change-links')

/* A 1920x1080 screen at one cell per 4 image pixels of a 1568-wide shot. */
const W = 392
const H = 221
const perCell = 1920 / W
const page = () => ({ w: W, h: H, lum: new Uint8Array(W * H).fill(34) })
const paint = (g, x0, y0, x1, y1, v) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g.lum[y * W + x] = v
}
const look = (grid, pointer, panel = null) => ({ grid, perCell, displayX: 0, displayY: 0, pointer, panel })
const cellOf = (px) => Math.floor(px / perCell)

/* ------------------------------------------------------------- the grey copy */
const bgra = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 255, 255])
check('white, black and red become their brightness', Array.from(C.gridFrom(bgra, 3, 1).lum), [255, 0, 76])

/* ------------------------------------------------------- the missed link */
{
  const before = page()
  paint(before, cellOf(917), cellOf(885), cellOf(1003), cellOf(905), 150) // "Learn more"
  const after = page()
  after.lum.set(before.lum)
  /* The pointer moved from mid-screen to just under the link: only it differs. */
  paint(before, cellOf(600), cellOf(500), cellOf(620), cellOf(530), 230)
  paint(after, cellOf(962), cellOf(910), cellOf(982), cellOf(940), 230)
  check('a click that moved only the pointer is "nothing changed"', C.unchanged(look(before, { x: 600, y: 500 }), look(after, { x: 962, y: 910 })), true)
  check('but without knowing where the pointer was, it changed', C.unchanged(look(before, null), look(after, null)), false)

  const went = page()
  went.lum.set(after.lum)
  paint(went, 50, 40, 340, 120, 220) // a new page
  check('a page that went somewhere changed', C.unchanged(look(before, { x: 600, y: 500 }), look(went, { x: 962, y: 910 })), false)

  const ticked = page()
  ticked.lum.set(after.lum)
  /* A 20px checkbox ticked right under the click: its top-left is outside the arrow. */
  paint(ticked, cellOf(950), cellOf(898), cellOf(970), cellOf(918), 255)
  check('a box ticked under the pointer still counts', C.unchanged(look(before, { x: 600, y: 500 }), look(ticked, { x: 962, y: 910 })), false)

  const blink = page()
  blink.lum.set(after.lum)
  paint(blink, 100, 100, 100, 102, 200) // a caret: 1x3 cells
  check('a blinking caret is not a change', C.unchanged(look(before, { x: 600, y: 500 }), look(blink, { x: 962, y: 910 })), true)

  const chat = page()
  chat.lum.set(after.lum)
  paint(chat, cellOf(1400), cellOf(100), cellOf(1900), cellOf(1000), 90) // Wumpy's panel streaming
  const panel = { x: 1400, y: 100, width: 500, height: 900 }
  check('Wumpy’s own panel changing is not a change', C.unchanged(look(before, { x: 600, y: 500 }, panel), look(chat, { x: 962, y: 910 }, panel)), true)
  check('another display cannot be compared', C.unchanged(look(before, null), { ...look(after, null), displayX: 1920 }), false)
  check('nor no earlier look', C.unchanged(null, look(after, null)), false)
}

/* ------------------------------------------------------- what counts as a click */
check('a click is a click', C.clicked(['click 784 740']), true)
check('so is press by name', C.clicked(['press "Learn more"']), true)
check('typing and keys are not', C.clicked(['type hello', 'key ctrl+c', 'scroll down 3']), false)
check('the note says it missed and not to claim it', /MISSED/.test(C.UNCHANGED_NOTE) && /Do not say it\s+worked/.test(C.UNCHANGED_NOTE), true)

/* ------------------------------------------------------------ open, then act */
check('"open <url> and click I’m not a robot" goes on', L.actsOnPage('open: https://patrickhlauke.github.io/recaptcha/\nand click "I\'m not a robot"'), true)
check('"go to youtube and search for cats" goes on', L.actsOnPage('go to youtube and search for cats'), true)
check('"open example.com then press Learn more" goes on', L.actsOnPage('open example.com then press Learn more'), true)
check('"open X in a new tab, then close only that tab" goes on', L.actsOnPage('open https://www.wikipedia.org in a new tab, then close only that tab and nothing else'), true)
check('"open youtube" stops there', L.actsOnPage('open youtube'), false)
check('"open google.com" does not read "go" in the address', L.actsOnPage('open https://www.google.com/search?q=click+here'), false)
check('"click the button" with nothing opened is not this', L.actsOnPage('click the send button'), false)

/* ------------------------------------------------- shortcuts, aimed */
const St = await load('src/shared/steps.ts', 'change-steps')
const plan = (body) => St.readPlan(body)
const kinds = (p) => p.steps.map((s) => s.kind + (s.name ? `:${s.name}` : ''))
check('ctrl+w alone goes to the window last looked at', kinds(St.aimShortcuts(plan('key ctrl+w'), 'Wikipedia - Chromium')), ['window:Wikipedia - Chromium', 'key'])
check('after a click that picks the tab, still that window', kinds(St.aimShortcuts(plan('click 200 30\nkey ctrl+w'), 'Wikipedia - Chromium')), ['click', 'window:Wikipedia - Chromium', 'key'])
check('typing is not aimed by a window', kinds(St.aimShortcuts(plan('key ctrl+l\ntype hello'), 'X')), ['key', 'type'])
check('a plan already aimed by name is left alone', kinds(St.aimShortcuts(plan('press "Send"\nkey enter'), 'X')), ['press:Send', 'key'])
check('with no look yet, nothing is guessed', kinds(St.aimShortcuts(plan('key ctrl+w'), '')), ['key'])
check('the step parses on its own too', kinds(plan('window "Chromium"\nkey ctrl+t')), ['window:Chromium', 'key'])
const input = readFileSync('src/main/input.ts', 'utf8')
check('a window before shortcuts is aim', /if \(windowed && onlyKeys\) return null/.test(input), true)
check('both helpers answer WINDOW', /case "WINDOW":/.test(readFileSync('src/hook/Program.cs', 'utf8')) && /if verb == 'WINDOW':/.test(readFileSync('src/linux/desktop.py', 'utf8')), true)
check('main aims plans of shortcuts at the last look’s window', /aimShortcuts\(readPlan\(req\.body\), lastWindowSeen\)/.test(readFileSync('src/main/index.ts', 'utf8')), true)

/* --------------------------------------------------------------- wiring */
const main = readFileSync('src/main/index.ts', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const screen = readFileSync('src/main/screen.ts', 'utf8')
check('every look keeps its grey copy', /look = \{\s*grid: gridFrom/.test(screen), true)
check('a plan compares the look before it with the one after', /const before = lastLook\(\)/.test(main) && /unchanged\(before, lastLook\(\)\)/.test(main), true)
check('and looks again after a moment before saying so', /setTimeout\(r, 1500\)\)\s*after = await shotWithNames\('step'\)/.test(main), true)
check('the report tells the model', /after\?\.unchanged \? \['', UNCHANGED_NOTE\]/.test(app), true)
check('an open that was asked to do more looks once it loads', /actsOnPage\(asked\.content\)/.test(app) && /onScreenCaptured\(await captureScreen\(\)\)/.test(app), true)
check('and the model is told it will', /Wumpy looks\s*',\s*'at the screen once it loads and you carry on/.test(readFileSync('src/shared/assistant.ts', 'utf8')), true)
check('humanize writes new text when asked to', /write it fresh by the same rules/.test(readFileSync('skills/humanize/SKILL.md', 'utf8')), true)
check('and a question back is not scored', /a question back, not a rewrite/.test(app), true)

console.log(failed ? `\n${failed} change checks FAILED` : '\nall change checks pass')
process.exit(failed ? 1 : 0)
