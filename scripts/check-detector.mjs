/**
 * The AI-text detector humanize is checked with (main/detector.ts), its
 * tokenizer (@shared/bpe), and the click that just missed a control being
 * moved onto it (@shared/aim snapClick), with the control list's centres in
 * screenshot pixels (@shared/steps toImage).
 *
 * The tokenizer was matched id for id against Hugging Face's on fifteen
 * texts (accents, emoji, tabs, contractions) with the real vocabulary; that
 * is 1.2 MB, fetched at run time, so here it is held to a small one whose
 * answers can be worked out by hand.
 *
 * Run with: node scripts/check-detector.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${String(JSON.stringify(got)).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const B = await load('src/shared/bpe.ts', 'detector-bpe')
const A = await load('src/shared/aim.ts', 'detector-aim')
const St = await load('src/shared/steps.ts', 'detector-steps')
const T = await load('src/shared/aitells.ts', 'detector-tells')

/* ------------------------------------------------------------ tokenizer */
/* "Ġ" is a space as GPT-2 writes it. */
const vocab = { '<s>': 0, '<pad>': 1, '</s>': 2, '<unk>': 3, h: 4, i: 5, hi: 6, 'Ġ': 7, 'Ġhi': 8, '!': 9, t: 10, h_: 11, Ġh: 12 }
const merges = '#version: 0.2\nĠ h\nĠh i\nh i\n'
const bpe = B.makeBpe(JSON.stringify(vocab), merges)
check('merges join pairs in rank order (Ġ h before h i)', bpe.encode('hi hi!'), [0, 6, 8, 9, 2])
check('a byte with no token is <unk>', bpe.encode('hx'), [0, 4, 3, 2])
check('cut to the length asked, still ending </s>', bpe.encode('hi hi hi hi', 4), [0, 6, 8, 2])
check('nothing is just <s></s>', bpe.encode(''), [0, 2])

/* ------------------------------------------------------- the passages */
const para = 'One two three four five six seven eight nine ten. '.repeat(9).trim()
check('a rewrite is cut into passages of whole sentences', T.passages(para).length, 2)
check('a short one is one passage', T.passages('Short and sweet. Two sentences.'), ['Short and sweet. Two sentences.'])
const note = T.detectorNote(0.91, [{ text: 'It means more storms.', score: 0.97 }], [])
check('the second pass is told the score and the worst passage', /91% likely AI[\s\S]*97%: “It means more storms\.”/.test(note), true)
check('and to keep the order of the argument', /keep the order of the argument/.test(note), true)

/* ------------------------------------------------------------- snapping */
const els = [
  { name: 'Send', x: 100, y: 100, w: 60, h: 30 },
  { name: 'Message Body', x: 400, y: 300, w: 600, h: 200 },
  { name: 'Page', x: 640, y: 400, w: 1280, h: 800 }
]
check('a click on the button stays where it was', A.snapClick(els, 110, 105), { x: 110, y: 105 })
check('one just off it moves to its centre', A.snapClick(els, 138, 100), { x: 100, y: 100, onto: 'Send' })
check('one far from anything stays', A.snapClick(els.slice(0, 1), 300, 300), { x: 300, y: 300 })
check('inside a text box is where they meant', A.snapClick(els, 200, 250), { x: 200, y: 250 })
check('the page is never snapped to', A.snapClick([els[2]], 1300, 400), { x: 1300, y: 400 })
check('controls with no box are left alone', A.snapClick([{ name: 'x', x: 10, y: 10 }], 15, 15), { x: 15, y: 15 })

/* ------------------------------------------------------------ aim check */
check('ON: click where aimed', A.readAimCheck('ON', 768, 512), { kind: 'on' })
check('AT x,y: move there', A.readAimCheck('AT 402, 211', 768, 512), { kind: 'at', x: 402, y: 211 })
check('AT (x, y) with brackets', A.readAimCheck('AT (402,211)', 768, 512), { kind: 'at', x: 402, y: 211 })
check('a point off the close-up is no opinion', A.readAimCheck('AT 900,211', 768, 512), { kind: 'none' })
check('NOTHERE is no opinion', A.readAimCheck('NOTHERE', 768, 512), { kind: 'none' })
check('chatter is no opinion', A.readAimCheck('I think the button is near the top', 768, 512), { kind: 'none' })
check('the question names the target and the cross', /centre of the red cross, at 384,256\. What the click is for: click button 37/.test(A.aimCheckPrompt('click button 37', 768, 512, 384, 256)), true)
/* Measured: asked for pixels, Nemotron answered on a 0-1000 grid anyway, 160
   pixels out; asked on the grid, within three screen pixels, four times of four. */
