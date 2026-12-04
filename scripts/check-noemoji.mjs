/**
 * No emoji in what Wumpy writes, unless they are the point (@shared/noemoji).
 *
 * Run with: node scripts/check-noemoji.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(60)} ${String(JSON.stringify(got)).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const out = join(process.cwd(), '.noemoji-check.mjs')
await build({ entryPoints: ['src/shared/noemoji.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const E = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

const s = E.stripEmoji
check('one at the end goes, with its space', s('Done ✅'), 'Done')
check('one at the start goes, with its space', s('🎉 All set.'), 'All set.')
check('between words leaves one space', s('I ❤️ this'), 'I this')
check('before punctuation leaves none', s('Saved 💾!'), 'Saved!')
check('a run of them is one gap', s('Nice 🎉 🥳🔥 work'), 'Nice work')
check('a family (joined) goes whole', s('Hi 👨‍👩‍👧 there'), 'Hi there')
check('a skin tone goes with its hand', s('Thanks 👍🏽'), 'Thanks')
check('a flag goes whole', s('From 🇬🇧 today'), 'From today')
check('a flag made of tags goes whole, nothing hidden left', [...s('Go 🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} team')].length, [...'Go team'].length)
check('a keycap keeps its digit', s('Step 1️⃣ open it'), 'Step 1 open it')
check('bullets made of emoji lose them', s('- ✅ Wi-Fi on\n- ❌ Bluetooth off'), '- Wi-Fi on\n- Bluetooth off')
check('text symbols are not emoji', s('✓ done → next © 2026 ™ ★ • 3×4 ½'), '✓ done → next © 2026 ™ ★ • 3×4 ½')
check('a heart with no emoji selector is text', s('I ❤ it'), 'I ❤ it')
check('other scripts, and their joiners, untouched', s('سلام दुनिया क्‍ष 日本語 Ünïcödé'), 'سلام दुनिया क्‍ष 日本語 Ünïcödé')
check('nothing to take out is the same text', s('Plain words, 42%.'), 'Plain words, 42%.')

check('asked for one', E.wantsEmoji('give me a smiley emoji'), true)
check('asked what one means', E.wantsEmoji('what does 🫠 mean'), true)
check('an ordinary question is not', E.wantsEmoji('what is the weather'), false)

/* Streamed: in pieces, as the model sends it. */
const stream = (pieces, allow = false) => {
  const f = E.emojiFilter(allow)
  return pieces.map((p) => f(p)).join('') + E.flushEmojiFilter(f)
}
check('a reply in pieces', stream(['All ', 'done ', '🎉\nSee ', 'you 👋', '.']), 'All done \nSee you.')
check('a piece starting mid-line keeps the gap', stream(['Finished', ' ✅ and', ' saved']), 'Finished and saved')
check('code keeps them', stream(['Here:\n```js\nconst', " chick = '🐔'\n```\nEnjoy 🎮"]), "Here:\n```js\nconst chick = '🐔'\n```\nEnjoy")
check('a fence marker split across pieces still counts', stream(['Code:\n`', '``py\nprint("🐍")\n`', '``\nok ✨']), 'Code:\n```py\nprint("🐍")\n```\nok')
check('a file Wumpy writes keeps them', stream(['```wumpy-write ~/a.txt\nhi 🌟\n```\n']), '```wumpy-write ~/a.txt\nhi 🌟\n```\n')
check('what it types into an app does not', stream(['```wumpy-do\ntype "Happy birthday 🎂!"\n```']), '```wumpy-do\ntype "Happy birthday!"\n```')
check('asked for one, left alone', stream(['Here you go: 😀'], true), 'Here you go: 😀')
check('inline code at a line start is not held for ever', stream(['`npm', ' i` ok']), '`npm i` ok')

const main = readFileSync('src/main/index.ts', 'utf8')
check('every reply streams through the filter', /emojiFilter\(wantsEmoji\(/.test(main) && /flushEmojiFilter\(/.test(main), true)
check('the prompt says so too', /No emoji unless they ask/.test(main), true)

console.log(failed ? `\n${failed} emoji checks FAILED` : '\nall emoji checks pass')
process.exit(failed ? 1 : 0)
