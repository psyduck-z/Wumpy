/**
 * Memory, as Claude does it ("sometimes when I tell it don't mention this,
 * then it'll write one thing to memory"), and incognito chats ("it doesn't
 * save the chats"). See main/context.ts, @shared/kept, @shared/memory and
 * the incognito state in renderer/src/App.tsx.
 *
 * Run with: node scripts/check-memory.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(62)} ${JSON.stringify(got).slice(0, 90)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const dir = mkdtempSync(join(tmpdir(), 'wumpy-memory-'))
/* context.ts asks Electron only where the user data folder is. */
/* Relative, beside the bundle: an absolute alias is not a path esbuild takes on Windows. */
const stub = './.memory-electron-stub.mjs'
writeFileSync(stub, `export const app = { getPath: () => ${JSON.stringify(dir)} }\n`)
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared', electron: stub } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const K = await load('src/shared/kept.ts', 'memory-kept')
const N = await load('src/shared/needs.ts', 'memory-needs')
const A = await load('src/shared/assistant.ts', 'memory-prompt')
const C = await load('src/main/context.ts', 'memory-store')

/* ------------------------------------------------ corrections are kept */
const keeps = (t) => N.asksToKeep(t)
check('"don\'t mention the weather" is something to keep', keeps("don't mention the weather"), true)
check('"stop using emojis" too', keeps('stop using emojis'), true)
check('"never call me buddy" too', keeps('never call me buddy'), true)
check('"do not end with a question" too', keeps('do not end with a question'), true)
check('"remember I like tea", as before', keeps('remember I like tea'), true)
check('"what is the weather" is not', keeps('what is the weather'), false)
check('"stop the music" is not', keeps('stop the music'), false)
check('"why did it stop" is not', keeps('why did it stop'), false)
check('a correction brings the memory rules in', N.needsFor([{ role: 'user', content: "don't mention the weather again" }]).includes('remember'), true)

/* ------------------------------------------------ the instructions say so */
const FULL = { scope: 'full', search: true, screen: true, browser: true, quota: true }
for (const platform of ['win32', 'linux']) {
  const on = A.assemblePrompt({ ...FULL, platform, needs: ['remember'] })
  const off = A.assemblePrompt({ ...FULL, platform, needs: [] })
  check(`${platform}: asked to keep, it is told how`, /<remember>one short fact about them<\/remember>/.test(on) && /<forget>words from it<\/forget>/.test(on), true)
  check(`${platform}: and to keep a correction as a rule`, /a correction[\s\S]{0,60}kept as a\s+rule/.test(on), true)
  check(`${platform}: not paid for on a turn about nothing`, /ONE THING DOES PERSIST/.test(off), false)
  check(`${platform}: never told it cannot save`, /You cannot save anything yourself/.test(on) || /You cannot save anything yourself/.test(off), false)
  check(`${platform}: but never to claim a save without the tag`, /Nothing is saved unless your reply carries a <remember> tag/.test(off), true)
}

/* ------------------------------------------------ <forget> */
const said = 'Got it.<remember>Never mention the weather to them.</remember><forget>likes tea</forget>'
check('a <forget> is read', K.savesIn(said).forget, ['likes tea'])
check('beside a <remember>', K.savesIn(said).remember, ['Never mention the weather to them.'])
check('and neither is shown', K.withoutKept(said), 'Got it.')
check('a <forget> still being written is hidden', K.withoutKept('Sure. <forg'), 'Sure. ')
check('an unclosed one saves nothing', K.savesIn('ok <forget>tea').forget, [])

const store = new C.ContextStore()
store.write('- They like tea.\n- Team meetings are on Monday.\n- Never mention the weather to them.')
check('forget takes the line with every word', store.forget('like tea').removed, ['They like tea.'])
check('and leaves the rest', store.read(), '- Team meetings are on Monday.\n- Never mention the weather to them.')
check('"tea" is a word, not part of "team"', store.forget('tea').removed, [])
check('punctuation and case do not matter', store.forget('WEATHER!').removed, ['Never mention the weather to them.'])
check('nothing to forget is said', store.forget('  ').ok, false)
/* A model that repeats every earlier <remember> in each answer: kept once, said once. */
check('a fact added once is new', store.add('ABJW23').already === true, false)
check('the same fact again is "already"', store.add('abjw23').already, true)
check('and is not announced again', /if \(r\.already\) continue/.test(readFileSync('src/renderer/src/saves.ts', 'utf8')), true)

/* ------------------------------------------------ incognito */
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
check('an incognito chat is never autosaved', /if \(streaming \|\| incognito\) return/.test(app), true)
check('nor named', /if \(streaming \|\| titleLocked \|\| incognito\) return/.test(app), true)
check('nor kept over a restart', /\(settings\?\.autoSave \?\? true\) && !incognito/.test(app), true)
check('nor its lines kept for Up', /offRecord=\{incognito\}/.test(app) && /history\.push\(value, !offRecord\)/.test(readFileSync('src/renderer/src/components/Composer.tsx', 'utf8')), true)
check('memory is not sent to it', /\.\.\.\(incognito\s*\?\s*\[[\s\S]{0,300}\]\s*:\s*notes\.forPrompt\(\)\)/.test(main), true)
check('nor saved from it', /for \(const fact of incognito \? \[\] : remember\)/.test(readFileSync('src/renderer/src/saves.ts', 'utf8')), true)
check('the request says which it is', /incognito: context\.current\.incognito === true/.test(readFileSync('src/renderer/src/hooks/useChat.ts', 'utf8')), true)
check('opening a saved chat leaves it', /setIncognito\(false\)\s*\n\s*chat\.replace\(loaded\.messages\)/.test(app), true)
check('it looks different', /\.panel\.is-incognito \{/.test(readFileSync('src/renderer/src/styles.css', 'utf8')), true)

rmSync(dir, { recursive: true, force: true })
rmSync(stub, { force: true })
console.log(failed ? `\n${failed} memory check(s) FAILED` : '\nall memory checks pass')
process.exit(failed ? 1 : 0)