check('on the grid, the cross is said on the grid too', /at 500,500\./.test(A.aimCheckPrompt('x', 768, 512, 384, 256, true)), true)
check('and the answer comes back in close-up pixels', A.readAimCheck('AT 612,375', 768, 512, true), { kind: 'at', x: 470, y: 192 })
check('a grid answer past 1000 is no opinion', A.readAimCheck('AT 1200,375', 1536, 512, true), { kind: 'none' })
/* Measured on a link clicked 10px under its words: "is the cross on it?" got
   ON four times of four; "where is its centre?" got the middle of the words
   four times of four. So the live check asks only the second. */
const centre = A.aimCheckPrompt('click Learn more', 768, 512, 384, 256, true, true)
check('the live check asks for the centre, not yes or no', !/^ON -/m.test(centre) && /Give it even if the cross looks close/.test(centre), true)
check('and the click path uses that one', /aimCheckPrompt\(why, close\.width, close\.height, cx, cy, true, true\)/.test(readFileSync('src/main/index.ts', 'utf8')), true)

/* -------------------------------------------------- screen <-> picture */
const frame = { displayX: 1280, displayY: 0, displayWidth: 1280, displayHeight: 800, imageWidth: 1568, imageHeight: 980 }
const there = St.toImage(frame, 1280 + 640, 400)
check('a screen point as a pixel of the picture', there, [784, 490])
check('and back again, to the same place', St.toScreen(frame, there[0], there[1]), { x: 1920, y: 400 })
check('a point on another screen is not on it', St.toImage(frame, 100, 100), null)

/* --------------------------------------------------------------- wiring */
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const input = readFileSync('src/main/input.ts', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
const det = readFileSync('src/main/detector.ts', 'utf8')
check('the detector is pinned to one revision and checked by hash', /resolve\/[0-9a-f]{40}/.test(det) && (det.match(/sha: '[0-9a-f]{64}'/g) ?? []).length, 3)
check('and let go when idle', /IDLE_MS[\s\S]*child\.kill\(\)/.test(det), true)
check('a humanized answer is scored', /window\.wumpy\.detector\.score\(\[rewrite/.test(app), true)
check('and sent back at most twice', /rounds >= 2/.test(app), true)
check('without the detector, the plain check still runs', /if \(!got\?\.ok\)[\s\S]{0,200}tells\.length/.test(app), true)
check('a click is snapped before it is sent', /snapClick\([\s\S]{0,200}aimAt = \{ x: snapped\.x/.test(input) && /const at = aimAt \?\? toScreen/.test(input), true)
check('the control list gives centres on the click grid', /const at = toImage\(frame, e\.x, e\.y\)/.test(main) && /at \$\{e\.at\[0\]\},\$\{e\.at\[1\]\}/.test(app), true)
check('and says what the grid is', (app.match(/0 to 1000 grid over the screenshot/g) ?? []).length, 2)

check('the aim check asks on the grid', /aimCheckPrompt\(why, close\.width, close\.height, cx, cy, true, true\)/.test(main) && /readAimCheck\(reply \?\? '', close\.width, close\.height, true\)/.test(main), true)
check('a pixel click nothing snapped is looked at close up first', /else if \(refine\)[\s\S]{0,300}await refine\(at, why\)/.test(input), true)
check('main hands the runner the aim check', /runPlan\(plan, panel\.liveWindow\(\), desktopSend, orders, aimCheck\)/.test(main), true)

console.log(failed ? `\n${failed} detector checks FAILED` : '\nall detector checks pass')
process.exit(failed ? 1 : 0)
